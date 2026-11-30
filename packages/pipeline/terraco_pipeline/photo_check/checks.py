"""Checagem das fotos (stage photo_check, fora do Metashape): EXIF/XMP e pixels das fotos."""
from __future__ import annotations

import os
import statistics
import time
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from typing import Iterable

import numpy as np
from PIL import Image
from scipy import ndimage

from .. import crs
from ..alerts import Alert, fmt_num, make_alert
from .exif import read_photo_info
from .geometry import analyze_flight, footprint_m, gsd_cm, sensor_size_mm
from .models import CheckItem, PhotoCheckLimits, PhotoCheckResult, PhotoInfo

PHOTO_EXTS = {".jpg", ".jpeg"}
BLUR_SIDE_PX = 1000
THUMB_SIDE_PX = 160


def list_photos(source: str | Path | Iterable[str | Path]) -> list[Path]:
    if isinstance(source, (str, Path)):
        p = Path(source)
        if p.is_dir():
            return sorted(f for f in p.iterdir() if f.is_file() and f.suffix.lower() in PHOTO_EXTS)
        return [p]
    return sorted(Path(s) for s in source)


def sharpness(path: str | Path) -> float:
    """Variância do Laplaciano da imagem em tons de cinza reduzida a 1.000 px (maior = mais nítida)."""
    with Image.open(path) as im:
        im.draft("L", (BLUR_SIDE_PX, BLUR_SIDE_PX))  # JPEG decodifica já reduzido: bem mais rápido
        g = im.convert("L")
        g.thumbnail((BLUR_SIDE_PX, BLUR_SIDE_PX))
        arr = np.asarray(g, dtype=np.float32)
    return float(ndimage.laplace(arr).var())


def _save_thumb(path: str, thumbs_dir: Path) -> str:
    thumbs_dir.mkdir(parents=True, exist_ok=True)
    out = thumbs_dir / (Path(path).stem + "_thumb.jpg")
    with Image.open(path) as im:
        im.draft("RGB", (THUMB_SIDE_PX * 2, THUMB_SIDE_PX * 2))
        im = im.convert("RGB")
        im.thumbnail((THUMB_SIDE_PX, THUMB_SIDE_PX))
        im.save(out, quality=70)
    return str(out)


def _load(path: Path) -> PhotoInfo:
    info = read_photo_info(path)
    info.sharpness = sharpness(path)
    return info


def _pct(v: float) -> str:
    return fmt_num(round(v), 0) + "%"


