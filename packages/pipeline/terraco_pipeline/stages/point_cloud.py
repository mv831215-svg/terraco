"""Etapa 3 — point_cloud: mapas de profundidade e nuvem densa."""
from __future__ import annotations

from .base import StageContext


def run(ctx: StageContext) -> None:
    ctx.need("qualidade", "filtragem", "calcular_confianca")
    r = ctx.api_.build_point_cloud(
        qualidade=ctx.params["qualidade"], filtragem=ctx.params["filtragem"],
        calcular_confianca=ctx.params["calcular_confianca"], progress=ctx.sub_progress(5, 95),
    )
    ctx.metrics.update(points=r["points"], quality=ctx.params["qualidade"], filtering=ctx.params["filtragem"])
