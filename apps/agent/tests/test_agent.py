"""Núcleo do agente: pareamento, fila, etapas em subprocesso, retomada, cancelamento e outbox sem internet."""
from __future__ import annotations

import json
import os
import stat
import subprocess
import sys
import threading
import time
from pathlib import Path

import pytest

from terraco_agent.client import PanelAuthError, PanelClient, PanelRejected, PanelUnavailable
from terraco_agent.config import AgentConfig, ConfigStore
from terraco_agent.devserver import FakePanel, make_transport, serve
from terraco_agent.outbox import Outbox
from terraco_agent.runner import StageRunner
from terraco_agent.service import AUTO_UPLOAD_TYPES, AgentService
from terraco_agent.store import Store
from terraco_pipeline.jobspec import STAGE_ORDER, Job, JobPaths


def run_to_end(svc: AgentService, limit: int = 40) -> int:
    n = 0
    for _ in range(limit):
        if svc.tick() is None:
            if svc.store.next_queued() is None and not svc.store.jobs("running"):
                break
        else:
            n += 1
    return n


# --- pareamento ---------------------------------------------------------------------------------
def test_pareamento_guarda_token_so_como_hash_no_painel(env, panel):
    svc = env.service()
    code = panel.new_pairing_code()
    assert len(code) == 6 and code.isdigit()
    data = svc.pair(code)
    assert svc.config.paired and svc.config.machine_id == data["machine_id"] and svc.config.org_name == "Topografia Exemplo"
    assert svc.config.brand_color == "#0E7C66"
    m = panel.machines[data["machine_id"]]
    assert data["agent_token"] not in json.dumps(m) and len(m["token_hash"]) == 64
    assert m["info"]["agent_version"] and m["info"]["metashape_version"] == "2.3.2-fake" and "cpu" in m["info"]
    # persistiu e o arquivo do token não é legível por outros usuários
    cfg = ConfigStore(env.home).load()
    assert cfg.agent_token == data["agent_token"]
    if os.name == "posix":
        assert stat.S_IMODE((env.home / "config.json").stat().st_mode) == 0o600
    with pytest.raises(PanelRejected):
        svc.pair("000000")


def test_codigo_de_pareamento_so_vale_uma_vez(env, panel):
    code = panel.new_pairing_code()
    env.service().pair(code)
    with pytest.raises(PanelRejected):
        env.service().pair(code)


def test_token_revogado_para_o_servico(env, panel):
    svc = env.paired()
    for m in panel.machines.values():
        m["revoked"] = True
    with pytest.raises(PanelAuthError):
        svc.client.request("POST", "/heartbeat", {"status": "online", "license_status": "active", "current_job_id": None, "free_disk_gb": 1})
    assert svc.tick() is None and svc.link.auth_failed


def test_heartbeat_informa_estado_licenca_e_disco(env, panel):
    svc = env.paired(fake={"license": "trial", "trial_days": 5})
    res = svc.heartbeat()
    assert "server_time" in res and res["pending_jobs"] == 0
    m = next(iter(panel.machines.values()))
    assert m["status"] == "online" and m["license_status"] == "trial" and m["free_disk_gb"] > 0


# --- fila e etapas ---------------------------------------------------------------------------------
def test_projeto_novo_roda_as_11_etapas_e_so_arquivos_leves_sobem(env, panel, photos):
    svc = env.paired()
    proj = svc.create_project(photos, "Fazenda Boa Vista")
    pid = proj["project_id"]
    assert svc.store.get_project(pid)["local_path"] == str(photos)
    assert panel.projects[pid]["photos_count"] == 15
    done = run_to_end(svc)
    assert done == 11
    jobs = panel.stage_jobs(pid)
    assert [j["stage"] for j in jobs] == list(STAGE_ORDER) and all(j["status"] == "done" for j in jobs)
    assert panel.projects[pid]["status"] == "done"
    types = {o["type"] for o in panel.outputs}
    assert {"contours_geojson", "comparison_png", "preview_png"} <= types
    assert {"orthomosaic_tif", "dtm_tif", "dsm_tif", "contours_shp", "project_psx"} <= types  # registrados...
    uploaded = {o["type"] for o in panel.outputs if o["id"] in panel.uploads}
    assert uploaded == {"contours_geojson", "comparison_png", "preview_png"} <= AUTO_UPLOAD_TYPES  # ...mas só os leves sobem (regra 6)
    assert all(len(v) > 100 for v in panel.uploads.values())
    codes = [a["code"] for a in panel.alerts]
    assert "CONTOUR_RESULT" in codes and "NO_GCP" in codes
    # ordem dos eventos de cada job: start -> progress* -> (alerts) -> (outputs) -> finish
    for j in jobs:
        path = f"/jobs/{j['id']}/"
        kinds = [r[1][len(path):] for r in panel.log if r[1].startswith(path)]
        assert kinds[0] == "start" and kinds[-1] == "finish", kinds
        assert "progress" in kinds
        assert kinds.index("start") < min(i for i, k in enumerate(kinds) if k in ("progress",))
    assert svc.store.jobs("done") and svc.outbox.count() == 0


