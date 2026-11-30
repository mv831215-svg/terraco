"""Etapa 5 — dtm: MDE só com a classe solo. O MDT passa a ser o MDE ativo."""
from __future__ import annotations

from .base import StageContext


def run(ctx: StageContext) -> None:
    ctx.need("classes", "interpolacao", "resolucao_m")
    api = ctx.api_
    ctx.progress(3, "Salvando o projeto")
    api.save()  # o Metashape exige projeto salvo para gerar MDE e ortomosaico
    key = api.build_dem(
        classes=list(ctx.params["classes"]), interpolacao=ctx.params["interpolacao"],
        resolucao_m=ctx.params["resolucao_m"], progress=ctx.sub_progress(5, 95),
    )
    ctx.state.mdt_key = key
    ctx.metrics.update(mdt_key=key, resolution_m=ctx.params["resolucao_m"], classes=list(ctx.params["classes"]))
