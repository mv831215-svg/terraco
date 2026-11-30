"""Geração e limpeza de curvas: M5 (marching squares), M6 (fechadas pequenas), M7 (fragmentos),
M8 (Douglas-Peucker + Chaikin) e M9 (mestras/intermediárias).
Código extraído de reference/curvas_limpas.py. Única mudança: P (parâmetros do perfil) é obrigatório."""
import math

import numpy as np
from skimage import measure


def comprimento(xy):
    d = np.diff(xy, axis=0)
    return float(np.hypot(d[:, 0], d[:, 1]).sum())


def area_poligono(xy):
    x, y = xy[:, 0], xy[:, 1]
    return 0.5 * abs(np.dot(x, np.roll(y, -1)) - np.dot(y, np.roll(x, -1)))


def fechada(xy, tol=1e-6):
    return len(xy) > 3 and np.hypot(*(xy[0] - xy[-1])) < tol


def douglas_peucker(xy, tol):
    if len(xy) < 3:
        return xy
    keep = np.zeros(len(xy), bool); keep[0] = keep[-1] = True
    pilha = [(0, len(xy) - 1)]
    while pilha:
        i, j = pilha.pop()
        if j <= i + 1:
            continue
        a, b = xy[i], xy[j]
        ab = b - a; L = np.hypot(*ab)
        seg = xy[i + 1:j]
        if L == 0:
            d = np.hypot(*(seg - a).T)
        else:
            d = np.abs(ab[0] * (seg[:, 1] - a[1]) - ab[1] * (seg[:, 0] - a[0])) / L
        k = int(np.argmax(d))
        if d[k] > tol:
            m = i + 1 + k; keep[m] = True
            pilha += [(i, m), (m, j)]
    return xy[keep]


def chaikin(xy, it, closed):
    for _ in range(it):
        if len(xy) < 3:
            break
        pts = xy[:-1] if closed else xy
        p0 = pts; p1 = np.roll(pts, -1, axis=0)
        if not closed:
            p0, p1 = pts[:-1], pts[1:]
        q = 0.75 * p0 + 0.25 * p1
        r = 0.25 * p0 + 0.75 * p1
        novo = np.empty((2 * len(q), 2)); novo[0::2] = q; novo[1::2] = r
        if closed:
            novo = np.vstack([novo, novo[:1]])
        else:
            novo = np.vstack([xy[:1], novo, xy[-1:]])
        xy = novo
    return xy


def gerar_curvas(zt, g, P, log=None):
    log = log if log is not None else {}
    x0, y0, sx, sy = g
    zmin, zmax = np.nanmin(zt), np.nanmax(zt)
    I = P["intervalo_m"]
    niveis = np.arange(math.ceil(zmin / I) * I, zmax + 1e-9, I)
    campo = np.where(np.isfinite(zt), zt, np.nan)
    brutas, finais = 0, []
    cont = {"M6_fechadas_pequenas": 0, "M7_fragmentos_curtos": 0}
    for nv in niveis:
        for c in measure.find_contours(campo, nv):
            brutas += 1
            xy = np.column_stack([x0 + (c[:, 1] + 0.5) * sx, y0 - (c[:, 0] + 0.5) * sy])
            fe = fechada(xy, tol=sx * 0.01)
            if fe and area_poligono(xy) < P["area_min_fechada_m2"]:            # M6
                cont["M6_fechadas_pequenas"] += 1; continue
            if not fe and comprimento(xy) < P["compr_min_aberta_m"]:           # M7
                cont["M7_fragmentos_curtos"] += 1; continue
            xy = douglas_peucker(xy, P["tolerancia_simpl_m"])                  # M8
            xy = chaikin(xy, P["chaikin_iter"], fe)
            idx = int(round(nv / I))
            tipo = "MESTRA" if idx % P["mestra_cada"] == 0 else "INTERMEDIARIA"   # M9
            finais.append({"elev": float(nv), "tipo": tipo, "xy": xy, "fechada": fe})
    log.update(cont)
    log["curvas_geradas_antes_dos_filtros"] = brutas
    log["curvas_finais"] = len(finais)
    return finais, log
