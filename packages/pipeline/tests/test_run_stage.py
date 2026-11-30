"""Executor de etapas: ordem, 'salvar antes do MDE', retomada, licença, cancelamento e CLI (tudo em --dry-run)."""
from __future__ import annotations

import json
import subprocess
import sys
from pathlib import Path

import pytest

from terraco_pipeline import crs
from terraco_pipeline.dev.photo_factory import grid_flight
from terraco_pipeline.jobspec import (
    ALL_STAGE_VALUES, STAGE_ORDER, Job, JobPaths, ProgressWriter, ProjectState, next_stage, read_progress,
)
from terraco_pipeline.metashape_api import FakeMetashape, MetashapeError
from terraco_pipeline.naming import OUTPUT_TYPES
from terraco_pipeline.profiles import get_profile
from terraco_pipeline.run_stage import run_stage
from terraco_pipeline.stage_checks import derive_alerts, disk_alert, license_alerts

PKG_ROOT = Path(__file__).resolve().parents[1]


@pytest.fixture()
def proj(tmp_path):
    grid_flight(tmp_path / "fotos", lines=3, per_line=5)  # 15 fotos
    return tmp_path


def make_job(proj, stage, **kw):
    return Job(job_id=f"job-{stage}", project_name="Teste UFRR", stage=stage,
               paths=JobPaths(project_dir=str(proj / "proj"), photos_dir=str(proj / "fotos")), **kw)


def run_all(proj, api_factory=None, profile_id="topografia_plana", **job_kw):
    results = []
    while True:
        state = ProjectState.load(proj / "proj" / "terraco_state.json")
        st = next_stage(state, get_profile(profile_id))
        if st is None:
            return results
        job = make_job(proj, st, profile_id=profile_id, **job_kw)
        r = run_stage(job, api_factory() if api_factory else None, dry_run=True)
        results.append(r)
        if r.status == "failed":
            return results


def test_ordem_das_11_etapas_da_especificacao():
    assert STAGE_ORDER == ("photo_check", "align", "optimize", "point_cloud", "classify_ground", "dtm",
                           "dsm", "contours", "orthomosaic", "vegetation_index", "export")
    assert ALL_STAGE_VALUES[-1] == "deliver" and len(ALL_STAGE_VALUES) == 12


def test_dry_run_completo_roda_as_11_etapas_e_gera_arquivos_reais(proj):
    results = run_all(proj)
    assert [r.stage for r in results] == list(STAGE_ORDER)
    assert all(r.status == "done" for r in results), [(r.stage, r.error_message) for r in results if r.status != "done"]
    assert results[-1].next_stage is None
    outs = {o.type: o for r in results for o in r.outputs}
    assert {"contours_shp", "contours_dxf", "contours_geojson", "comparison_png", "vari_color_tif", "vari_values_tif",
            "orthomosaic_tif", "dtm_tif", "dsm_tif", "preview_png", "project_psx"} <= set(outs)
    assert set(outs) <= set(OUTPUT_TYPES)
    for o in outs.values():
        p = Path(o.local_path)
        assert p.exists() and p.stat().st_size == o.size_bytes > 0 and len(o.sha256) == 64
    # padrão de arquivos <PROJETO>_<produto>.<ext>
    assert outs["orthomosaic_tif"].filename == "Teste_UFRR_ortomosaico.tif"
    assert outs["dtm_tif"].filename == "Teste_UFRR_MDT.tif" and outs["dsm_tif"].filename == "Teste_UFRR_MDS.tif"
    assert outs["vari_color_tif"].filename == "Teste_UFRR_VARI_cores.tif" and outs["vari_values_tif"].filename == "Teste_UFRR_VARI_valores.tif"
    assert outs["contours_shp"].filename == "Teste_UFRR_curvas_shp.zip" and outs["comparison_png"].filename == "Teste_UFRR_curvas_comparacao.png"
    import zipfile

    with zipfile.ZipFile(outs["contours_shp"].local_path) as z:  # o shapefile vai completo (sem .prj o SIG não sabe o sistema de coordenadas)
        assert sorted(z.namelist()) == ["Teste_UFRR_curvas.dbf", "Teste_UFRR_curvas.prj", "Teste_UFRR_curvas.shp", "Teste_UFRR_curvas.shx"]
    assert outs["preview_png"].filename == "Teste_UFRR_previa.webp"
    assert (proj / "proj" / "saida" / "Teste_UFRR_curvas.prj").read_text().startswith('PROJCS["SIRGAS_2000_UTM_Zone_20N"')
    exp = next(r for r in results if r.stage == "export")
    assert len(exp.metrics["preview_bounds"]) == 4 and all(2.7 < lat < 3.0 and -60.9 < lon < -60.5 for lon, lat in exp.metrics["preview_bounds"])
    contours = next(r for r in results if r.stage == "contours")
    assert contours.metrics["contours"]["depois"] > 0 and contours.metrics["mds_used"] is True
    assert [a.code for a in contours.alerts][0] == "CONTOUR_RESULT"
    assert results[0].metrics["suggested_epsg"] == 31974 and results[1].metrics["crs_epsg"] == 31974
    state = ProjectState.load(proj / "proj" / "terraco_state.json")
    assert set(state.done) == set(STAGE_ORDER) and state.crs_epsg == 31974 and state.mdt_key == 1 and state.mds_key == 2


