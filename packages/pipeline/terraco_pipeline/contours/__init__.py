"""Limpeza de curvas de nível M1–M9.

Os módulos ``raster_io``, ``terrain``, ``vectors`` e ``writers`` são o código de
``reference/curvas_limpas.py`` (validado no piloto UFRR: 608 -> 14 curvas) separado por
responsabilidade. O algoritmo não muda sem teste comparativo (ver tests/test_contours.py).
"""
from __future__ import annotations

import json
from pathlib import Path
from typing import Any

from ..alerts import CONTOUR_CORRECTED_LIMIT_PCT, Alert, make_alert
from ..crs import epsg_to_wgs84_fn
from .geojson import escrever_geojson
from .raster_io import ler_geotiff, reamostrar_media
from .terrain import tratar_terreno
from .vectors import comprimento, gerar_curvas
from .writers import escrever_dxf, escrever_shp, imagem_comparacao, ler_shp_linhas

CONTOUR_PARAM_KEYS = (
    "intervalo_m", "mestra_cada", "grade_m", "janela_mediana_m", "limite_residuo_m",
    "janela_mediana2_m", "limite_residuo2_m", "sigma_solo_m", "sigma_vegetacao_m",
    "altura_vegetacao_m", "borda_m", "area_min_fechada_m2", "compr_min_aberta_m",
    "tolerancia_simpl_m", "chaikin_iter",
)


def check_params(P: dict[str, Any]) -> dict[str, Any]:
    missing = [k for k in CONTOUR_PARAM_KEYS if k not in P]
    if missing:
        raise KeyError("Parâmetros de curvas ausentes no perfil: " + ", ".join(missing))
    return P


def limpar_curvas(
    mdt_path: str,
    saida_base: str,
    P: dict[str, Any],
    *,
    mds_path: str | None = None,
    brutas_path: str | None = None,
    prj_path: str | None = None,
    epsg: int | None = None,
    imagem: bool = True,
) -> dict[str, Any]:
    """Roda M1–M9 e grava SHP, DXF, GeoJSON, imagem de comparação e relatório JSON.

    ``P`` são os parâmetros do perfil (etapa ``contours``). Devolve o log, os arquivos e os alertas.
    """
    check_params(P)
    mdt, geo = ler_geotiff(mdt_path)
    mds, geo_mds = ler_geotiff(mds_path) if mds_path else (None, None)
    log: dict[str, Any] = {"parametros": {k: P[k] for k in CONTOUR_PARAM_KEYS}}
    zt, g, peso, log = tratar_terreno(mdt, geo, P, mds=mds, geo_mds=geo_mds, log=log)
    curvas, log = gerar_curvas(zt, g, P, log)

    files: dict[str, str] = {}
    Path(saida_base).parent.mkdir(parents=True, exist_ok=True)
    escrever_shp(saida_base, curvas, prj_path)
    files["shp"] = saida_base + ".shp"
    escrever_dxf(saida_base + ".dxf", curvas)
    files["dxf"] = saida_base + ".dxf"
    to_lonlat = epsg_to_wgs84_fn(epsg) if epsg else None
    # Linhas brutas = marching squares direto no MDT reamostrado (M1), sem M2–M4 e sem os filtros M6–M8.
    z_bruto, g_bruto = reamostrar_media(mdt, geo, P["grade_m"])
    cru = {**P, "area_min_fechada_m2": 0, "compr_min_aberta_m": 0, "tolerancia_simpl_m": 0.3, "chaikin_iter": 0}  # 0,3 m: só para exibir
    brutas_ms, _ = gerar_curvas(z_bruto, g_bruto, cru, {})
    log_brutas_ms = len(brutas_ms)
    escrever_geojson(saida_base + ".geojson", curvas, to_lonlat, brutas_ms)
    files["geojson"] = saida_base + ".geojson"

    brutas = ler_shp_linhas(brutas_path) if brutas_path else []
    log["curvas_brutas_entrada"] = len(brutas)
    log["curvas_brutas_ms"] = log_brutas_ms  # linhas "antes" quando não há curvas brutas do Agisoft
    log["mestras"] = sum(c["tipo"] == "MESTRA" for c in curvas)
    log["comprimento_total_km"] = round(sum(comprimento(c["xy"]) for c in curvas) / 1000, 2)
    if imagem:
        try:
            imagem_comparacao(
                saida_base + "_comparacao.png", zt, g, brutas, curvas, peso,
                "Antes: %d linhas (curvas brutas do Agisoft)" % len(brutas),
                "Depois: %d curvas limpas (mestras a cada %g m)" % (len(curvas), P["intervalo_m"] * P["mestra_cada"]),
            )
            files["comparacao_png"] = saida_base + "_comparacao.png"
        except ImportError:  # matplotlib é opcional
            log["imagem_comparacao"] = "matplotlib ausente"

    alerts: list[Alert] = []
    antes = log["curvas_brutas_entrada"] or log["curvas_brutas_ms"]
    result_alert = make_alert("CONTOUR_RESULT", antes=antes, depois=log["curvas_finais"])
    result_alert.data["antes_origem"] = "agisoft" if brutas else "marching_squares"
    alerts.append(result_alert)
    corrigido = log.get("M2_celulas_corrigidas_pct", 0.0)
    if corrigido > CONTOUR_CORRECTED_LIMIT_PCT:
        alerts.append(make_alert("CONTOUR_TERRAIN_CORRECTED", pct=corrigido))

    with open(saida_base + "_relatorio.json", "w", encoding="utf-8") as f:
        json.dump(log, f, indent=2, ensure_ascii=False)
    files["relatorio_json"] = saida_base + "_relatorio.json"
    return {"log": log, "files": files, "alerts": alerts, "curvas": curvas}
