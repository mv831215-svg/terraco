import math

import pytest

from terraco_pipeline import crs

# Tabela da especificação: zona -> (norte, sul)
TABELA = {
    17: (31971, 31977), 18: (31972, 31978), 19: (31973, 31979), 20: (31974, 31980),
    21: (31975, 31981), 22: (31976, 31982), 23: (None, 31983), 24: (None, 31984), 25: (None, 31985),
}


def test_ufrr_e_epsg_31974():
    assert crs.epsg_sirgas2000_utm(2.869, -60.71) == 31974
    assert crs.utm_zone(-60.71) == 20


def test_tabela_de_zonas_17_a_25():
    for zona, (norte, sul) in TABELA.items():
        lon = (zona - 1) * 6 - 180 + 3  # meridiano central
        if norte:
            assert crs.epsg_sirgas2000_utm(5.0, lon) == norte
        assert crs.epsg_sirgas2000_utm(-5.0, lon) == sul


def test_o_erro_do_piloto_31976_nao_acontece():
    # No piloto saiu 31976 (22N) em vez de 31974 (20N): zona vem da longitude, não é fixa.
    assert crs.epsg_sirgas2000_utm(2.869, -60.71) != 31976


@pytest.mark.parametrize("lat,lon", [(5.0, -30.0), (5.0, 10.0), (-30.0, -85.0), (-3.0, -24.0)])
def test_zona_fora_do_sirgas_levanta_erro(lat, lon):
    with pytest.raises(crs.UnsupportedZoneError):
        crs.epsg_sirgas2000_utm(lat, lon)


def test_media_das_posicoes():
    pts = [(2.86, -60.72), (2.88, -60.70), (2.869, -60.71)]
    lat, lon = crs.mean_position(pts)
    assert math.isclose(lat, 2.869, abs_tol=1e-3) and math.isclose(lon, -60.71, abs_tol=1e-3)
    assert crs.epsg_from_positions(pts) == 31974
    with pytest.raises(ValueError):
        crs.epsg_from_positions([])


def test_zone_from_epsg_ida_e_volta():
    assert crs.zone_from_epsg(31974) == (20, True)
    assert crs.zone_from_epsg(31982) == (22, False)
    with pytest.raises(crs.UnsupportedZoneError):
        crs.zone_from_epsg(4326)


def test_utm_meridiano_central_e_equador():
    e, n, zone, north = crs.wgs84_to_utm(0.0, -63.0)
    assert zone == 20 and north
    assert math.isclose(e, 500000.0, abs_tol=1e-6) and math.isclose(n, 0.0, abs_tol=1e-6)


def test_utm_ida_e_volta_ufrr():
    e, n, zone, north = crs.wgs84_to_utm(2.869, -60.71)
    lat, lon = crs.utm_to_wgs84(e, n, zone, north)
    assert math.isclose(lat, 2.869, abs_tol=1e-8) and math.isclose(lon, -60.71, abs_tol=1e-8)
    assert 740_000 < e < 770_000 and 300_000 < n < 330_000


def test_utm_hemisferio_sul_ida_e_volta():
    e, n, zone, north = crs.wgs84_to_utm(-23.55, -46.63)  # São Paulo
    assert zone == 23 and not north
    lat, lon = crs.utm_to_wgs84(e, n, zone, north)
    assert math.isclose(lat, -23.55, abs_tol=1e-8) and math.isclose(lon, -46.63, abs_tol=1e-8)
    assert math.isclose(e, 333_000, rel_tol=0.01) and math.isclose(n, 7_394_000, rel_tol=0.01)  # valores conhecidos de SP
