"""Geometria do voo: pegada das fotos, sobreposição estimada e cobertura de borda.

Premissas (documentadas porque são estimativas, não medições):
- A câmera voa na horizontal com o lado maior da imagem na lateral do voo; a pegada "ao longo" usa
  o lado menor do sensor.
- Direção e linhas de voo saem das posições GPS: direção dominante dos passos entre fotos
  consecutivas; linhas = grupos de fotos com a mesma coordenada lateral.
- Área de interesse (borda) = retângulo, alinhado ao voo, que envolve as posições das câmeras
  (equivale ao envelope das pegadas encolhido em 1 pegada).
"""
from __future__ import annotations

import math
from dataclasses import dataclass

import numpy as np

# Diagonal do sensor "35 mm" (36 x 24 mm).
_DIAG_35 = math.hypot(36.0, 24.0)


def sensor_size_mm(focal_mm: float, focal_35mm: float, width_px: int, height_px: int) -> tuple[float, float]:
    """Largura e altura do sensor (mm) a partir da focal real e da equivalente em 35 mm."""
    crop = focal_35mm / focal_mm
    diag = _DIAG_35 / crop
    k = diag / math.hypot(width_px, height_px)
    return width_px * k, height_px * k


def footprint_m(height_m: float, focal_mm: float, sensor_w_mm: float, sensor_h_mm: float) -> tuple[float, float]:
    """(lado maior, lado menor) da pegada no solo, em metros: altura × sensor / focal."""
    a, b = height_m * sensor_w_mm / focal_mm, height_m * sensor_h_mm / focal_mm
    return (max(a, b), min(a, b))


def gsd_cm(height_m: float, focal_mm: float, sensor_w_mm: float, width_px: int) -> float:
    """GSD previsto = altura × tamanho do pixel / focal (em cm/px)."""
    pixel_mm = sensor_w_mm / width_px
    return height_m * pixel_mm / focal_mm * 100.0


@dataclass
class FlightGeometry:
    heading_deg: float
    n_lines: int
    frontal_overlap_pct: float | None
    lateral_overlap_pct: float | None
    frontal_min_pct: float | None
    edge_weak_pct: float | None
    area_ha: float  # área estimada coberta: retângulo das posições + 1 pegada
    uv: np.ndarray  # posições no sistema alinhado ao voo (ao longo, lateral), em metros


def _heading(xy: np.ndarray, order: np.ndarray) -> float:
    pts = xy[order]
    if len(pts) < 2:
        return 0.0
    d = np.diff(pts, axis=0)
    ln = np.hypot(d[:, 0], d[:, 1])
    keep = ln > 0
    if not keep.any():
        return 0.0
    med = np.median(ln[keep])
    keep &= (ln > 0.3 * med) & (ln < 3.0 * med)  # ignora a volta entre linhas
    if not keep.any():
        keep = ln > 0
    ang = np.arctan2(d[keep, 1], d[keep, 0])
    w = ln[keep]
    return 0.5 * math.atan2(float((w * np.sin(2 * ang)).sum()), float((w * np.cos(2 * ang)).sum()))


def _cluster_lines(v: np.ndarray, gap: float) -> list[np.ndarray]:
    idx = np.argsort(v)
    groups, cur = [], [idx[0]]
    for a, b in zip(idx[:-1], idx[1:]):
        if v[b] - v[a] > gap:
            groups.append(np.array(cur))
            cur = []
        cur.append(b)
    groups.append(np.array(cur))
    return groups


def _coverage_low_pct(uv: np.ndarray, along: float, across: float, min_photos: int) -> float:
    u0, u1 = uv[:, 0].min(), uv[:, 0].max()
    v0, v1 = uv[:, 1].min(), uv[:, 1].max()
    span_u, span_v = max(u1 - u0, 1e-6), max(v1 - v0, 1e-6)
    cell = max(min(along, across) / 12.0, max(span_u, span_v) / 400.0, 0.05)
    # grade cobrindo todas as pegadas
    gu0, gv0 = u0 - along / 2 - cell, v0 - across / 2 - cell
    nu = int(math.ceil((span_u + along + 3 * cell) / cell))
    nv = int(math.ceil((span_v + across + 3 * cell) / cell))
    diff = np.zeros((nu + 1, nv + 1), dtype=np.int32)
    iu0 = np.floor((uv[:, 0] - along / 2 - gu0) / cell).astype(int)
    iu1 = np.floor((uv[:, 0] + along / 2 - gu0) / cell).astype(int) + 1
    iv0 = np.floor((uv[:, 1] - across / 2 - gv0) / cell).astype(int)
    iv1 = np.floor((uv[:, 1] + across / 2 - gv0) / cell).astype(int) + 1
    np.add.at(diff, (iu0, iv0), 1)
    np.add.at(diff, (iu1, iv0), -1)
    np.add.at(diff, (iu0, iv1), -1)
    np.add.at(diff, (iu1, iv1), 1)
    count = diff.cumsum(axis=0).cumsum(axis=1)[:nu, :nv]
    # área de interesse: células cujo centro cai no retângulo das posições
    cu = gu0 + (np.arange(nu) + 0.5) * cell
    cv = gv0 + (np.arange(nv) + 0.5) * cell
    mu = (cu >= u0) & (cu <= u1)
    mv = (cv >= v0) & (cv <= v1)
    aoi = count[np.ix_(mu, mv)]
    if aoi.size == 0:
        return 0.0
    return float((aoi < min_photos).mean() * 100.0)


def analyze_flight(
    xy: np.ndarray,
    order: np.ndarray,
    along_m: float,
    across_m: float,
    *,
    line_gap_factor: float = 0.15,
    edge_min_photos: int = 3,
) -> FlightGeometry:
    """xy: posições em metros (leste, norte). order: índices na ordem de captura."""
    theta = _heading(xy, order)
    c, s = math.cos(theta), math.sin(theta)
    uv = np.column_stack([xy[:, 0] * c + xy[:, 1] * s, -xy[:, 0] * s + xy[:, 1] * c])
    lines = _cluster_lines(uv[:, 1], line_gap_factor * across_m)
    steps = []
    for g in lines:
        u = np.sort(uv[g, 0])
        d = np.diff(u)
        steps.extend(d[d > 0.05])
    frontal = frontal_min = None
    if steps:
        frontal = float(np.clip(1 - np.median(steps) / along_m, 0, 1) * 100)
        frontal_min = float(np.clip(1 - np.percentile(steps, 90) / along_m, 0, 1) * 100)
    lateral = None
    if len(lines) >= 2:
        centers = np.sort([uv[g, 1].mean() for g in lines])
        lateral = float(np.clip(1 - np.median(np.diff(centers)) / across_m, 0, 1) * 100)
    edge = _coverage_low_pct(uv, along_m, across_m, edge_min_photos) if len(xy) >= 2 else None
    span_u, span_v = float(np.ptp(uv[:, 0])), float(np.ptp(uv[:, 1]))
    area_ha = (span_u + along_m) * (span_v + across_m) / 10_000.0
    return FlightGeometry(
        heading_deg=math.degrees(theta) % 180.0,
        n_lines=len(lines),
        frontal_overlap_pct=frontal,
        lateral_overlap_pct=lateral,
        frontal_min_pct=frontal_min,
        edge_weak_pct=edge,
        area_ha=area_ha,
        uv=uv,
    )