def test_progresso_e_resultado_gravados(proj):
    run_all(proj)
    lines = read_progress(proj / "proj" / "progress.jsonl")
    assert lines and all({"ts", "stage", "percent", "eta_seconds", "message"} <= set(l) for l in lines)
    for stage in STAGE_ORDER:
        pcts = [l["percent"] for l in lines if l["stage"] == stage]
        assert pcts[0] == 0 and pcts[-1] == 100 and pcts == sorted(pcts), stage
    res = json.loads((proj / "proj" / "result.json").read_text())
    assert res["stage"] == "export" and res["status"] == "done"


def test_salvar_antes_do_mde_e_ordem_das_chamadas(proj):
    run_all(proj)  # cria o projeto até o fim; agora repete só o MDT com uma API que registra as chamadas
    state = ProjectState.load(proj / "proj" / "terraco_state.json")
    state.invalidate_from("dtm")
    state.save(proj / "proj" / "terraco_state.json")
    api = FakeMetashape()
    r = run_stage(make_job(proj, "dtm"), api, dry_run=True)
    assert r.status == "done"
    names = [c[0] for c in api.calls]
    assert names.index("save") < names.index("build_dem")
    assert r.metrics["mdt_key"] == 3  # chave nova: as 1 e 2 já existiam no projeto
    # dsm também salva antes
    api2 = FakeMetashape()
    assert run_stage(make_job(proj, "dsm"), api2, dry_run=True).status == "done"
    n2 = [c[0] for c in api2.calls]
    assert n2.index("save") < n2.index("build_dem")


def test_fake_exige_projeto_salvo_para_mde(tmp_path):
    api = FakeMetashape()
    api.open_project(tmp_path / "p.psx", create=True)
    api.add_photos(["a.jpg"])
    with pytest.raises(MetashapeError, match="salvo"):
        api.build_dem(classes=None, interpolacao="ativada", resolucao_m=0.1)
    api.save()
    assert api.build_dem(classes=None, interpolacao="ativada", resolucao_m=0.1) == 1


def test_modo_demo_bloqueia_com_erro_claro_e_nao_chama_o_metashape(proj):
    api = FakeMetashape({"license": "demo"})
    r = run_stage(make_job(proj, "align"), api, dry_run=True)
    assert r.status == "failed" and r.error_code == "LICENSE_DEMO"
    assert r.error_message == "O Agisoft está em modo demonstração: não salva nem exporta. Ative a licença."
    assert [a.code for a in r.alerts] == ["LICENSE_DEMO"] and r.alerts[0].severity == "danger"
    assert not any(c[0] in ("add_photos", "save", "build_dem") for c in api.calls)


