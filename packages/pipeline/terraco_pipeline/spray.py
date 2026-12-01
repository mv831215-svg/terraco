"""Aplicação localizada: procura manchas verdes sobre solo exposto no mapa em blocos (MBTiles) do projeto.

Serve para "verde sobre marrom" (dessecação, pousio, antes do plantio). Dentro de uma lavoura fechada a cor não separa
a planta daninha da cultura: lá as áreas são desenhadas à mão no painel. Os valores iniciais ficam em
``pulverizacao_padrao.json``.
"""
from __future__ import annotations

import io
import json
import math
import sqlite3
from pathlib import Path
from typing import Callable

import numpy as np
from PIL import Image
from scipy import ndimage
from skimage.draw import polygon2mask
from skimage.measure import approximate_polygon, find_contours
from skimage.morphology import disk

TILE = 256
_M_POR_PX_Z0 = 156543.03392804097  # Web Mercator, no equador


class SprayError(Exception):
    """Mensagem pronta para o operador."""


def defaults() -> dict:
    return json.loads(Path(__file__).with_name("pulverizacao_padrao.json").read_text(encoding="utf-8"))


def lonlat_to_px(lon: float, lat: float, z: int) -> tuple[float, float]:
    n = TILE * 2**z
    s = math.sin(math.radians(lat))
    return (lon + 180) / 360 * n, (0.5 - math.log((1 + s) / (1 - s)) / (4 * math.pi)) * n


def px_to_lonlat(x: float, y: float, z: int) -> tuple[float, float]:
    n = TILE * 2**z
    return x / n * 360 - 180, math.degrees(math.atan(math.sinh(math.pi * (1 - 2 * y / n))))


def resolution_m(lat: float, z: int) -> float:
    return _M_POR_PX_Z0 * math.cos(math.radians(lat)) / 2**z


