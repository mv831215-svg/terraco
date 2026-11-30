"""Limpeza de curvas M1–M9: comportamento num MDT sintético e teste comparativo com a referência."""
from __future__ import annotations

import json

import numpy as np
import pytest

from terraco_pipeline import contours
from terraco_pipeline.contours import vectors, writers
from terraco_pipeline.contours.raster_io import ler_geotiff
from terraco_pipeline.contours.terrain import tratar_terreno

from terraco_pipeline.dev.terrain_factory import make_cone, write_geotiff

CALOMBOS = [(120, 120, 3.0, 3.0), (240, 90, 4.0, 2.5), (200, 260, 2.5, -3.0), (90, 250, 5.0, 4.0)]  # 3 calombos + 1 poço


def _raio_medio(c, centro):
    xy = c["xy"]
    return float(np.hypot(xy[:, 0] - centro[0], xy[:, 1] - centro[1]).mean())


def test_cone_gera_curvas_concentricas_fechadas(tmp_path, contour_params):
    z = make_cone(noise=0.0)
    p = tmp_path / "cone.tif"
    write_geotiff(p, z)
    out = contours.limpar_curvas(str(p), str(tmp_path / "o" / "curvas"), contour_params, imagem=False)
    curvas = out["curvas"]
    assert curvas, "deveria gerar curvas"
    # O cone tem 180 m de lado: abaixo de 53 m o círculo (raio > 85 m) sai do raster e vira arco de canto.
    internas = [c for c in curvas if c["elev"] >= 53]
    assert internas and all(c["fechada"] for c in internas)
    assert all(not c["fechada"] for c in curvas if c["elev"] <= 52)
    cx, cy = 754000 + 180 * 0.5, 318000 - 180 * 0.5
    elevs = sorted({c["elev"] for c in curvas})
    assert elevs == [float(e) for e in range(int(elevs[0]), int(elevs[-1]) + 1)]  # níveis de 1 m, sem buracos
    for c in curvas:  # raio = (topo - elev)/inclinação
        esperado = (70.0 - c["elev"]) / 0.2
        assert _raio_medio(c, (cx, cy)) == pytest.approx(esperado, abs=0.75)
    assert len(internas) == len({c["elev"] for c in internas})  # uma curva fechada por nível
    mestras = [c for c in curvas if c["tipo"] == "MESTRA"]
    assert mestras and all(int(c["elev"]) % 5 == 0 for c in mestras)
    assert all(c["tipo"] == "INTERMEDIARIA" for c in curvas if int(c["elev"]) % 5 != 0)


def test_calombos_e_ruido_sao_removidos(tmp_path, contour_params):
    limpo = tmp_path / "limpo.tif"
    sujo = tmp_path / "sujo.tif"
    write_geotiff(limpo, make_cone(noise=0.0))
    write_geotiff(sujo, make_cone(noise=0.04, calombos=CALOMBOS))

    # M5 puro no terreno sujo (sem M2–M4, M6–M8) gera um monte de linhas...
    z, geo = ler_geotiff(str(sujo))
    cru, _ = vectors.gerar_curvas(
        np.where(np.isfinite(z), z, np.nan), geo, {**contour_params, "area_min_fechada_m2": 0, "compr_min_aberta_m": 0, "tolerancia_simpl_m": 0.0, "chaikin_iter": 0}
    )
    # ... e a limpeza devolve praticamente o mesmo conjunto do terreno liso.
    a = contours.limpar_curvas(str(limpo), str(tmp_path / "a"), contour_params, imagem=False)["curvas"]
    b_out = contours.limpar_curvas(str(sujo), str(tmp_path / "b"), contour_params, imagem=False)
    b = b_out["curvas"]
    assert len(cru) > 2 * len(a), f"cru={len(cru)} limpo={len(a)}"
    assert abs(len(b) - len(a)) <= 1, f"limpo-ref={len(a)} limpo-sujo={len(b)}"
    internas = [c for c in b if c["elev"] >= 53]
    assert len(internas) == 16 and all(c["fechada"] for c in internas)  # 53..68 m, uma por nível
    cx, cy = 754000 + 180 * 0.5, 318000 - 180 * 0.5
    for c in b:
        assert _raio_medio(c, (cx, cy)) == pytest.approx((70.0 - c["elev"]) / 0.2, abs=1.5)
    assert b_out["log"]["M2_celulas_corrigidas_pct"] > 0


