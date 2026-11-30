"""Etapa 2 — optimize: otimiza as câmeras."""
from __future__ import annotations

from .base import StageContext


def run(ctx: StageContext) -> None:
    ctx.need("ajustar")
    ctx.progress(10, "Otimizando câmeras")
    ctx.api_.optimize_cameras(list(ctx.params["ajustar"]))
    ctx.metrics["adjusted"] = list(ctx.params["ajustar"])
