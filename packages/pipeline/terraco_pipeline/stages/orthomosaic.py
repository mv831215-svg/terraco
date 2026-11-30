"""Etapa 8 — orthomosaic: ortomosaico sobre o MDS."""
from __future__ import annotations

from ..jobspec import StageError
from .base import StageContext


def run(ctx: StageContext) -> None:
    ctx.need("superficie", "modo", "refinar_costura", "preencher_buracos", "pixel_m")
    if ctx.params["superficie"] == "dsm" and ctx.state.mds_key is None:
        raise StageError("O ortomosaico usa o MDS, que ainda não foi gerado. Rode a etapa do MDS antes.")
    p = ctx.params
    ctx.api_.build_orthomosaic(
        surface_key=ctx.state.mds_key, modo=p["modo"], refinar_costura=p["refinar_costura"],
        preencher_buracos=p["preencher_buracos"], pixel_m=p["pixel_m"], progress=ctx.sub_progress(5, 95),
    )
    ctx.metrics.update(surface=p["superficie"], mds_key=ctx.state.mds_key, mdt_key=ctx.state.mdt_key, pixel_m=p["pixel_m"])