def test_licenca_ausente_e_trial_acabando(proj):
    r = run_stage(make_job(proj, "align"), FakeMetashape({"license": "missing"}), dry_run=True)
    assert r.status == "failed" and r.error_code == "LICENSE_MISSING" and "licença" in r.error_message
    r2 = run_stage(make_job(proj, "align"), FakeMetashape({"license": "trial", "trial_days": 3}), dry_run=True)
    assert r2.status == "done"
    assert "A licença de avaliação vence em 3 dias." in [a.message for a in r2.alerts]


def test_retomada_depois_de_travar_no_meio(proj):
    # Roda até travar em classify_ground...
    falhou = run_all(proj, api_factory=lambda: FakeMetashape({"fail_on": "classify_ground"}))
    assert [r.stage for r in falhou][-1] == "classify_ground" and falhou[-1].status == "failed"
    assert "Falha simulada" in falhou[-1].error_message
    state = ProjectState.load(proj / "proj" / "terraco_state.json")
    assert set(state.done) == {"photo_check", "align", "optimize", "point_cloud"}
    # ... "reabre o agente": APIs novas (outro processo). Só roda o que falta.
    apis: list[FakeMetashape] = []

    def factory():
        apis.append(FakeMetashape())
        return apis[-1]

    resto = run_all(proj, api_factory=factory)
    assert [r.stage for r in resto] == list(STAGE_ORDER[4:])
    assert all(r.status == "done" for r in resto)
    todas = [c[0] for a in apis for c in a.calls]
    assert "match_and_align" not in todas and "build_point_cloud" not in todas and "add_photos" not in todas
    # o estado fake (.psx) sobreviveu: as chaves dos MDEs foram criadas depois da retomada
    state = ProjectState.load(proj / "proj" / "terraco_state.json")
    assert set(state.done) == set(STAGE_ORDER) and state.mdt_key and state.mds_key


def test_etapa_exige_as_anteriores(proj):
    r = run_stage(make_job(proj, "dtm"), dry_run=True)
    assert r.status == "failed" and "anterior" in r.error_message and "align" in r.error_message
    r = run_stage(make_job(proj, "nao_existe"), dry_run=True)
    assert r.status == "failed" and "Etapas:" in r.error_message


def test_perfil_agricola_pula_solo_mde_e_curvas(proj):
    results = run_all(proj, profile_id="agricola")
    assert [r.stage for r in results if r.status == "done"] == ["photo_check", "align", "optimize", "point_cloud", "dsm", "orthomosaic", "vegetation_index", "export"]
    job = make_job(proj, "contours", profile_id="agricola")
    r = run_stage(job, dry_run=True)
    assert r.status == "skipped" and r.outputs == []
    outs = {o.type for res in results for o in res.outputs}
    assert "contours_shp" not in outs and "dtm_tif" not in outs and "dsm_tif" in outs
    assert next(r for r in results if r.stage == "point_cloud").metrics["quality"] == "media"


def test_perfil_resolvido_vindo_do_banco_manda_nos_parametros(proj):
    perfil = get_profile("topografia_plana").with_overrides({"point_cloud": {"qualidade": "baixa"}})
    api = FakeMetashape()
    for st in ("photo_check", "align", "optimize", "point_cloud"):
        r = run_stage(make_job(proj, st, profile_id="topografia_plana", profile=perfil.model_dump()), api if st != "photo_check" else None, dry_run=True)
        assert r.status == "done", r.error_message
    assert ("build_point_cloud", {"qualidade": "baixa", "filtragem": "leve"}) in api.calls


def test_perfil_sem_parametro_obrigatorio_da_erro_claro(proj):
    perfil = get_profile("topografia_plana").model_dump()
    del perfil["params"]["align"]["pontos_chave"]
    run_stage(make_job(proj, "photo_check"), dry_run=True)
    r = run_stage(make_job(proj, "align", profile=perfil), dry_run=True)
    assert r.status == "failed" and "pontos_chave" in r.error_message


