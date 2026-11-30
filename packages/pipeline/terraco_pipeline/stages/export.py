"""Etapa 10 — export: GeoTIFFs finais, prévia e projeto. (O relatório PDF próprio é a tarefa T3.3.)"""
from __future__ import annotations

from PIL import Image

from ..naming import output_name
from .base import StageContext


def run(ctx: StageContext) -> None:
    ctx.need("compressao", "tiled", "overviews", "alfa", "nodata_mde")
    api, job, st, p = ctx.api_, ctx.job, ctx.state, ctx.params
    job.output_dir.mkdir(parents=True, exist_ok=True)
    comp = dict(compressao=p["compressao"], tiled=p["tiled"], overviews=p["overviews"], alfa=p["alfa"])
    plan = [("orthomosaic", "orthomosaic_tif", dict(source="orthomosaic", **comp))]
    if st.mdt_key is not None:
        plan.append(("dtm", "dtm_tif", dict(source="dem", key=st.mdt_key, nodata=p["nodata_mde"], **comp)))
    if st.mds_key is not None:
        plan.append(("dsm", "dsm_tif", dict(source="dem", key=st.mds_key, nodata=p["nodata_mde"], **comp)))
    for i, (product, type_, kw) in enumerate(plan):
        path = job.output_dir / output_name(job.project_name, product)
        lo = 5 + 80 * i / len(plan)
        hi = 5 + 80 * (i + 1) / len(plan)
        ctx.progress(lo, f"Exportando {path.name}")
        api.export_raster(path, progress=ctx.sub_progress(lo, hi), **kw)
        ctx.add_output(type_, path)
    preview = job.output_dir / output_name(job.project_name, "preview")
    ctx.progress(88, "Gerando a prévia")
    bounds = api.export_preview(preview)
    ctx.add_output("preview_png", preview)
    if bounds:
        ctx.metrics["preview_bounds"] = [[round(lon, 7), round(lat, 7)] for lon, lat in bounds]  # o painel posiciona a prévia no mapa
    with Image.open(preview) as im:
        ctx.metrics["preview_px"] = list(im.size)
    if job.psx_path.exists():
        ctx.add_output("project_psx", job.psx_path)  # fica na máquina do operador (regra 6)
    ctx.metrics.update(files=len(ctx.outputs), report_pdf="pendente (T3.3)")
