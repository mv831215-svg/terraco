"""Sistema de coordenadas automático (SIRGAS 2000 / UTM), conforme a especificação.

1. Latitude e longitude médias das fotos (EXIF GPS, WGS 84).
2. Zona UTM = floor((lon + 180) / 6) + 1; hemisfério pelo sinal da latitude.
3. EPSG SIRGAS 2000 / UTM: norte 31954 + zona; sul 31960 + zona.

O SIRGAS 2000 só define as zonas 17N–22N e 17S–25S: fora disso levantamos
``UnsupportedZoneError`` em vez de devolver um código errado (31977 colidiria
com 17S, por exemplo).

Também traz a conversão WGS 84 <-> UTM (séries de Krüger, elipsoide GRS 80), usada para
gerar o GeoJSON em graus para o painel sem depender de GDAL/pyproj.
"""
from __future__ import annotations

import math
from typing import Iterable, Sequence

NORTH_BASE = 31954
SOUTH_BASE = 31960
NORTH_ZONES = range(17, 23)  # 17N–22N
SOUTH_ZONES = range(17, 26)  # 17S–25S


class UnsupportedZoneError(ValueError):
    """Zona UTM fora das zonas SIRGAS 2000 definidas."""


def utm_zone(lon: float) -> int:
    if not -180.0 <= lon <= 180.0:
        raise ValueError(f"Longitude fora de -180..180: {lon}")
    return min(int(math.floor((lon + 180.0) / 6.0)) + 1, 60)


def epsg_sirgas2000_utm(lat: float, lon: float) -> int:
    if not -90.0 <= lat <= 90.0:
        raise ValueError(f"Latitude fora de -90..90: {lat}")
    zone = utm_zone(lon)
    north = lat >= 0
    valid = NORTH_ZONES if north else SOUTH_ZONES
    if zone not in valid:
        hemi = "N" if north else "S"
        raise UnsupportedZoneError(
            f"Zona UTM {zone}{hemi} não tem código SIRGAS 2000 (definidas: 17N–22N e 17S–25S)."
        )
    return (NORTH_BASE if north else SOUTH_BASE) + zone


def mean_position(points: Iterable[Sequence[float]]) -> tuple[float, float]:
    """Média (lat, lon) de pontos (lat, lon). Falha com lista vazia."""
    pts = list(points)
    if not pts:
        raise ValueError("Nenhuma foto com GPS para calcular o sistema de coordenadas.")
    return (sum(p[0] for p in pts) / len(pts), sum(p[1] for p in pts) / len(pts))


def epsg_from_positions(points: Iterable[Sequence[float]]) -> int:
    lat, lon = mean_position(points)
    return epsg_sirgas2000_utm(lat, lon)


def zone_from_epsg(epsg: int) -> tuple[int, bool]:
    """Devolve (zona, hemisfério_norte) a partir do EPSG SIRGAS 2000 / UTM."""
    for zone in NORTH_ZONES:
        if epsg == NORTH_BASE + zone:
            return zone, True
    for zone in SOUTH_ZONES:
        if epsg == SOUTH_BASE + zone:
            return zone, False
    raise UnsupportedZoneError(f"EPSG {epsg} não é SIRGAS 2000 / UTM.")


# --- UTM <-> WGS 84 (Krüger) -------------------------------------------------
_A = 6378137.0
_F = 1 / 298.257222101  # GRS 80 (SIRGAS 2000)
_K0 = 0.9996
_E0 = 500000.0
_N0_SUL = 10000000.0


def _consts():
    n = _F / (2 - _F)
    A = _A / (1 + n) * (1 + n**2 / 4 + n**4 / 64)
    alpha = (
        n / 2 - 2 * n**2 / 3 + 5 * n**3 / 16,
        13 * n**2 / 48 - 3 * n**3 / 5,
        61 * n**3 / 240,
    )
    beta = (
        n / 2 - 2 * n**2 / 3 + 37 * n**3 / 96,
        n**2 / 48 + n**3 / 15,
        17 * n**3 / 480,
    )
    return n, A, alpha, beta