def test_progresso_e_limitado_a_um_a_cada_2s(env, panel, photos):
    svc = env.paired(progress_every_s=1000.0)
    svc.create_project(photos, "P")
    svc.tick()  # photo_check
    pcts = [p["percent"] for p in panel.progress]
    assert pcts == [0.0, 100.0]  # só o começo e o fim passam pelo limite de taxa


def test_projeto_criado_no_painel_espera_a_pasta_das_fotos(env, panel, photos):
    svc = env.paired()
    pid = panel.add_project("Projeto do painel")
    svc.tick()  # busca o job, mas não há pasta de fotos neste computador
    assert panel.stage_jobs(pid)[0]["status"] == "queued"  # não falha: espera o operador (W4, passo 3)
    assert svc.waiting_for_folder() == [{"project_id": pid, "name": "Projeto do painel"}]
    svc.set_project_folder(pid, photos)
    assert svc.waiting_for_folder() == []
    run_to_end(svc)
    assert [j["status"] for j in panel.stage_jobs(pid)] == ["done"] * 11


def test_licenca_demo_falha_com_alerta_e_o_painel_recebe(env, panel, photos):
    svc = env.paired(fake={"license": "demo"})
    pid = svc.create_project(photos, "Demo")["project_id"]
    svc.tick()  # photo_check não usa o Metashape
    svc.tick()  # align -> bloqueado
    j = panel.stage_jobs(pid)[1]
    assert j["status"] == "failed" and j["error_message"] == "O Agisoft está em modo demonstração: não salva nem exporta. Ative a licença."
    assert any(a["code"] == "LICENSE_DEMO" and a["severity"] == "danger" for a in panel.alerts)
    assert panel.projects[pid]["status"] == "failed"


# --- retomada ----------------------------------------------------------------------------------------
def test_reabrir_o_agente_retoma_a_etapa_que_estava_rodando(env, panel, photos):
    svc1 = env.paired()
    pid = svc1.create_project(photos, "Retomada")["project_id"]
    for _ in range(3):  # photo_check, align, optimize
        svc1.tick()
    assert [j["stage"] for j in panel.stage_jobs(pid) if j["status"] == "done"] == list(STAGE_ORDER[:3])
    # O agente "morre" com point_cloud em andamento: o job fica 'running' com um processo que sobrou.
    orphan = subprocess.Popen([sys.executable, "-c", "import time; time.sleep(60)"])
    try:
        svc1.fetch_job()
        row = svc1.store.next_queued()
        assert row["stage"] == "point_cloud"
        svc1.store.mark_running(row["job_id"], orphan.pid)
        svc1.close()
        # Reabre (processo novo, mesma pasta de dados)
        svc2 = env.service(agent_token=svc1.config.agent_token, machine_id=svc1.config.machine_id)
        assert svc2.config.paired
        assert svc2.recover() == [row["job_id"]]
        orphan.wait(timeout=10)  # o processo órfão foi encerrado para não duplicar o trabalho
        re = svc2.store.get_job(row["job_id"])
        assert re["status"] == "queued" and re["attempt"] == 2
        assert run_to_end(svc2) == 8  # point_cloud ... export; as 3 primeiras não rodam de novo
    finally:
        if orphan.poll() is None:
            orphan.kill()
    assert all(j["status"] == "done" for j in panel.stage_jobs(pid)) and panel.projects[pid]["status"] == "done"


def test_processo_da_etapa_que_morre_sem_resultado_vira_falha_clara(tmp_path):
    job = Job(job_id="x", project_name="P", stage="photo_check", paths=JobPaths(project_dir=str(tmp_path / "p"), photos_dir=str(tmp_path)))
    r = StageRunner(lambda p: [sys.executable, "-c", "import sys; sys.exit(7)"], poll_s=0.05).run(job)
    assert r.status == "failed" and r.error_code == "PROCESS_DIED" and "código 7" in r.error_message and "tentada de novo" in r.error_message


