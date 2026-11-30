"""Etapa 7 — dsm: MDE com todas as classes (MDS)."""
from __future__ import annotations

from .base import StageContext


def run(ctx: StageContext) -> None:
    ctx.need("interpolacao", "resolucao_m")
    api = ctx.api_
    ctx.progress(3, "Salvando o projeto")
    api.save()
    key = api.build_dem(
        classes=None, interpolacao=ctx.params["interpolacao"], resolucao_m=ctx.params["resolucao_m"],
        progress=ctx.sub_progress(5, 95),
    )
    ctx.state.mds_key = key
    ctx.metrics.update(mds_key=key, mdt_key=ctx.state.mdt_key, resolution_m=ctx.params["resolucao_m"])
