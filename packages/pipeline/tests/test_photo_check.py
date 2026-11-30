from __future__ import annotations

import math

import pytest

from terraco_pipeline.photo_check import PhotoCheckLimits, run_photo_check
from terraco_pipeline.photo_check.exif import read_photo_info
from terraco_pipeline.photo_check.geometry import footprint_m, gsd_cm, sensor_size_mm

from terraco_pipeline.dev.photo_factory import AIR2S, grid_flight, write_photo


def codes(res):
    return [a.code for a in res.alerts]


def test_voo_bom_nao_gera_alertas_e_estima_sobreposicao(tmp_path):
    _, truth = grid_flight(tmp_path, heading_deg=30.0, jitter=0.4)
    res = run_photo_check(tmp_path)
    assert res.n_photos == 45 and res.n_with_gps == 45
    assert res.alerts == [], [a.message for a in res.alerts]
    assert all(c.status in ("ok", "info") for c in res.checks)
    assert res.metrics["overlap_frontal_pct"] == pytest.approx(80, abs=3)
    assert res.metrics["overlap_lateral_pct"] == pytest.approx(70, abs=3)
    assert res.metrics["flight_lines"] == 5
    assert res.metrics["heading_deg"] == pytest.approx(30.0, abs=3) or res.metrics["heading_deg"] == pytest.approx(30.0 + 180, abs=3)
    assert res.suggested_epsg == 31974
    assert res.flight_height_m == pytest.approx(63.0)
    assert res.metrics["edge_weak_pct"] <= 10
    assert res.metrics["area_ha_est"] == pytest.approx(4.05, rel=0.05)  # (109,9 + 68,7) m x (123,7 + 103,1) m
    assert 1.7 < res.gsd_cm < 2.1, res.gsd_cm  # ~1,8 cm/px a 63 m, como no piloto


def test_itens_de_checagem_em_ordem_e_com_pilulas(tmp_path):
    grid_flight(tmp_path)
    res = run_photo_check(tmp_path)
    assert [c.key for c in res.checks] == ["gps", "altitude", "overlap", "edge", "blur", "camera", "gsd"]
    assert res.check("gsd").status == "info" and "cm/px" in res.check("gsd").value
    assert res.check("gps").value == "45 de 45 fotos"


def test_fotos_sem_gps_geram_alerta_com_texto_exato(tmp_path):
    grid_flight(tmp_path, no_gps_idx={3, 10, 20})
    res = run_photo_check(tmp_path)
    a = next(a for a in res.alerts if a.code == "PHOTOS_NO_GPS")
    assert a.severity == "danger"
    assert a.message == "3 fotos sem GPS. Elas ficam fora do alinhamento."
    assert res.n_with_gps == 42 and res.has_danger
    assert res.check("gps").status == "review"


def test_fotos_borradas_alerta_e_miniaturas(tmp_path):
    grid_flight(tmp_path / "f", blur_idx={5, 17})
    res = run_photo_check(tmp_path / "f", thumbs_dir=tmp_path / "thumbs")
    a = next(a for a in res.alerts if a.code == "PHOTOS_BLURRY")
    assert a.message == "2 fotos borradas. Recomendado ignorar." and a.severity == "warning"
    assert sorted(p.name for p in res.photos if p.blurry) == ["DJI_0005.JPG", "DJI_0017.JPG"]
    assert len(list((tmp_path / "thumbs").glob("*_thumb.jpg"))) == 2
    assert all(p.thumbnail for p in res.photos if p.blurry)


def test_sobreposicao_baixa_e_borda_fraca(tmp_path):
    grid_flight(tmp_path, frontal=0.50, lateral=0.40)
    res = run_photo_check(tmp_path)
    ov = next(a for a in res.alerts if a.code == "PHOTOS_LOW_OVERLAP")
    assert ov.message.startswith("Sobreposição estimada de 5") and "% frontal e 4" in ov.message and ov.message.endswith("% lateral. Pode haver falhas.")
    assert ov.data["f"] == pytest.approx(50, abs=3) and ov.data["l"] == pytest.approx(40, abs=3)
    edge = next(a for a in res.alerts if a.code == "FLIGHT_EDGE_WEAK")
    assert edge.message.startswith("Bordas com pouca cobertura em ") and edge.message.endswith("% da área. Espere manchas nas extremidades.")
    assert res.check("overlap").status == "review" and res.check("edge").status == "review"