def test_cancelar_pelo_painel(env, panel, photos):
    svc = env.paired(fake={"delay_s": 0.4}, progress_every_s=0.0)
    pid = svc.create_project(photos, "Cancelar")["project_id"]
    svc.tick()  # photo_check normal
    svc.fetch_job()
    align = panel.stage_jobs(pid)[1]
    panel.request_cancel(align["id"])
    svc.runner.grace_s = 5.0
    svc.process_next()
    j = panel.stage_jobs(pid)[1]
    assert j["status"] == "failed" and j["error_message"] == "Cancelado pelo operador."
    assert svc.store.get_job(align["id"])["status"] == "failed"


# --- sem internet ------------------------------------------------------------------------------------------
def test_eventos_sem_rede_chegam_depois_e_na_ordem(env, panel, tmp_path):
    from terraco_pipeline.dev.photo_factory import grid_flight

    grid_flight(tmp_path / "com_alerta", lines=3, per_line=5, no_gps_idx={2})  # gera o alerta PHOTOS_NO_GPS
    svc = env.paired()
    pid = svc.create_project(tmp_path / "com_alerta", "Offline")["project_id"]
    svc.fetch_job()
    job = panel.stage_jobs(pid)[0]
    panel.online = False  # a internet cai antes de a etapa começar
    row = svc.process_next()
    assert row["status"] == "done"  # o agente continuou processando sozinho
    pend = svc.outbox.pending()
    paths = [e["path"] for e in pend]
    assert paths[0] == f"/jobs/{job['id']}/start" and paths[-1] == f"/jobs/{job['id']}/finish"
    assert paths[1] == f"/jobs/{job['id']}/alerts" and len(pend) == 3 and svc.link.online is False
    assert panel.jobs[job["id"]]["status"] == "queued"  # o painel ainda não sabe de nada
    assert not panel.progress  # progresso é perecível: não entra no outbox
    # volta a internet
    panel.online = True
    sent = svc.link.flush()
    assert sent == len(pend) and svc.outbox.count() == 0
    assert panel.jobs[job["id"]]["status"] == "done"
    delivered = [p for m, p in panel.log if p.startswith(f"/jobs/{job['id']}/")]
    assert delivered == paths  # mesma ordem em que aconteceu
    assert len(panel.stage_jobs(pid)) == 2  # o painel criou o job da próxima etapa depois do finish
    assert [a["code"] for a in panel.alerts] == ["PHOTOS_NO_GPS"]


def test_reenvio_do_mesmo_evento_nao_aplica_duas_vezes(env, panel, photos):
    svc = env.paired()
    pid = svc.create_project(photos, "Idem")["project_id"]
    svc.fetch_job()
    job = panel.stage_jobs(pid)[0]
    body = {"status": "done", "metrics": {}}
    for _ in range(3):  # o outbox pode reenviar se a resposta se perder
        svc.client.request("POST", f"/jobs/{job['id']}/finish", body, idempotency_key="evento-1")
    assert len(panel.stage_jobs(pid)) == 2


def test_outbox_recusa_definitiva_vai_para_dead_letter_e_a_fila_segue(tmp_path, panel):
    code = panel.new_pairing_code()
    cl = PanelClient(panel.base_url, transport=make_transport(panel))
    data = cl.pair(code, {"name": "m"})
    cl.token = data["agent_token"]
    ob = Outbox(tmp_path / "o.sqlite")
    ob.put("POST", "/jobs/inexistente/start", {"stage": "align"})  # 404 -> recusa definitiva
    ob.put("POST", "/projects", {"name": "ok"})
    assert ob.flush(cl) == 1
    assert ob.count() == 0 and len(ob.dead_letters()) == 1 and "404" in ob.dead_letters()[0]["reason"]
    ob.put("POST", "/projects", {"name": "x"})
    panel.online = False
    assert ob.flush(cl) == 0 and ob.count() == 1 and ob.pending()[0]["attempts"] == 1  # rede: mantém e tenta depois
    cl.token = "token-errado"
    panel.online = True
    with pytest.raises(PanelAuthError):
        ob.flush(cl)


def test_cliente_distingue_rede_servidor_e_recusa(panel):
    cl = PanelClient(panel.base_url, "x", transport=make_transport(panel))
    panel.online = False
    with pytest.raises(PanelUnavailable):
        cl.request("GET", "/jobs/next")
    panel.online = True
    with pytest.raises(PanelAuthError):
        cl.request("GET", "/jobs/next")


