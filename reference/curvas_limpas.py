#!/usr/bin/env python3
"""
curvas_limpas.py — limpeza automática de curvas de nível geradas por drone.

Entrada:  MDT (GeoTIFF, só solo) e, opcionalmente, MDS (GeoTIFF com vegetação)
Saída:    curvas limpas em SHP e DXF, imagem de comparação e relatório

Métodos (na ordem): M1 reamostragem; M2/M2b calombos e poços; M3 suavização adaptativa;
M4 borda; M5 geração; M6 fechadas pequenas; M7 fragmentos; M8 simplificação e Chaikin;
M9 mestras e intermediárias.

Dependências: numpy, scipy, scikit-image, tifffile, Pillow, matplotlib (só para a imagem).
Não depende de GDAL nem de bibliotecas de shapefile.
"""
import argparse, json, math, os, struct, datetime
import numpy as np
import tifffile
from scipy import ndimage
from skimage import measure

PADRAO = {
    "intervalo_m": 1.0,          # equidistância das curvas
    "mestra_cada": 5,            # curva mestra a cada N intervalos
    "grade_m": 0.5,              # M1: resolução de trabalho
    "janela_mediana_m": 4.0,     # M2: tamanho da vizinhança
    "limite_residuo_m": 0.25,    # M2: desvio máximo aceito em relação à mediana
    "janela_mediana2_m": 15.0,   # M2b: vizinhança maior, para poços/calombos de ~10 m
    "limite_residuo2_m": 0.40,   # M2b: desvio máximo na escala maior
    "sigma_solo_m": 0.75,        # M3: suavização em solo exposto
    "sigma_vegetacao_m": 3.0,    # M3: suavização sob vegetação
    "altura_vegetacao_m": 1.0,   # M3: MDS - MDT acima disso = vegetação/construção
    "borda_m": 3.0,              # M4: faixa removida na borda do voo
    "area_min_fechada_m2": 100,  # M6: curva fechada menor que isso é removida
    "compr_min_aberta_m": 15,    # M7: fragmento aberto menor que isso é removido
    "tolerancia_simpl_m": 0.10,  # M8: Douglas-Peucker
    "chaikin_iter": 2,           # M8: suavização do traço
}

def ler_geotiff(caminho):
    t = tifffile.TiffFile(caminho)
    p = t.pages[0]
    try:
        z = p.asarray().astype(np.float64)
    except ValueError:  # compressão sem o pacote imagecodecs: lê pelo Pillow
        from PIL import Image
        z = np.array(Image.open(caminho)).astype(np.float64)
    sx, sy, _ = p.tags["ModelPixelScaleTag"].value
    tp = p.tags["ModelTiepointTag"].value
    x0, y0 = tp[3] - tp[0] * sx, tp[4] + tp[1] * sy
    nodata = float(p.tags["GDAL_NODATA"].value) if "GDAL_NODATA" in p.tags else None
    if nodata is not None:
        z[z == nodata] = np.nan
    z[z < -1e4] = np.nan
    return z, (x0, y0, sx, sy)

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

def suavizar_com_lacunas(z, sigma_px):
    valid = np.isfinite(z)
    num = ndimage.gaussian_filter(np.where(valid, z, 0.0), sigma_px)
    den = ndimage.gaussian_filter(valid.astype(float), sigma_px)
    with np.errstate(invalid="ignore", divide="ignore"):
        out = num / den
    out[~valid] = np.nan
    return out

def tratar_terreno(mdt, geo, mds=None, geo_mds=None, P=PADRAO, log=None):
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

def gerar_curvas(zt, g, P=PADRAO, log=None):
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

