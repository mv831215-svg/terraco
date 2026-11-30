"""Tratamento do terreno: M2/M2b (calombos e poços), M3 (suavização adaptativa), M4 (borda).
Código extraído de reference/curvas_limpas.py. Única mudança: P (parâmetros do perfil) é obrigatório."""
import numpy as np
from scipy import ndimage

from .raster_io import amostrar_em, reamostrar_media


def suavizar_com_lacunas(z, sigma_px):
    valid = np.isfinite(z)
    num = ndimage.gaussian_filter(np.where(valid, z, 0.0), sigma_px)
    den = ndimage.gaussian_filter(valid.astype(float), sigma_px)
    with np.errstate(invalid="ignore", divide="ignore"):
        out = num / den
    out[~valid] = np.nan
    return out


def tratar_terreno(mdt, geo, P, mds=None, geo_mds=None, log=None):
    log = log if log is not None else {}
    z, g = reamostrar_media(mdt, geo, P["grade_m"])                        # M1
    px = g[2]
    valid = np.isfinite(z)

    # M2: calombos e poços residuais
    fill = np.where(valid, z, np.nanmedian(z))
    w = max(3, int(round(P["janela_mediana_m"] / px)) | 1)
    med = ndimage.median_filter(fill, size=w)
    resid = z - med
    outl = valid & (np.abs(resid) > P["limite_residuo_m"])
    z2 = np.where(outl, med, z)
    # M2b: segunda passada em escala maior (poços e calombos de ~10 m)
    fill2 = np.where(valid, z2, np.nanmedian(z2))
    w2 = max(3, int(round(P["janela_mediana2_m"] / px)) | 1)
    med2 = ndimage.median_filter(fill2, size=w2)
    resid2 = z2 - med2
    outl2 = valid & (np.abs(resid2) > P["limite_residuo2_m"])
    outl2 = ndimage.binary_dilation(outl2, iterations=2) & valid   # pega a encosta do poço
    z2 = np.where(outl2, med2, z2)
    log["M2_celulas_corrigidas_pct"] = round(100 * (outl | outl2).sum() / valid.sum(), 2)

    # M3: suavização adaptativa
    s_solo = suavizar_com_lacunas(z2, P["sigma_solo_m"] / px)
    s_veg = suavizar_com_lacunas(z2, P["sigma_vegetacao_m"] / px)
    peso = np.zeros_like(z2)
    if mds is not None:
        mds_g = amostrar_em(mds, geo_mds, g, z2.shape)
        chm = mds_g - z2
        veg = np.isfinite(chm) & (chm > P["altura_vegetacao_m"])
        peso = ndimage.gaussian_filter(veg.astype(float), 2.0)
        log["M3_area_vegetacao_pct"] = round(100 * veg.sum() / valid.sum(), 1)
    zt = (1 - peso) * s_solo + peso * s_veg

    # M4: faixa de borda
    nb = int(round(P["borda_m"] / px))
    interior = ndimage.binary_erosion(valid, iterations=nb) if nb > 0 else valid
    zt[~interior] = np.nan
    return zt, g, peso, log
