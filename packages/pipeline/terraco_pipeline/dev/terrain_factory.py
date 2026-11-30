"""Terreno sintético (cone + ruído + calombos) gravado como GeoTIFF georreferenciado."""
from __future__ import annotations

import numpy as np
import tifffile


def write_geotiff(path, z, x0=754000.0, y0=318000.0, px=0.5, nodata=-32767.0):
    """Grava float32 com ModelPixelScaleTag, ModelTiepointTag e GDAL_NODATA (lido por ler_geotiff)."""
    arr = np.where(np.isfinite(z), z, nodata).astype(np.float32)
    extratags = [
        (33550, "d", 3, (px, px, 0.0), True),
        (33922, "d", 6, (0.0, 0.0, 0.0, x0, y0, 0.0), True),
        (42113, "s", 0, str(nodata) + "\x00", True),
    ]
    tifffile.imwrite(str(path), arr, extratags=extratags)


def write_rgb_geotiff(path, rgb, x0, y0, px):
    extratags = [(33550, "d", 3, (px, px, 0.0), True), (33922, "d", 6, (0.0, 0.0, 0.0, x0, y0, 0.0), True)]
    tifffile.imwrite(str(path), rgb, photometric="rgb", extratags=extratags)


def make_cone(n=360, px=0.5, top=70.0, slope=0.2, noise=0.0, calombos=(), seed=7):
    """Cone suave: com curvas de 1 m viram círculos concêntricos (raio cresce 5 m por curva)."""
    yy, xx = np.mgrid[0:n, 0:n].astype(float)
    r = np.hypot(yy - n / 2, xx - n / 2) * px
    z = top - slope * r
    rng = np.random.default_rng(seed)
    if noise:
        z = z + rng.normal(0, noise, z.shape)
    for (py, pxx, raio_m, altura) in calombos:  # árvores, carros, poços
        d = np.hypot(yy - py, xx - pxx) * px
        z = z + altura * np.exp(-((d / raio_m) ** 2))
    return z