def test_cancelar_pelo_arquivo_flag(proj):
    job = make_job(proj, "photo_check")
    (proj / "proj").mkdir(parents=True, exist_ok=True)
    job.cancel_path.write_text("")
    r = run_stage(job, dry_run=True)
    assert r.status == "failed" and r.cancelled and r.error_code == "CANCELLED"
    assert "photo_check" not in ProjectState.load(job.state_path).done


def test_fotos_nao_alinhadas_e_sem_gps(tmp_path):
    grid_flight(tmp_path / "fotos", lines=3, per_line=5, no_gps_idx={0, 1})
    p = tmp_path
    pc = run_stage(make_job(p, "photo_check"), dry_run=True)
    assert [a.code for a in pc.alerts] == ["PHOTOS_NO_GPS"] and pc.metrics["has_danger"]
    api = FakeMetashape({"not_aligned": 2})
    al = run_stage(make_job(p, "align"), api, dry_run=True)
    assert al.status == "done"
    assert ("add_photos", {"n": 13}) in api.calls  # 15 - 2 sem GPS
    assert al.metrics["total"] == 13 and al.metrics["aligned"] == 11 and al.metrics["excluded_no_gps"] == 2
    msgs = [a.message for a in al.alerts]
    assert "2 de 13 fotos não alinharam." in msgs
    assert "Sem pontos de controle: precisão absoluta de 1 a 3 m." in msgs
    api2 = FakeMetashape({"gcp": 4})
    assert "NO_GCP" not in [a.code for a in run_stage(make_job(p, "align"), api2, dry_run=True).alerts]


def test_ignorar_fotos_borradas(tmp_path):
    grid_flight(tmp_path / "fotos", lines=3, per_line=5, blur_idx={4})
    pc = run_stage(make_job(tmp_path, "photo_check"), dry_run=True)
    assert pc.metrics["blurry_photos"] == ["DJI_0004.JPG"]
    api = FakeMetashape()
    run_stage(make_job(tmp_path, "align", options={"ignore_photos": pc.metrics["blurry_photos"]}), api, dry_run=True)
    assert ("add_photos", {"n": 14}) in api.calls


def test_ndvi_pedido_com_camera_rgb_vira_aviso(proj):
    results = run_all(proj, options={"requested_index": "NDVI"})
    veg = next(r for r in results if r.stage == "vegetation_index")
    assert "Câmera RGB: entregue VARI. NDVI exige câmera multiespectral." in [a.message for a in veg.alerts]


def test_estado_invalida_a_partir_de_uma_etapa(proj):
    run_all(proj)
    st = ProjectState.load(proj / "proj" / "terraco_state.json")
    st.invalidate_from("contours")
    assert set(st.done) == set(STAGE_ORDER[:7]) and st.mdt_key == 1 and st.mds_key == 2  # o MDS vem antes das curvas e sobrevive a elas
    assert next_stage(st, get_profile("topografia_plana")) == "contours"
    st.invalidate_from("dtm")
    assert st.mdt_key is None


def test_progress_ignora_linha_cortada_e_limita_a_taxa(tmp_path):
    f = tmp_path / "p.jsonl"
    w = ProgressWriter(f, "align", min_interval_s=10)
    for i in range(50):
        w(i * 2, "x")
    w(100, "fim")
    linhas = read_progress(f)
    assert [l["percent"] for l in linhas] == [0.0, 100.0]  # só 0%, 100% e (com 10 s de intervalo) nada no meio
    with open(f, "a") as fh:
        fh.write('{"ts": "x", "stage": "align", "perc')  # processo morreu no meio da linha
    assert len(read_progress(f)) == 2