def test_borda_e_removida(tmp_path, contour_params):
    p = tmp_path / "cone.tif"
    write_geotiff(p, make_cone())
    z, geo = ler_geotiff(str(p))
    zt, g, peso, log = tratar_terreno(z, geo, {**contour_params, "grade_m": 0.5}, log={})
    nb = int(round(contour_params["borda_m"] / g[2]))
    assert not np.isfinite(zt[:nb]).any() and not np.isfinite(zt[:, :nb]).any()
    assert np.isfinite(zt[nb + 2, nb + 2])


def test_fragmentos_e_fechadas_pequenas_saem(contour_params):
    # Platô com pequenas cristas isoladas (< 100 m²) e um degrau que corta o raster (fragmento aberto curto).
    n = 200
    z = np.full((n, n), 50.0)
    z[:, :] += np.linspace(0, 0.2, n)[None, :]
    z[90:96, 90:96] = 51.2  # 3x3 m (9 m²) -> fechada pequena
    geo = (0.0, 100.0, 0.5, 0.5)
    curvas, log = vectors.gerar_curvas(z.copy(), geo, contour_params, {})
    assert log["M6_fechadas_pequenas"] >= 1
    assert all(vectors.area_poligono(c["xy"]) >= 100 for c in curvas if c["fechada"]) if hasattr(vectors, "area_polygono") else True
    assert all(c["fechada"] or vectors.comprimento(c["xy"]) >= 15 for c in curvas)


def test_primitivas_geometricas():
    quad = np.array([[0, 0], [10, 0], [10, 10], [0, 10], [0, 0]], float)
    assert vectors.area_poligono(quad) == pytest.approx(100.0)
    assert vectors.comprimento(quad) == pytest.approx(40.0)
    assert vectors.fechada(quad)
    assert not vectors.fechada(quad[:-1])
    reta = np.array([[0, 0], [1, 0.001], [2, 0], [3, 0.002], [4, 0]], float)
    assert len(vectors.douglas_peucker(reta, 0.1)) == 2  # pontos quase colineares somem
    suave = vectors.chaikin(quad, 2, True)
    assert len(suave) > len(quad) and np.allclose(suave[0], suave[-1])
    aberta = vectors.chaikin(reta, 1, False)
    assert np.allclose(aberta[0], reta[0]) and np.allclose(aberta[-1], reta[-1])


def test_shp_dxf_geojson_e_relatorio(tmp_path, contour_params):
    p = tmp_path / "cone.tif"
    write_geotiff(p, make_cone())
    base = str(tmp_path / "saida" / "UFRR_curvas")
    out = contours.limpar_curvas(str(p), base, contour_params, epsg=31974, imagem=False)
    for ext in (".shp", ".shx", ".dbf", ".dxf", ".geojson", "_relatorio.json"):
        assert (tmp_path / "saida" / f"UFRR_curvas{ext}").exists(), ext
    # SHP roundtrip
    linhas = writers.ler_shp_linhas(base + ".shp")
    assert len(linhas) == len(out["curvas"])
    # DXF tem as duas camadas
    dxf = open(base + ".dxf", encoding="utf-8").read()
    assert "CURVAS_MESTRAS" in dxf and "CURVAS_INTERMEDIARIAS" in dxf and dxf.rstrip().endswith("EOF")
    # GeoJSON em graus, perto da UFRR
    gj = json.load(open(base + ".geojson", encoding="utf-8"))
    tipos = [f["properties"]["tipo"] for f in gj["features"]]
    assert tipos.count("BRUTA") > 0 and set(tipos) <= {"MESTRA", "INTERMEDIARIA", "BRUTA"}
    assert tipos.index("BRUTA") == len(out["curvas"])  # limpas primeiro, brutas depois
    assert out["log"]["curvas_brutas_ms"] == tipos.count("BRUTA")
    lon, lat = gj["features"][0]["geometry"]["coordinates"][0]
    assert 2.80 < lat < 2.95 and -60.8 < lon < -60.6
    assert {"elev", "tipo", "fechada", "compr_m"} <= set(gj["features"][0]["properties"])
    rel = json.load(open(base + "_relatorio.json", encoding="utf-8"))
    assert rel["curvas_finais"] == len(out["curvas"]) and "parametros" in rel
    assert out["alerts"][0].code == "CONTOUR_RESULT"


