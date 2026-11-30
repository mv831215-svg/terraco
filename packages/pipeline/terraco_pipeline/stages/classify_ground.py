"""Etapa 4 — classify_ground: classifica os pontos de solo."""
from __future__ import annotations

from .base import StageContext


def run(ctx: StageContext) -> None:
    ctx.need("max_angle_graus", "max_distance_m", "max_slope_graus", "cell_size_m")
    p = ctx.params
    ctx.api_.classify_ground(
        max_angle_graus=p["max_angle_graus"], max_distance_m=p["max_distance_m"],
        max_slope_graus=p["max_slope_graus"], cell_size_m=p["cell_size_m"], progress=ctx.sub_progress(5, 95),
    )
    ctx.metrics.update({k: p[k] for k in ("max_angle_graus", "max_distance_m", "max_slope_graus", "cell_size_m")})
