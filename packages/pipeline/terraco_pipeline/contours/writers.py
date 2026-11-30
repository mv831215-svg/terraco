"""Escrita e leitura de SHP/DXF e imagem de comparação. Sem GDAL nem biblioteca de shapefile.
Código extraído de reference/curvas_limpas.py sem mudanças."""
import datetime
import os
import struct

import numpy as np

from .vectors import comprimento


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