def test_checagens_puras_de_alerta():
    assert license_alerts("active", None) == [] and license_alerts("trial", 30) == []
    assert license_alerts("trial", 6)[0].message == "A licença de avaliação vence em 6 dias."
    assert license_alerts("demo", None)[0].code == "LICENSE_DEMO"
    assert disk_alert(80) is None and disk_alert(12.4).message == "Pouco espaço em disco: 12 GB livres."
    assert derive_alerts("align", {"total": 10, "aligned": 10, "gcp_count": 3}) == []
    a = derive_alerts("contours", {"contours": {"antes": 608, "depois": 14, "corrigido_pct": 4.7}})
    assert [x.message for x in a] == ["608 linhas brutas viraram 14 curvas.", "4,7% do terreno foi corrigido. Confira valas e leiras nas áreas marcadas."]
    assert [x.code for x in derive_alerts("contours", {"contours": {"antes": 608, "depois": 14, "corrigido_pct": 2.0}})] == ["CONTOUR_RESULT"]
    assert derive_alerts("photo_check", {"free_disk_gb": 10})[0].code == "DISK_LOW"


def test_prj_do_shapefile_para_zonas_norte_e_sul():
    n = crs.esri_prj_wkt(31974)
    assert 'Central_Meridian",-63.0' in n and 'False_Northing",0.0' in n and "Zone_20N" in n
    s = crs.esri_prj_wkt(31982)
    assert 'Central_Meridian",-51.0' in s and 'False_Northing",10000000.0' in s and "Zone_22S" in s


def test_cli_como_modulo_e_como_script(proj):
    job = make_job(proj, "photo_check")
    jp = job.save()
    r = subprocess.run([sys.executable, "-m", "terraco_pipeline.run_stage", "--job", str(jp), "--dry-run"], capture_output=True, text=True)
    assert r.returncode == 0, r.stderr
    assert json.loads(r.stdout)["status"] == "done"
    # como script, de outro diretório e com opções do Metashape no fim (-platform offscreen)
    job2 = make_job(proj, "align")
    jp2 = job2.save(proj / "job2.json")
    script = PKG_ROOT / "terraco_pipeline" / "run_stage.py"
    r2 = subprocess.run([sys.executable, str(script), "--job", str(jp2), "--dry-run", "-platform", "offscreen"], capture_output=True, text=True, cwd="/")
    assert r2.returncode == 0, r2.stderr
    # falha -> código 2
    jp3 = make_job(proj, "dtm").save(proj / "job3.json")
    r3 = subprocess.run([sys.executable, "-m", "terraco_pipeline.run_stage", "--job", str(jp3), "--dry-run"], capture_output=True, text=True)
    assert r3.returncode == 2 and json.loads(r3.stdout)["status"] == "failed"


def test_refazer_o_alinhamento_nao_duplica_fotos(proj):
    api1, api2 = FakeMetashape(), FakeMetashape()
    for st in ("photo_check", "align"):
        run_stage(make_job(proj, st), api1 if st == "align" else None, dry_run=True)
    # o processo morreu depois de salvar o .psx mas antes de gravar o estado: apaga o 'feito' e repete
    state = ProjectState.load(proj / "proj" / "terraco_state.json")
    state.invalidate_from("align")
    state.save(proj / "proj" / "terraco_state.json")
    r = run_stage(make_job(proj, "align", attempt=2), api2, dry_run=True)
    assert r.status == "done" and r.attempt == 2
    assert [c[0] for c in api2.calls][0] == "reset_project"
    assert ("add_photos", {"n": 15}) in api2.calls and r.metrics["total"] == 15


def test_reprocessar_a_partir_de_uma_etapa_esquece_as_seguintes(proj):
    run_all(proj)
    job = make_job(proj, "dtm", options={"reprocess": True})
    r = run_stage(job, dry_run=True)
    assert r.status == "done" and r.next_stage == "dsm"
    st = ProjectState.load(proj / "proj" / "terraco_state.json")
    assert set(st.done) == set(STAGE_ORDER[:6]) and st.mds_key is None and st.mdt_key == 3  # refazer o MDT esquece o MDS