def run_photo_check(
    source: str | Path | Iterable[str | Path],
    *,
    limits: PhotoCheckLimits | dict | None = None,
    default_height_m: float | None = None,
    thumbs_dir: str | Path | None = None,
    workers: int | None = None,
) -> PhotoCheckResult:
    """Roda todas as checagens e devolve métricas, itens de checagem (OK/Conferir/Info) e alertas.

    ``default_height_m``: altura de voo a usar quando o XMP não traz RelativeAltitude (câmeras não DJI).
    """
    t0 = time.perf_counter()
    lim = limits if isinstance(limits, PhotoCheckLimits) else PhotoCheckLimits(**(limits or {}))
    files = list_photos(source)
    if not files:
        raise FileNotFoundError("Nenhuma foto JPG encontrada.")
    with ThreadPoolExecutor(max_workers=workers or min(8, (os.cpu_count() or 2))) as ex:
        photos = list(ex.map(_load, files))

    alerts: list[Alert] = []
    checks: list[CheckItem] = []
    metrics: dict = {}
    n = len(photos)

    # --- GPS ---------------------------------------------------------------------------
    with_gps = [p for p in photos if p.has_gps]
    n_no_gps = n - len(with_gps)
    gps_pct = 100.0 * len(with_gps) / n
    gps_ok = gps_pct >= lim.gps_min_pct
    if not gps_ok:
        alerts.append(make_alert("PHOTOS_NO_GPS", n=n_no_gps))
    checks.append(
        CheckItem(key="gps", label="GPS nas fotos", status="ok" if gps_ok else "review",
                  value=f"{len(with_gps)} de {n} fotos",
                  detail="Todas as fotos têm posição." if gps_ok else f"{n_no_gps} fotos sem GPS ficam fora do alinhamento.")
    )
    metrics.update(n_photos=n, n_with_gps=len(with_gps), n_no_gps=n_no_gps)

    # --- Posição e coordenadas -------------------------------------------------------------
    center_lat = center_lon = None
    epsg = None
    xy = None
    if with_gps:
        center_lat, center_lon = crs.mean_position((p.lat, p.lon) for p in with_gps)
        try:
            epsg = crs.epsg_sirgas2000_utm(center_lat, center_lon)
        except crs.UnsupportedZoneError as e:
            metrics["epsg_error"] = str(e)
        zone = crs.utm_zone(center_lon)
        xy = np.array([crs.wgs84_to_utm(p.lat, p.lon, zone)[:2] for p in with_gps])
    metrics["suggested_epsg"] = epsg

    # --- Borrão --------------------------------------------------------------------------
    sharp = [p.sharpness for p in photos if p.sharpness is not None]
    median_sharp = statistics.median(sharp) if sharp else 0.0
    for p in photos:
        p.blurry = bool(p.sharpness is not None and median_sharp > 0 and p.sharpness < lim.blur_ratio_of_median * median_sharp)
    blurry = [p for p in photos if p.blurry]
    if thumbs_dir:
        for p in blurry:
            p.thumbnail = _save_thumb(p.path, Path(thumbs_dir))
    if blurry:
        alerts.append(make_alert("PHOTOS_BLURRY", n=len(blurry)))
    checks.append(
        CheckItem(key="blur", label="Fotos borradas", status="review" if blurry else "ok",
                  value=f"{len(blurry)} de {n} fotos",
                  detail="Recomendado ignorar as borradas." if blurry else "Nitidez uniforme no voo.")
    )
    metrics.update(n_blurry=len(blurry), median_sharpness=round(median_sharp, 2))

    # --- Câmera ---------------------------------------------------------------------------
    cam = next((p for p in photos if p.focal_mm and p.focal_35mm and p.width_px and p.height_px), None)
    named = next((p for p in photos if p.camera_model), None)
    cam_name = " ".join(x for x in ((named.camera_make if named else None), (named.camera_model if named else None)) if x) or "desconhecida"
    camera_ok = cam is not None
    checks.append(
        CheckItem(key="camera", label="Câmera", status="ok" if camera_ok else "review", value=cam_name,
                  detail=(f"Focal {fmt_num(cam.focal_mm, 2)} mm." if camera_ok else "Câmera desconhecida: sobreposição e GSD não puderam ser estimados."))
    )
    metrics["camera"] = cam_name

    # --- Altura de voo --------------------------------------------------------------------
    rel = [p.rel_altitude_m for p in photos if p.rel_altitude_m is not None]
    height = None
    if rel:
        height = float(statistics.median(rel))
        var_pct = (max(rel) - min(rel)) / height * 100.0 if height > 0 else 0.0
        ok = var_pct < lim.altitude_variation_max_pct
        metrics.update(altitude_variation_pct=round(var_pct, 1), flight_height_m=round(height, 1))
        checks.append(
            CheckItem(key="altitude", label="Altura de voo", status="ok" if ok else "review",
                      value=f"{fmt_num(height, 1)} m",
                      detail=f"Variação de {fmt_num(var_pct, 1)}%" + ("." if ok else f" (limite {fmt_num(lim.altitude_variation_max_pct, 0)}%): confira se o voo seguiu o terreno."))
        )
    elif default_height_m:
        height = float(default_height_m)
        metrics["flight_height_m"] = height
        checks.append(CheckItem(key="altitude", label="Altura de voo", status="info", value=f"{fmt_num(height, 1)} m",
                                detail="Altura informada manualmente (as fotos não trazem altura relativa)."))
    else:
        checks.append(CheckItem(key="altitude", label="Altura de voo", status="info", value="não informada",
                                detail="As fotos não trazem altura relativa (XMP da DJI)."))

    # --- GSD, sobreposição e borda --------------------------------------------------------------
    gsd = None
    can_geom = bool(camera_ok and height and xy is not None and len(xy) >= 2)
    if camera_ok and height:
        sw, sh = sensor_size_mm(cam.focal_mm, cam.focal_35mm, cam.width_px, cam.height_px)
        gsd = gsd_cm(height, cam.focal_mm, sw, cam.width_px)
        metrics.update(gsd_cm=round(gsd, 2), sensor_mm=[round(sw, 2), round(sh, 2)])
        checks.append(CheckItem(key="gsd", label="GSD previsto", status="info", value=f"{fmt_num(gsd, 2)} cm/px",
                                detail="Altura × pixel / focal."))
    else:
        checks.append(CheckItem(key="gsd", label="GSD previsto", status="info", value="não estimado",
                                detail="Faltam a câmera ou a altura de voo."))

    if can_geom:
        across, along = footprint_m(height, cam.focal_mm, sw, sh)
        order_src = [p for p in with_gps]
        if all(p.taken_at for p in order_src):
            order = np.argsort([p.taken_at.timestamp() for p in order_src], kind="stable")
        else:
            order = np.argsort([p.name for p in order_src], kind="stable")
        g = analyze_flight(xy, order, along, across, line_gap_factor=lim.line_gap_factor, edge_min_photos=lim.edge_min_photos)
        metrics.update(
            footprint_m=[round(across, 1), round(along, 1)], flight_lines=g.n_lines, heading_deg=round(g.heading_deg, 1),
            overlap_frontal_pct=None if g.frontal_overlap_pct is None else round(g.frontal_overlap_pct, 1),
            overlap_lateral_pct=None if g.lateral_overlap_pct is None else round(g.lateral_overlap_pct, 1),
            edge_weak_pct=None if g.edge_weak_pct is None else round(g.edge_weak_pct, 1),
            area_ha_est=round(g.area_ha, 1),
        )
        f_ok = g.frontal_overlap_pct is None or g.frontal_overlap_pct >= lim.overlap_frontal_min_pct
        l_ok = g.lateral_overlap_pct is None or g.lateral_overlap_pct >= lim.overlap_lateral_min_pct
        if not (f_ok and l_ok):
            alerts.append(make_alert("PHOTOS_LOW_OVERLAP", f=round(g.frontal_overlap_pct or 0), l=round(g.lateral_overlap_pct) if g.lateral_overlap_pct is not None else "n/d"))
        lat_txt = _pct(g.lateral_overlap_pct) if g.lateral_overlap_pct is not None else "n/d (1 linha)"
        checks.append(CheckItem(key="overlap", label="Sobreposição estimada", status="ok" if (f_ok and l_ok) else "review",
                                value=f"{_pct(g.frontal_overlap_pct or 0)} frontal · {lat_txt} lateral",
                                detail=f"Limite: {fmt_num(lim.overlap_frontal_min_pct, 0)}% frontal e {fmt_num(lim.overlap_lateral_min_pct, 0)}% lateral."))
        edge = g.edge_weak_pct or 0.0
        edge_ok = edge <= lim.edge_weak_max_pct
        if not edge_ok:
            alerts.append(make_alert("FLIGHT_EDGE_WEAK", pct=round(edge)))
        checks.append(CheckItem(key="edge", label="Cobertura de borda", status="ok" if edge_ok else "review",
                                value=f"{fmt_num(edge, 1)}% da área com menos de {lim.edge_min_photos} fotos",
                                detail="Limite: 10% da área." if edge_ok else "Espere manchas nas extremidades."))
    else:
        for key, label in (("overlap", "Sobreposição estimada"), ("edge", "Cobertura de borda")):
            checks.append(CheckItem(key=key, label=label, status="info", value="não estimada",
                                    detail="Faltam GPS, câmera ou altura de voo."))

    order_keys = ["gps", "altitude", "overlap", "edge", "blur", "camera", "gsd"]
    checks.sort(key=lambda c: order_keys.index(c.key))
    metrics["elapsed_s"] = round(time.perf_counter() - t0, 2)
    return PhotoCheckResult(
        n_photos=n, n_with_gps=len(with_gps), checks=checks, alerts=alerts, metrics=metrics, photos=photos,
        center_lat=center_lat, center_lon=center_lon, suggested_epsg=epsg,
        flight_height_m=height, gsd_cm=None if gsd is None else round(gsd, 2),
    )