def wgs84_to_utm(lat: float, lon: float, zone: int | None = None) -> tuple[float, float, int, bool]:
    """(lat, lon) -> (leste, norte, zona, hemisfério_norte)."""
    n, A, alpha, _ = _consts()
    zone = zone or utm_zone(lon)
    lon0 = math.radians((zone - 1) * 6 - 180 + 3)
    phi, lam = math.radians(lat), math.radians(lon)
    e = math.sqrt(_F * (2 - _F))
    t = math.sinh(math.atanh(math.sin(phi)) - e * math.atanh(e * math.sin(phi)))
    xi_p = math.atan2(t, math.cos(lam - lon0))
    eta_p = math.atanh(math.sin(lam - lon0) / math.sqrt(1 + t * t))
    xi = xi_p + sum(a * math.sin(2 * (j + 1) * xi_p) * math.cosh(2 * (j + 1) * eta_p) for j, a in enumerate(alpha))
    eta = eta_p + sum(a * math.cos(2 * (j + 1) * xi_p) * math.sinh(2 * (j + 1) * eta_p) for j, a in enumerate(alpha))
    north = lat >= 0
    easting = _E0 + _K0 * A * eta
    northing = _K0 * A * xi + (0.0 if north else _N0_SUL)
    return easting, northing, zone, north


def utm_to_wgs84(easting: float, northing: float, zone: int, north: bool) -> tuple[float, float]:
    """(leste, norte, zona, hemisfério_norte) -> (lat, lon)."""
    n, A, _, beta = _consts()
    y = northing - (0.0 if north else _N0_SUL)
    xi = y / (_K0 * A)
    eta = (easting - _E0) / (_K0 * A)
    xi_p = xi - sum(b * math.sin(2 * (j + 1) * xi) * math.cosh(2 * (j + 1) * eta) for j, b in enumerate(beta))
    eta_p = eta - sum(b * math.cos(2 * (j + 1) * xi) * math.sinh(2 * (j + 1) * eta) for j, b in enumerate(beta))
    chi = math.asin(math.sin(xi_p) / math.cosh(eta_p))
    e = math.sqrt(_F * (2 - _F))
    phi = chi
    for _ in range(8):  # inverte a latitude conforme
        phi = math.asin(math.tanh(math.atanh(math.sin(chi)) + e * math.atanh(e * math.sin(phi))))
    lon0 = math.radians((zone - 1) * 6 - 180 + 3)
    lam = lon0 + math.atan2(math.sinh(eta_p), math.cos(xi_p))
    return math.degrees(phi), math.degrees(lam)


def epsg_to_wgs84_fn(epsg: int):
    """Função (x, y) -> (lon, lat) para o EPSG SIRGAS 2000 / UTM informado."""
    zone, north = zone_from_epsg(epsg)

    def convert(x: float, y: float) -> tuple[float, float]:
        lat, lon = utm_to_wgs84(x, y, zone, north)
        return lon, lat

    return convert


def esri_prj_wkt(epsg: int) -> str:
    """WKT (estilo ESRI) do SIRGAS 2000 / UTM, para gravar o .prj do shapefile sem depender de GDAL."""
    zone, north = zone_from_epsg(epsg)
    central = (zone - 1) * 6 - 180 + 3
    name = f"SIRGAS_2000_UTM_Zone_{zone}{'N' if north else 'S'}"
    return (
        f'PROJCS["{name}",GEOGCS["GCS_SIRGAS_2000",DATUM["D_SIRGAS_2000",SPHEROID["GRS_1980",6378137.0,298.257222101]],'
        'PRIMEM["Greenwich",0.0],UNIT["Degree",0.0174532925199433]],PROJECTION["Transverse_Mercator"],'
        f'PARAMETER["False_Easting",500000.0],PARAMETER["False_Northing",{0.0 if north else 10000000.0}],'
        f'PARAMETER["Central_Meridian",{float(central)}],PARAMETER["Scale_Factor",0.9996],'
        'PARAMETER["Latitude_Of_Origin",0.0],UNIT["Meter",1.0]]'
    )