# --- fila local ----------------------------------------------------------------------------------------------
def test_fila_local_enfileira_uma_vez_e_reordena(tmp_path):
    st = Store(tmp_path / "q.sqlite")
    for i in range(4):
        st.enqueue({"id": f"j{i}", "project_id": "p", "stage": "align"})
    st.enqueue({"id": "j1", "project_id": "p", "stage": "align"})  # idempotente
    assert [j["job_id"] for j in st.jobs()] == ["j0", "j1", "j2", "j3"]
    st.finish_job("j0", "done")
    st.reorder("j3", 0)
    assert [j["job_id"] for j in st.jobs("queued")] == ["j3", "j1", "j2"]
    assert st.next_queued()["job_id"] == "j3"
    st.mark_running("j3", 123)
    st.requeue("j3")
    assert st.get_job("j3")["attempt"] == 2 and st.get_job("j3")["status"] == "queued"
    st.enqueue({"id": "j0", "project_id": "p", "stage": "align"})  # um job concluído não reabre
    assert st.get_job("j0")["status"] == "done"
    st.close()
    assert Store(tmp_path / "q.sqlite").get_job("j2")  # sobrevive a reabrir


# --- detecção do Metashape e CLI ----------------------------------------------------------------------------------
def test_deteccao_do_metashape(tmp_path, monkeypatch):
    from terraco_agent import metashape_detect as md

    assert md.detect(dry_run=True).license_status == "active"
    assert md.detect(dry_run=True, fake={"license": "demo"}).license_status == "demo"
    monkeypatch.delenv("METASHAPE_PATH", raising=False)
    info = md.detect()
    assert not info.found and "Metashape não encontrado" in info.message
    exe = tmp_path / "metashape.exe"
    exe.write_text("x")
    monkeypatch.setenv("METASHAPE_PATH", str(exe))
    assert md.find_metashape() == exe


def test_cli_ponta_a_ponta_com_http_de_verdade(tmp_path, photos, capsys):
    from terraco_agent.__main__ import main

    panel = FakePanel()
    srv = serve(panel, port=0)
    t = threading.Thread(target=srv.serve_forever, daemon=True)
    t.start()
    try:
        home = str(tmp_path / "home")
        code = panel.new_pairing_code()
        assert main(["--home", home, "pair", code, "--panel", panel.base_url, "--name", "Marcos-PC", "--dry-run"]) == 0
        assert "Conectada: Marcos-PC" in capsys.readouterr().out
        assert main(["--home", home, "new-project", str(photos), "--name", "Via CLI"]) == 0
        assert main(["--home", home, "once"]) == 0
        pid = next(iter(panel.projects))
        assert [j["status"] for j in panel.stage_jobs(pid)] == ["done"] * 11 and panel.projects[pid]["status"] == "done"
        assert main(["--home", home, "status"]) == 0
    finally:
        srv.shutdown()


def test_cli_exige_pareamento(tmp_path, capsys):
    from terraco_agent.__main__ import main

    assert main(["--home", str(tmp_path / "h"), "once"]) == 1
    assert "pareada" in capsys.readouterr().err


def test_entrega_sobe_os_arquivos_grandes_por_streaming_so_quando_mandam_entregar(env, panel, photos):
    svc = env.paired()
    pid = svc.create_project(photos, "Entrega")["project_id"]
    run_to_end(svc)
    big = [o for o in panel.outputs if o["type"] in ("orthomosaic_tif", "dtm_tif", "contours_shp")]
    assert len(big) == 3 and not any(o["id"] in panel.uploads for o in big)  # nada grande subiu sozinho
    pedido = [{"id": o["id"], "type": o["type"], "filename": o["filename"], "local_path": o["local_path"]} for o in big]
    panel.add_job(pid, "deliver", options={"outputs": pedido})
    svc.tick(force_poll=True)
    for o in big:
        assert o["id"] in panel.uploads, o["filename"]
        assert len(panel.uploads[o["id"]]) == Path(o["local_path"]).stat().st_size == o["size_bytes"]
    deliver = panel.stage_jobs(pid)[-1]
    assert deliver["stage"] == "deliver" and deliver["status"] == "done" and deliver["metrics"] == {"uploaded": 3}


def test_entrega_com_arquivo_sumido_falha_com_mensagem(env, panel, photos):
    svc = env.paired()
    pid = svc.create_project(photos, "Entrega 2")["project_id"]
    run_to_end(svc)
    panel.add_job(pid, "deliver", options={"outputs": [{"id": "x", "type": "dtm_tif", "filename": "sumiu.tif", "local_path": "/nao/existe/sumiu.tif"}]})
    svc.tick(force_poll=True)
    j = panel.stage_jobs(pid)[-1]
    assert j["status"] == "failed" and "sumiu.tif" in j["error_message"]