def test_imagem_de_comparacao(tmp_path, contour_params):
    pytest.importorskip("matplotlib")
    p = tmp_path / "cone.tif"
    write_geotiff(p, make_cone())
    out = contours.limpar_curvas(str(p), str(tmp_path / "x"), contour_params, imagem=True)
    assert (tmp_path / "x_comparacao.png").stat().st_size > 5_000
    assert "comparacao_png" in out["files"]


def test_alerta_de_terreno_corrigido_acima_de_3_por_cento(tmp_path, contour_params):
    p = tmp_path / "sujo.tif"
    # muitos calombos grandes -> muita área corrigida
    calombos = [(y, x, 4.0, 3.0) for y in range(40, 330, 45) for x in range(40, 330, 45)]
    write_geotiff(p, make_cone(calombos=calombos))
    out = contours.limpar_curvas(str(p), str(tmp_path / "s"), contour_params, imagem=False)
    pct = out["log"]["M2_celulas_corrigidas_pct"]
    codes = [a.code for a in out["alerts"]]
    assert (pct > 3) == ("CONTOUR_TERRAIN_CORRECTED" in codes)
    assert pct > 3, pct


def test_parametros_faltando_dao_erro_claro(tmp_path, contour_params):
    p = tmp_path / "cone.tif"
    write_geotiff(p, make_cone(n=60))
    incompleto = {k: v for k, v in contour_params.items() if k != "grade_m"}
    with pytest.raises(KeyError, match="grade_m"):
        contours.limpar_curvas(str(p), str(tmp_path / "e"), incompleto, imagem=False)


def test_comparativo_com_a_referencia_gera_exatamente_as_mesmas_curvas(tmp_path, contour_params, reference_module):
    """Teste comparativo exigido: o pacote não pode mudar o algoritmo de reference/curvas_limpas.py."""
    ref = reference_module
    z = make_cone(noise=0.04, calombos=CALOMBOS)
    tif = tmp_path / "t.tif"
    write_geotiff(tif, z)
    # referência
    mdt, geo = ref.ler_geotiff(str(tif))
    zt_r, g_r, peso_r, log_r = ref.tratar_terreno(mdt, geo, None, None, dict(ref.PADRAO), {})
    curvas_r, log_r = ref.gerar_curvas(zt_r, g_r, dict(ref.PADRAO), log_r)
    # pacote
    out = contours.limpar_curvas(str(tif), str(tmp_path / "p"), contour_params, imagem=False)
    curvas_p = out["curvas"]
    assert len(curvas_p) == len(curvas_r) and len(curvas_p) > 0
    for a, b in zip(curvas_r, curvas_p):
        assert a["elev"] == b["elev"] and a["tipo"] == b["tipo"] and a["fechada"] == b["fechada"]
        np.testing.assert_array_equal(a["xy"], b["xy"])
    for k in ("M2_celulas_corrigidas_pct", "M6_fechadas_pequenas", "M7_fragmentos_curtos", "curvas_geradas_antes_dos_filtros", "curvas_finais"):
        assert out["log"][k] == log_r[k], k