def _window(db: sqlite3.Connection, boundary: list | None, cfg: dict) -> tuple[int, int, int, int, int, float]:
    """(zoom, coluna inicial, linha inicial (XYZ), colunas, linhas, metros por pixel) da área a examinar."""
    zooms = [r[0] for r in db.execute("SELECT DISTINCT zoom_level FROM tiles ORDER BY zoom_level DESC")]
    if not zooms:
        raise SprayError("O mapa deste projeto está vazio. Gere o mapa em alta resolução de novo.")
    meta = dict(db.execute("SELECT name, value FROM metadata").fetchall())
    west, south, east, north = (float(v) for v in meta["bounds"].split(","))
    if boundary:
        lons, lats = [p[0] for p in boundary], [p[1] for p in boundary]
        west, east = max(west, min(lons)), min(east, max(lons))
        south, north = max(south, min(lats)), min(north, max(lats))
        if west >= east or south >= north:
            raise SprayError("O talhão desenhado está fora da área mapeada.")
    lat = (south + north) / 2
    for z in zooms:  # do mais detalhado para o mais amplo
        x0, y0 = lonlat_to_px(west, north, z)
        x1, y1 = lonlat_to_px(east, south, z)
        c0, r0 = int(x0 // TILE), int(y0 // TILE)
        cols, rows = int(x1 // TILE) - c0 + 1, int(y1 // TILE) - r0 + 1
        fine_enough = resolution_m(lat, z) >= cfg["resolucao_m"]
        fits = cols * rows * TILE * TILE <= cfg["max_megapixels"] * 1e6
        if (fine_enough and fits) or z == zooms[-1]:
            return z, c0, r0, cols, rows, resolution_m(lat, z)
    raise SprayError("Não consegui escolher a resolução do mapa.")  # inalcançável: o último nível sempre retorna


def _remove_small(mask: np.ndarray, min_px: float) -> np.ndarray:
    labels, n = ndimage.label(mask)
    if not n:
        return mask
    keep = np.bincount(labels.ravel()) >= min_px
    keep[0] = False
    return keep[labels]


def _rings(component: np.ndarray, x0: int, y0: int, z: int, tolerance: float) -> list[list[list[float]]]:
    """Anéis GeoJSON de uma mancha: o primeiro é o contorno (anti-horário), os outros são buracos (horário)."""
    found = []
    for c in find_contours(np.pad(component, 1).astype(np.uint8), 0.5):
        simple = approximate_polygon(c, tolerance)
        if len(simple) < 4:
            simple = c
        # pixel i ocupa [i, i+1]; o contorno vem em centros de pixel com a borda de 1 px do preenchimento
        ring = [px_to_lonlat(x0 + col - 0.5, y0 + row - 0.5, z) for row, col in simple]
        if ring[0] != ring[-1]:
            ring.append(ring[0])
        if len(ring) >= 4:
            area = sum(a[0] * b[1] - b[0] * a[1] for a, b in zip(ring, ring[1:])) / 2
            found.append((area, ring))
    if not found:
        return []
    found.sort(key=lambda f: -abs(f[0]))
    rings = []
    for i, (area, ring) in enumerate(found):
        if (area > 0) != (i == 0):
            ring = ring[::-1]
        rings.append([[round(lon, 8), round(lat, 8)] for lon, lat in ring])
    return rings


def detect(
    mbtiles: Path,
    boundary: list | None = None,
    sensitivity: str = "media",
    min_area_m2: float | None = None,
    margin_m: float | None = None,
    progress: Callable[[float], None] = lambda _p: None,
) -> dict:
    """GeoJSON (WGS 84) das manchas, da maior para a menor, mais um resumo em ``stats``."""
    cfg = defaults()
    if sensitivity not in cfg["sensibilidade"]:
        raise SprayError("Sensibilidade desconhecida.")
    min_area_m2 = cfg["mancha_minima_m2"] if min_area_m2 is None else float(min_area_m2)
    margin_m = cfg["margem_m"] if margin_m is None else float(margin_m)
    if not 0 <= min_area_m2 <= 10000 or not 0 <= margin_m <= 20:
        raise SprayError("Tamanho mínimo ou margem fora do permitido.")
    if boundary is not None and len(boundary) < 3:
        raise SprayError("O talhão precisa de pelo menos 3 pontos.")
    if not Path(mbtiles).is_file():
        raise SprayError("Este projeto não tem o mapa em alta resolução neste computador.")
    threshold = cfg["sensibilidade"][sensitivity]

    db = sqlite3.connect(f"{Path(mbtiles).resolve().as_uri()}?mode=ro", uri=True)
    try:
        z, c0, r0, cols, rows, res = _window(db, boundary, cfg)
        green = np.zeros((rows * TILE, cols * TILE), bool)
        valid = np.zeros_like(green)
        query = (
            "SELECT tile_column, tile_row, tile_data FROM tiles WHERE zoom_level = ? "
            "AND tile_column BETWEEN ? AND ? AND tile_row BETWEEN ? AND ?"
        )
        top = 2**z - 1  # o MBTiles conta as linhas de baixo para cima
        args = (z, c0, c0 + cols - 1, top - (r0 + rows - 1), top - r0)
        for i, (col, tms, data) in enumerate(db.execute(query, args)):
            rgba = np.asarray(Image.open(io.BytesIO(data)).convert("RGBA"), np.float32)
            r, g, b, a = (rgba[..., k] for k in range(4))
            total = r + g + b
            ok = a > 200
            exg = (2 * g - r - b) / np.maximum(total, 1)  # excesso de verde, independente do brilho
            y, x = (top - tms - r0) * TILE, (col - c0) * TILE
            valid[y : y + TILE, x : x + TILE] = ok
            green[y : y + TILE, x : x + TILE] = ok & (exg > threshold) & (total > cfg["brilho_minimo"])
            if i % 20 == 0:
                progress(min(60.0, 60.0 * (i + 1) / (cols * rows)))
    finally:
        db.close()

    x0, y0 = c0 * TILE, r0 * TILE
    inside = np.ones_like(green)
    if boundary:
        pts = [lonlat_to_px(lon, lat, z) for lon, lat in boundary]
        inside = polygon2mask(green.shape, [(y - y0 - 0.5, x - x0 - 0.5) for x, y in pts])
    mapped_px = int(np.count_nonzero(valid & inside))
    if not mapped_px:
        raise SprayError("Não há imagem dentro da área escolhida.")

    px_area = res * res
    mask = ndimage.binary_opening(green & inside)  # tira pontos soltos
    del green
    progress(70)
    mask = _remove_small(mask, max(1.0, min_area_m2 / px_area))
    radius = round(margin_m / res)
    if radius:
        mask = ndimage.binary_dilation(mask, structure=disk(radius)) & inside
    progress(80)
    holes = ndimage.binary_fill_holes(mask) & ~mask  # buraco menor que a mancha mínima não vale um contorno
    mask |= holes & ~_remove_small(holes, max(1.0, min_area_m2 / px_area))

    labels, n = ndimage.label(mask)
    sizes = np.bincount(labels.ravel(), minlength=n + 1)
    slices = ndimage.find_objects(labels)
    order = sorted(range(1, n + 1), key=lambda k: -sizes[k])
    features = []
    kept_px = 0
    for done, k in enumerate(order[: cfg["max_manchas"]]):
        sy, sx = slices[k - 1]
        rings = _rings(labels[sy, sx] == k, x0 + sx.start, y0 + sy.start, z, cfg["simplificar_px"])
        if rings:
            area = float(sizes[k]) * px_area
            kept_px += int(sizes[k])
            features.append({"type": "Feature", "properties": {"area_m2": round(area, 2), "origem": "auto"},
                             "geometry": {"type": "Polygon", "coordinates": rings}})
        if done % 50 == 0:
            progress(80 + 19 * done / max(1, min(n, cfg["max_manchas"])))
    progress(100)
    left_out = order[cfg["max_manchas"] :]
    return {
        "type": "FeatureCollection",
        "features": features,
        "stats": {
            "mapped_m2": round(mapped_px * px_area, 1),
            "spots_m2": round(kept_px * px_area, 1),
            "spots": len(features),
            "left_out": len(left_out),
            "left_out_m2": round(float(sum(sizes[k] for k in left_out)) * px_area, 1),
            "resolution_m": round(res, 4),
            "sensitivity": sensitivity,
            "min_area_m2": min_area_m2,
            "margin_m": margin_m,
        },
    }