def test_so_a_frontal_baixa_ja_alerta(tmp_path):
    grid_flight(tmp_path, frontal=0.60, lateral=0.70)
    res = run_photo_check(tmp_path)
    assert "PHOTOS_LOW_OVERLAP" in codes(res)


def test_variacao_de_altura_acima_de_15_por_cento_pede_conferencia(tmp_path):
    grid_flight(tmp_path / "a", rel_alt=lambda i: 63.0 + (12 if i % 2 else -12))  # (24/63 = 38%)
    res = run_photo_check(tmp_path / "a")
    assert res.check("altitude").status == "review"
    assert res.metrics["altitude_variation_pct"] > 15
    grid_flight(tmp_path / "b", rel_alt=lambda i: 63.0 + (2 if i % 2 else -2))
    assert run_photo_check(tmp_path / "b").check("altitude").status == "ok"


def test_sem_xmp_nao_estima_geometria_mas_aceita_altura_manual(tmp_path):
    for i in range(4):
        write_photo(tmp_path / f"a{i}.jpg", 2.869 + i * 1e-4, -60.71, rel_alt=None, seed=i)
    res = run_photo_check(tmp_path)
    assert res.check("altitude").status == "info" and res.check("overlap").value == "não estimada"
    assert res.flight_height_m is None and res.gsd_cm is None
    res2 = run_photo_check(tmp_path, default_height_m=60)
    assert res2.flight_height_m == 60 and res2.gsd_cm and res2.check("altitude").status == "info"


def test_camera_desconhecida(tmp_path):
    cam = dict(make="ACME", model="X1", focal=None, focal35=None, px=None)
    for i in range(4):
        write_photo(tmp_path / f"a{i}.jpg", 2.869 + i * 1e-4, -60.71, camera=cam, seed=i)
    res = run_photo_check(tmp_path)
    assert res.check("camera").status == "review" and "desconhecida" in res.check("camera").detail
    assert res.check("gsd").value == "não estimado"


def test_leitura_de_exif_hemisferios_e_altitudes(tmp_path):
    p = write_photo(tmp_path / "s.jpg", -23.55, -46.63, rel_alt=63.5, gps_alt=760.0)
    info = read_photo_info(p)
    assert info.lat == pytest.approx(-23.55, abs=1e-4) and info.lon == pytest.approx(-46.63, abs=1e-4)
    assert info.rel_altitude_m == pytest.approx(63.5) and info.gps_altitude_m == pytest.approx(760.0)
    assert info.camera_model == "FC3582" and info.focal_mm == pytest.approx(8.38) and info.focal_35mm == 22
    assert (info.width_px, info.height_px) == (5472, 3648)


def test_limites_podem_ser_ajustados(tmp_path):
    grid_flight(tmp_path, frontal=0.75, lateral=0.65)
    assert "PHOTOS_LOW_OVERLAP" not in codes(run_photo_check(tmp_path))
    rigido = PhotoCheckLimits(overlap_frontal_min_pct=85, overlap_lateral_min_pct=75)
    assert "PHOTOS_LOW_OVERLAP" in codes(run_photo_check(tmp_path, limits=rigido))
    assert "PHOTOS_LOW_OVERLAP" in codes(run_photo_check(tmp_path, limits={"overlap_frontal_min_pct": 85}))


def test_pasta_vazia(tmp_path):
    with pytest.raises(FileNotFoundError):
        run_photo_check(tmp_path)


def test_menos_de_30_segundos_para_100_fotos(tmp_path):
    grid_flight(tmp_path, lines=10, per_line=10, blur_idx={7})
    res = run_photo_check(tmp_path)
    assert res.n_photos == 100
    assert res.metrics["elapsed_s"] < 30


def test_conversoes_de_camera_batem_com_o_piloto():
    sw, sh = sensor_size_mm(8.38, 22, 5472, 3648)
    assert sw == pytest.approx(13.2, rel=0.06) and sh == pytest.approx(8.8, rel=0.06)  # sensor 1" do Air 2S
    larg, alt = footprint_m(63.0, 8.38, sw, sh)
    assert larg > alt
    assert gsd_cm(63.0, 8.38, sw, 5472) == pytest.approx(1.82, rel=0.06)  # GSD do piloto UFRR
