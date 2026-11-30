"""Gera JPEGs sintéticos com EXIF GPS e XMP da DJI, e voos em grade, para testar a checagem das fotos."""
from __future__ import annotations

import math
from datetime import datetime, timedelta
from pathlib import Path

import numpy as np
from PIL import Image, ImageFilter

from terraco_pipeline import crs

UFRR = (2.869, -60.71)
# DJI Air 2S: sensor 1", focal 8,38 mm (22 mm equivalente), 5472 x 3648
AIR2S = dict(make="DJI", model="FC3582", focal=8.38, focal35=22.0, px=(5472, 3648))
# pegada a 63 m: lado maior ~ 103 m, lado menor ~ 69 m (calculada pela equivalência de 35 mm)


def _xmp(rel_alt: float) -> bytes:
    return (
        '<x:xmpmeta xmlns:x="adobe:ns:meta/"><rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#">'
        f'<rdf:Description xmlns:drone-dji="http://www.dji.com/drone-dji/1.0/" drone-dji:RelativeAltitude="{rel_alt:+.3f}" '
        'drone-dji:AbsoluteAltitude="+95.0"/></rdf:RDF></x:xmpmeta>'
    ).encode()


def _dms(v: float):
    v = abs(v)
    d = int(v)
    m = int((v - d) * 60)
    s = (v - d - m / 60) * 3600
    return (float(d), float(m), float(round(s, 4)))


def write_photo(path, lat=None, lon=None, rel_alt=63.0, taken_at=None, blur=0.0, seed=0, camera=AIR2S,
                size=(480, 320), xmp=True, gps_alt=95.0):
    rng = np.random.default_rng(seed)
    base = rng.integers(0, 255, (size[1], size[0]), dtype=np.uint8)
    im = Image.fromarray(base, "L").convert("RGB")
    if blur:
        im = im.filter(ImageFilter.GaussianBlur(blur))
    exif = Image.Exif()
    if camera:
        exif[271], exif[272] = camera["make"], camera["model"]
        ifd = exif.get_ifd(0x8769)
        if camera.get("focal"):
            ifd[37386] = camera["focal"]
        if camera.get("focal35"):
            ifd[41989] = int(camera["focal35"])
        if camera.get("px"):
            ifd[40962], ifd[40963] = camera["px"]
        if taken_at:
            ifd[36867] = taken_at.strftime("%Y:%m:%d %H:%M:%S")
    if lat is not None:
        g = exif.get_ifd(0x8825)
        g[1], g[2] = ("N" if lat >= 0 else "S"), _dms(lat)
        g[3], g[4] = ("E" if lon >= 0 else "W"), _dms(lon)
        g[5], g[6] = 0, gps_alt
    kw = {"xmp": _xmp(rel_alt)} if (xmp and rel_alt is not None) else {}
    im.save(path, "JPEG", exif=exif, quality=85, **kw)
    return Path(path)


def grid_flight(folder, *, lines=5, per_line=9, height=63.0, frontal=0.80, lateral=0.70, heading_deg=0.0,
                camera=AIR2S, rel_alt=None, blur_idx=(), no_gps_idx=(), jitter=0.0, seed=1, start=None):
    """Voo em 'ceifa' (vai e volta) centrado na UFRR. Devolve (caminhos, dict com as medidas verdadeiras)."""
    folder = Path(folder)
    folder.mkdir(parents=True, exist_ok=True)
    sw = 13.2 * 1.0
    # mesma conta do pacote: lado maior/menor da pegada pela equivalência de 35 mm
    crop = camera["focal35"] / camera["focal"]
    diag = math.hypot(36, 24) / crop
    k = diag / math.hypot(*camera["px"])
    sensor_w, sensor_h = camera["px"][0] * k, camera["px"][1] * k
    across = height * sensor_w / camera["focal"]
    along = height * sensor_h / camera["focal"]
    d_along = along * (1 - frontal)
    d_across = across * (1 - lateral)
    zone = crs.utm_zone(UFRR[1])
    e0, n0, _, _ = crs.wgs84_to_utm(*UFRR)
    rng = np.random.default_rng(seed)
    th = math.radians(heading_deg)
    t = start or datetime(2024, 5, 10, 9, 0, 0)
    paths, idx = [], 0
    for li in range(lines):
        order = range(per_line) if li % 2 == 0 else range(per_line - 1, -1, -1)
        for pi in order:
            u = (pi - (per_line - 1) / 2) * d_along
            v = (li - (lines - 1) / 2) * d_across
            if jitter:
                u += rng.normal(0, jitter)
                v += rng.normal(0, jitter)
            x = e0 + u * math.cos(th) - v * math.sin(th)
            y = n0 + u * math.sin(th) + v * math.cos(th)
            lat, lon = crs.utm_to_wgs84(x, y, zone, True)
            gps = (None, None) if idx in no_gps_idx else (lat, lon)
            alt = rel_alt(idx) if callable(rel_alt) else (height if rel_alt is None else rel_alt)
            p = write_photo(folder / f"DJI_{idx:04d}.JPG", *gps, rel_alt=alt, taken_at=t + timedelta(seconds=2 * idx),
                            blur=6.0 if idx in blur_idx else 0.0, seed=idx, camera=camera)
            paths.append(p)
            idx += 1
    return paths, dict(across=across, along=along, frontal=frontal * 100, lateral=lateral * 100, lines=lines)
