"""Etapa 9 — vegetation_index: VARI (câmera RGB) pela calculadora raster."""
from __future__ import annotations

from ..naming import output_name
from .base import StageContext


def run(ctx: StageContext) -> None:
    ctx.need("indice", "formula", "faixa")
    job = ctx.job
    job.output_dir.mkdir(parents=True, exist_ok=True)
    color = job.output_dir / output_name(job.project_name, "vari_color")
    values = job.output_dir / output_name(job.project_name, "vari_values")
    ctx.api_.export_vegetation_index(color, values, formula=ctx.params["formula"], faixa=tuple(ctx.params["faixa"]), progress=ctx.sub_progress(5, 95))
    ctx.add_output("vari_color_tif", color)
    ctx.add_output("vari_values_tif", values)
    ctx.metrics.update(index=ctx.params["indice"], formula=ctx.params["formula"], range=list(ctx.params["faixa"]))