def ler_shp_linhas(caminho):
    with open(caminho, "rb") as f:
        dados = f.read()
    pos, linhas = 100, []
    while pos < len(dados):
        _, tam = struct.unpack(">ii", dados[pos:pos + 8]); pos += 8
        rec = dados[pos:pos + tam * 2]; pos += tam * 2
        tipo = struct.unpack("<i", rec[:4])[0]
        if tipo not in (3, 13, 23):
            continue
        npart, npts = struct.unpack("<ii", rec[36:44])
        partes = struct.unpack("<%di" % npart, rec[44:44 + 4 * npart])
        o = 44 + 4 * npart
        pts = np.frombuffer(rec[o:o + 16 * npts], "<f8").reshape(-1, 2)
        lim = list(partes) + [npts]
        for a, b in zip(lim[:-1], lim[1:]):
            linhas.append(pts[a:b])
    return linhas

def escrever_shp(base, curvas, prj_origem=None):
    recs = []
    for c in curvas:
        xy = c["xy"]
        conteudo = struct.pack("<i4d", 3, xy[:, 0].min(), xy[:, 1].min(), xy[:, 0].max(), xy[:, 1].max())
        conteudo += struct.pack("<iii", 1, len(xy), 0) + xy.astype("<f8").tobytes()
        recs.append(conteudo)
    allxy = np.vstack([c["xy"] for c in curvas])
    bbox = (allxy[:, 0].min(), allxy[:, 1].min(), allxy[:, 0].max(), allxy[:, 1].max())
    def cab(tam_bytes):
        return struct.pack(">7i", 9994, 0, 0, 0, 0, 0, tam_bytes // 2) + struct.pack("<2i4d4d", 1000, 3, *bbox, 0, 0, 0, 0)
    corpo, idx, off = b"", b"", 50
    for i, r in enumerate(recs, 1):
        corpo += struct.pack(">ii", i, len(r) // 2) + r
        idx += struct.pack(">ii", off, len(r) // 2)
        off += 4 + len(r) // 2
    with open(base + ".shp", "wb") as f:
        f.write(cab(100 + len(corpo)) + corpo)
    with open(base + ".shx", "wb") as f:
        f.write(cab(100 + len(idx)) + idx)
    campos = [("ELEV", "N", 10, 2), ("TIPO", "C", 13, 0), ("COMPR_M", "N", 12, 2)]
    hoje = datetime.date.today()
    tam_reg = 1 + sum(c[2] for c in campos)
    cab_dbf = struct.pack("<BBBBIHH20x", 3, hoje.year - 1900, hoje.month, hoje.day,
                          len(curvas), 32 + 32 * len(campos) + 1, tam_reg)
    for nome, t, tam, dec in campos:
        cab_dbf += struct.pack("<11sc4xBB14x", nome.encode(), t.encode(), tam, dec)
    cab_dbf += b"\r"
    regs = b""
    for c in curvas:
        regs += b" " + ("%10.2f" % c["elev"]).encode() + c["tipo"].ljust(13).encode()[:13] \
                + ("%12.2f" % comprimento(c["xy"])).encode()
    with open(base + ".dbf", "wb") as f:
        f.write(cab_dbf + regs + b"\x1a")
    if prj_origem and os.path.exists(prj_origem):
        with open(prj_origem, "rb") as a, open(base + ".prj", "wb") as b:
            b.write(a.read())

def escrever_dxf(caminho, curvas):
    L = ["0", "SECTION", "2", "TABLES", "0", "TABLE", "2", "LAYER", "70", "2"]
    for nome, cor in (("CURVAS_MESTRAS", 1), ("CURVAS_INTERMEDIARIAS", 8)):
        L += ["0", "LAYER", "2", nome, "70", "0", "62", str(cor), "6", "CONTINUOUS"]
    L += ["0", "ENDTAB", "0", "ENDSEC", "0", "SECTION", "2", "ENTITIES"]
    for c in curvas:
        camada = "CURVAS_MESTRAS" if c["tipo"] == "MESTRA" else "CURVAS_INTERMEDIARIAS"
        L += ["0", "POLYLINE", "8", camada, "66", "1", "70", "9" if c["fechada"] else "8"]
        for x, y in (c["xy"][:-1] if c["fechada"] else c["xy"]):
            L += ["0", "VERTEX", "8", camada, "10", "%.3f" % x, "20", "%.3f" % y,
                  "30", "%.3f" % c["elev"], "70", "32"]
        L += ["0", "SEQEND", "8", camada]
    L += ["0", "ENDSEC", "0", "EOF"]
    with open(caminho, "w") as f:
        f.write("\n".join(L) + "\n")

def imagem_comparacao(caminho, zt, g, brutas, curvas, peso, titulo_antes, titulo_depois):
    import matplotlib; matplotlib.use("Agg")
    import matplotlib.pyplot as plt
    x0, y0, sx, sy = g
    ext = [x0, x0 + zt.shape[1] * sx, y0 - zt.shape[0] * sy, y0]
    zf = np.where(np.isfinite(zt), zt, np.nanmean(zt))
    gy, gx = np.gradient(zf, sy, sx)
    hs = np.clip(0.6 - (gx - gy) * 0.8, 0, 1); hs[~np.isfinite(zt)] = np.nan
    fig, axs = plt.subplots(1, 2, figsize=(16, 8.4), dpi=110)
    for ax, linhas, tit, cor in ((axs[0], brutas, titulo_antes, "#c0392b"),
                                 (axs[1], curvas, titulo_depois, "#1f4e79")):
        ax.imshow(hs, extent=ext, cmap="gray", vmin=0, vmax=1)
        if peso is not None and ax is axs[1]:
            ax.imshow(np.where(peso > 0.3, 1, np.nan), extent=ext, cmap="Greens", alpha=0.25, vmin=0, vmax=1.5)
        for l in linhas:
            xy = l["xy"] if isinstance(l, dict) else l
            lw = 1.3 if isinstance(l, dict) and l["tipo"] == "MESTRA" else 0.6
            ax.plot(xy[:, 0], xy[:, 1], color=cor, lw=lw)
        ax.set_title(tit, fontsize=13); ax.set_aspect("equal")
        ax.set_xlim(ext[0], ext[1]); ax.set_ylim(ext[2], ext[3])
        ax.tick_params(labelsize=8)
    fig.tight_layout(); fig.savefig(caminho); plt.close(fig)

def main():
    ap = argparse.ArgumentParser(description="Limpeza automática de curvas de nível")
    ap.add_argument("mdt"); ap.add_argument("--mds"); ap.add_argument("--brutas")
    ap.add_argument("--saida", required=True); ap.add_argument("--prj")
    ap.add_argument("--param", help="JSON com parâmetros a sobrescrever")
    a = ap.parse_args()
    P = dict(PADRAO); P.update(json.loads(a.param) if a.param else {})
    mdt, geo = ler_geotiff(a.mdt)
    mds, geo_mds = (ler_geotiff(a.mds) if a.mds else (None, None))
    log = {"parametros": P}
    zt, g, peso, log = tratar_terreno(mdt, geo, mds, geo_mds, P, log)
    curvas, log = gerar_curvas(zt, g, P, log)
    escrever_shp(a.saida, curvas, a.prj)
    escrever_dxf(a.saida + ".dxf", curvas)
    brutas = ler_shp_linhas(a.brutas) if a.brutas else []
    log["curvas_brutas_entrada"] = len(brutas)
    log["mestras"] = sum(c["tipo"] == "MESTRA" for c in curvas)
    log["comprimento_total_km"] = round(sum(comprimento(c["xy"]) for c in curvas) / 1000, 2)
    imagem_comparacao(a.saida + "_comparacao.png", zt, g, brutas, curvas, peso,
                      "Antes: %d linhas (curvas brutas do Agisoft)" % len(brutas),
                      "Depois: %d curvas limpas (mestras a cada %g m)" % (len(curvas), P["intervalo_m"] * P["mestra_cada"]))
    with open(a.saida + "_relatorio.json", "w") as f:
        json.dump(log, f, indent=2, ensure_ascii=False)
    print(json.dumps(log, indent=2, ensure_ascii=False))

if __name__ == "__main__":
    main()
