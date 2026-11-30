"""GeoJSON das curvas para o painel (MapLibre lê graus WGS 84)."""
from __future__ import annotations

import json
from typing import Callable

from .vectors import comprimento


def _pt(x: float, y: float, to_lonlat) -> list[float]:
    """Graus com 7 casas (~1 cm) ou metros com 2 casas: o GeoJSON é só para exibir no painel."""
    if to_lonlat:
        lon, lat = to_lonlat(float(x), float(y))
        return [round(lon, 7), round(lat, 7)]
    return [round(float(x), 2), round(float(y), 2)]


def curvas_para_geojson(
    curvas: list[dict],
    to_lonlat: Callable[[float, float], tuple[float, float]] | None = None,
    brutas: list[dict] | None = None,
) -> dict:
    """Curvas limpas (MESTRA/INTERMEDIARIA) e, depois delas, as linhas brutas (tipo BRUTA) para o "Comparar antes/depois"."""
    features = []
    for c in curvas:
        xy = c["xy"]
        coords = [_pt(x, y, to_lonlat) for x, y in xy]
        features.append(
            {
                "type": "Feature",
                "properties": {
                    "elev": c["elev"],
                    "tipo": c["tipo"],
                    "fechada": bool(c["fechada"]),
                    "compr_m": round(comprimento(xy), 2),
                },
                "geometry": {"type": "LineString", "coordinates": coords},
            }
        )
    for c in brutas or []:
        coords = [_pt(x, y, to_lonlat) for x, y in c["xy"]]
        features.append(
            {
                "type": "Feature",
                "properties": {"elev": c["elev"], "tipo": "BRUTA", "fechada": bool(c["fechada"])},
                "geometry": {"type": "LineString", "coordinates": coords},
            }
        )
    return {"type": "FeatureCollection", "features": features}


def escrever_geojson(caminho: str, curvas: list[dict], to_lonlat=None, brutas: list[dict] | None = None) -> None:
    with open(caminho, "w", encoding="utf-8") as f:
        json.dump(curvas_para_geojson(curvas, to_lonlat, brutas), f, ensure_ascii=False, separators=(",", ":"))
