import json

import pytest

from terraco_pipeline import profiles as P


def test_carrega_os_cinco_perfis_na_ordem():
    perfis = P.load_profiles()
    assert list(perfis) == ["topografia_plana", "topografia_encosta", "agricola", "obra_urbana", "previa_rapida"]


def test_so_topografia_plana_e_validado():
    perfis = P.load_profiles()
    assert perfis["topografia_plana"].is_validated
    assert not any(p.is_validated for k, p in perfis.items() if k != "topografia_plana")


def test_heranca_mescla_so_o_que_o_filho_declara():
    enc = P.get_profile("topografia_encosta")
    base = P.get_profile("topografia_plana")
    assert enc.stage_params("classify_ground") == {"max_angle_graus": 15, "max_distance_m": 1.0, "max_slope_graus": 25, "cell_size_m": 40}
    c = enc.stage_params("contours")
    assert c["limite_residuo2_m"] == 0.80 and c["sigma_solo_m"] == 0.5 and c["area_min_fechada_m2"] == 60
    # o resto veio do pai
    assert c["janela_mediana2_m"] == base.stage_params("contours")["janela_mediana2_m"] == 15.0
    assert c["intervalo_m"] == 1.0
    assert enc.stage_params("align") == base.stage_params("align")


def test_obra_urbana_sobrescreve_intervalo_e_mantem_outros():
    c = P.get_profile("obra_urbana").stage_params("contours")
    assert (c["intervalo_m"], c["grade_m"], c["area_min_fechada_m2"], c["compr_min_aberta_m"]) == (0.5, 0.25, 40, 8)
    assert c["tolerancia_simpl_m"] == 0.10
    assert P.get_profile("obra_urbana").stage_params("classify_ground")["max_distance_m"] == 0.3


def test_pular_e_por_perfil_e_nao_herdado():
    assert P.get_profile("agricola").pular == ["classify_ground", "dtm", "contours"]
    assert P.get_profile("agricola").skips("contours")
    assert P.get_profile("obra_urbana").pular == []
    assert "vegetation_index" in P.get_profile("previa_rapida").pular
    assert P.get_profile("agricola").stage_params("point_cloud")["qualidade"] == "media"
    # a herança traz o resto do point_cloud
    assert P.get_profile("agricola").stage_params("point_cloud")["calcular_confianca"] is True


def test_contornos_do_perfil_plano_batem_com_o_padrao_do_script_de_referencia(reference_module):
    assert P.get_profile("topografia_plana").stage_params("contours") == reference_module.PADRAO


def test_get_profile_devolve_copia():
    a = P.get_profile("topografia_plana")
    a.params["contours"]["intervalo_m"] = 99
    assert P.get_profile("topografia_plana").params["contours"]["intervalo_m"] == 1.0


def test_overrides_da_empresa_geram_perfil_novo():
    base = P.get_profile("topografia_plana")
    novo = base.with_overrides({"contours": {"intervalo_m": 2.0}})
    assert novo.stage_params("contours")["intervalo_m"] == 2.0
    assert novo.stage_params("contours")["mestra_cada"] == 5
    assert base.stage_params("contours")["intervalo_m"] == 1.0


def test_erros(tmp_path):
    with pytest.raises(P.ProfileError):
        P.get_profile("nao_existe")
    f = tmp_path / "p.json"
    f.write_text(json.dumps({"perfis": [{"id": "a", "nome": "A", "herda": "b"}, {"id": "b", "nome": "B", "herda": "a"}]}))
    with pytest.raises(P.ProfileError, match="circular"):
        P.load_profiles(f)
    f.write_text(json.dumps({"perfis": [{"id": "a", "nome": "A"}, {"id": "a", "nome": "B"}]}))
    with pytest.raises(P.ProfileError, match="repetidos"):
        P.load_profiles(f)
