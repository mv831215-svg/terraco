"""Leitura de EXIF (GPS, câmera) e do XMP da DJI com Pillow."""
from __future__ import annotations

import math
import re
from datetime import datetime
from pathlib import Path

from PIL import Image

from .models import PhotoInfo

_TAG_MAKE, _TAG_MODEL = 271, 272
_IFD_EXIF, _IFD_GPS = 0x8769, 0x8825
_EXIF_DATETIME_ORIGINAL, _EXIF_FOCAL, _EXIF_FOCAL35 = 36867, 37386, 41989
_EXIF_PIXEL_X, _EXIF_PIXEL_Y = 40962, 40963

_XMP_RE_CACHE: dict[str, re.Pattern] = {}


def _num(v) -> float | None:
    try:
        f = float(v)
    except (TypeError, ValueError, ZeroDivisionError):
        return None
    return f if math.isfinite(f) else None


def _dms_to_deg(dms, ref) -> float | None:
    try:
        d, m, s = (float(x) for x in dms)
    except (TypeError, ValueError, ZeroDivisionError):
        return None
    deg = d + m / 60.0 + s / 3600.0
    if isinstance(ref, bytes):
        ref = ref.decode(errors="ignore")
    if str(ref).upper() in ("S", "W"):
        deg = -deg
    return deg


def _xmp_value(xmp: str, names: tuple[str, ...]) -> float | None:
    for name in names:
        pat = _XMP_RE_CACHE.setdefault(
            name,
            re.compile(rf'(?:drone-dji:|[A-Za-z0-9]+:){name}\s*=\s*"([^"]+)"|<(?:drone-dji:|[A-Za-z0-9]+:){name}>\s*([^<\s]+)\s*<'),
        )
        m = pat.search(xmp)
        if m:
            val = _num((m.group(1) or m.group(2)).replace("+", ""))
            if val is not None:
                return val
    return None


def read_xmp(path: str | Path) -> str:
    """Devolve o pacote XMP do arquivo (os primeiros 256 KB bastam para o JPEG da DJI)."""
    with open(path, "rb") as f:
        head = f.read(262144)
    a = head.find(b"<x:xmpmeta")
    if a < 0:
        return ""
    b = head.find(b"</x:xmpmeta>", a)
    return head[a : (b + 12 if b > 0 else len(head))].decode("utf-8", errors="ignore")


def read_photo_info(path: str | Path) -> PhotoInfo:
    path = Path(path)
    info = PhotoInfo(path=str(path), name=path.name)
    with Image.open(path) as im:
        info.width_px, info.height_px = im.size
        exif = im.getexif()
        info.camera_make = (str(exif.get(_TAG_MAKE)).strip("\x00 ") or None) if exif.get(_TAG_MAKE) else None
        info.camera_model = (str(exif.get(_TAG_MODEL)).strip("\x00 ") or None) if exif.get(_TAG_MODEL) else None
        exif_ifd = exif.get_ifd(_IFD_EXIF)
        info.focal_mm = _num(exif_ifd.get(_EXIF_FOCAL))
        info.focal_35mm = _num(exif_ifd.get(_EXIF_FOCAL35))
        px, py = _num(exif_ifd.get(_EXIF_PIXEL_X)), _num(exif_ifd.get(_EXIF_PIXEL_Y))
        if px and py:
            info.width_px, info.height_px = int(px), int(py)
        raw_dt = exif_ifd.get(_EXIF_DATETIME_ORIGINAL) or exif.get(306)
        if raw_dt:
            try:
                info.taken_at = datetime.strptime(str(raw_dt).strip("\x00 "), "%Y:%m:%d %H:%M:%S")
            except ValueError:
                pass
        gps = exif.get_ifd(_IFD_GPS)
        if gps and 2 in gps and 4 in gps:
            info.lat = _dms_to_deg(gps.get(2), gps.get(1, "N"))
            info.lon = _dms_to_deg(gps.get(4), gps.get(3, "E"))
            alt = _num(gps.get(6))
            if alt is not None:
                ref = gps.get(5, 0)
                info.gps_altitude_m = -alt if ref in (1, b"\x01") else alt
    xmp = read_xmp(path)
    if xmp:
        info.rel_altitude_m = _xmp_value(xmp, ("RelativeAltitude", "RelAltitude"))
    return info
