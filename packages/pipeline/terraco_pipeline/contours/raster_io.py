"""Leitura e reamostragem de rasters (M1). Código extraído de reference/curvas_limpas.py sem mudar o algoritmo."""
import numpy as np
import tifffile


def ler_geotiff(caminho):
    t = tifffile.TiffFile(caminho)
    p = t.pages[0]
    try:
        z = p.asarray().astype(np.float64)
    except ValueError:  # compressão sem o pacote imagecodecs: lê pelo Pillow
        z = _ler_pelo_pillow(caminho).astype(np.float64)
    sx, sy, _ = p.tags["ModelPixelScaleTag"].value
    tp = p.tags["ModelTiepointTag"].value
    x0, y0 = tp[3] - tp[0] * sx, tp[4] + tp[1] * sy
    nodata = float(p.tags["GDAL_NODATA"].value) if "GDAL_NODATA" in p.tags else None
    if nodata is not None:
        z[z == nodata] = np.nan
    z[z < -1e4] = np.nan
    return z, (x0, y0, sx, sy)


def _ler_pelo_pillow(caminho):
    from PIL import Image

    limite = Image.MAX_IMAGE_PIXELS
    Image.MAX_IMAGE_PIXELS = None  # o MDS de poucos hectares já passa do limite do Pillow; o arquivo é do próprio pipeline
    try:
        with Image.open(caminho) as im:
            return np.array(im)
    finally:
        Image.MAX_IMAGE_PIXELS = limite


def reamostrar_media(z, geo, passo_m):
    """M1: média em blocos, ignorando células sem dado."""
    x0, y0, sx, sy = geo
    k = max(1, int(round(passo_m / sx)))
    h, w = (z.shape[0] // k) * k, (z.shape[1] // k) * k
    zz = z[:h, :w].reshape(h // k, k, w // k, k)
    valid = np.isfinite(zz)
    soma = np.where(valid, zz, 0).sum(axis=(1, 3))
    n = valid.sum(axis=(1, 3))
    with np.errstate(invalid="ignore", divide="ignore"):
        out = soma / n
    out[n < (k * k) / 2] = np.nan
    return out, (x0, y0, sx * k, sy * k)


def amostrar_em(z_src, geo_src, geo_dst, shape_dst):
    """Lê z_src nas coordenadas dos centros da grade destino (vizinho mais próximo)."""
    x0, y0, sx, sy = geo_dst
    X0, Y0, SX, SY = geo_src
    cols = (x0 + (np.arange(shape_dst[1]) + 0.5) * sx - X0) / SX
    rows = (Y0 - (y0 - (np.arange(shape_dst[0]) + 0.5) * sy)) / SY
    ci = np.clip(cols.astype(int), 0, z_src.shape[1] - 1)
    ri = np.clip(rows.astype(int), 0, z_src.shape[0] - 1)
    return z_src[np.ix_(ri, ci)]
