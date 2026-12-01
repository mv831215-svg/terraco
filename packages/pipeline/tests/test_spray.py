"""Busca de manchas num mapa em blocos sintético (solo marrom com plantas verdes de tamanho conhecido)."""
import io
import sqlite3

import pytest
from PIL import Image, ImageDraw

from terraco_pipeline import spray

Z = 21
SOLO, VERDE = (150, 110, 80, 255), (70, 140, 50, 255)


def mapa(path, desenho):
    """MBTiles de 3 x 3 blocos em volta de Boa Vista; ``desenho(draw)`` pinta na imagem inteira."""
    cx, cy = spray.lonlat_to_px(-60.71, 2.869, Z)
    c0, r0 = int(cx // 256), int(cy // 256)
    img = Image.new("RGBA", (768, 768), SOLO)
    desenho(ImageDraw.Draw(img))
    west, north = spray.px_to_lonlat(c0 * 256, r0 * 256, Z)
    east, south = spray.px_to_lonlat((c0 + 3) * 256, (r0 + 3) * 256, Z)
    db = sqlite3.connect(path)
    db.execute("CREATE TABLE metadata (name TEXT, value TEXT)")
    db.execute("CREATE TABLE tiles (zoom_level INTEGER, tile_column INTEGER, tile_row INTEGER, tile_data BLOB)")
    db.execute("INSERT INTO metadata VALUES ('bounds', ?)", (f"{west},{south},{east - 1e-9},{north}",))
    for i in range(3):
        for j in range(3):
            b = io.BytesIO()
            img.crop((i * 256, j * 256, (i + 1) * 256, (j + 1) * 256)).save(b, "PNG")
            db.execute("INSERT INTO tiles VALUES (?,?,?,?)", (Z, c0 + i, 2**Z - 1 - (r0 + j), b.getvalue()))
    db.commit()
    db.close()
    return path, lambda x, y: list(spray.px_to_lonlat(c0 * 256 + x, r0 * 256 + y, Z))


def plantas(d):
    d.rectangle([100, 100, 199, 199], fill=VERDE)  # 100 px de lado
    d.rectangle([500, 500, 539, 539], fill=VERDE)  # 40 px
    d.rectangle([600, 100, 603, 103], fill=VERDE)  # ponto menor que a mancha mínima
    d.rectangle([0, 700, 767, 767], fill=(0, 0, 0, 0))  # fora do mapa


def test_acha_as_manchas_com_a_area_certa(tmp_path):
    m, _ = mapa(tmp_path / "m.mbtiles", plantas)
    r = spray.detect(m, margin_m=0, min_area_m2=0.5)
    res = r["stats"]["resolution_m"]
    assert r["stats"]["spots"] == 2
    areas = [f["properties"]["area_m2"] for f in r["features"]]
    assert areas[0] == pytest.approx((100 * res) ** 2, rel=0.02)
    assert areas[1] == pytest.approx((40 * res) ** 2, rel=0.03)
    assert r["stats"]["mapped_m2"] == pytest.approx(768 * 700 * res * res, rel=0.01)
    ring = r["features"][0]["geometry"]["coordinates"][0]
    assert ring[0] == ring[-1]
    assert sum(a[0] * b[1] - b[0] * a[1] for a, b in zip(ring, ring[1:])) > 0  # anti-horário


def test_margem_aumenta_e_talhao_limita(tmp_path):
    m, ll = mapa(tmp_path / "m.mbtiles", plantas)
    sem = spray.detect(m, margin_m=0)["stats"]["spots_m2"]
    assert spray.detect(m, margin_m=1)["stats"]["spots_m2"] > sem * 1.15
    talhao = [ll(50, 50), ll(300, 50), ll(300, 300), ll(50, 300)]
    r = spray.detect(m, boundary=talhao, margin_m=0)
    assert r["stats"]["spots"] == 1
    assert r["stats"]["mapped_m2"] == pytest.approx((250 * r["stats"]["resolution_m"]) ** 2, rel=0.03)


def test_buraco_grande_vira_anel_interno(tmp_path):
    def anel(d):
        d.rectangle([100, 100, 399, 399], fill=VERDE)
        d.rectangle([180, 180, 319, 319], fill=SOLO)

    m, _ = mapa(tmp_path / "m.mbtiles", anel)
    rings = spray.detect(m, margin_m=0)["features"][0]["geometry"]["coordinates"]
    assert len(rings) == 2


def test_mensagens_para_o_operador(tmp_path):
    m, ll = mapa(tmp_path / "m.mbtiles", plantas)
    with pytest.raises(spray.SprayError, match="fora da área"):
        spray.detect(m, boundary=[[0, 0], [0.001, 0], [0, 0.001]])
    with pytest.raises(spray.SprayError, match="alta resolução"):
        spray.detect(tmp_path / "nao_existe.mbtiles")
    with pytest.raises(spray.SprayError, match="Sensibilidade"):
        spray.detect(m, sensitivity="x")
    with pytest.raises(spray.SprayError, match="3 pontos"):
        spray.detect(m, boundary=[ll(0, 0), ll(10, 10)])
