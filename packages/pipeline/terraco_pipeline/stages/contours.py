"""Etapa 6 — contours: exporta o MDT e roda a limpeza de curvas M1–M9."""
from __future__ import annotations

import zipfile
from pathlib import Path

from .. import crs
from ..contours import limpar_curvas
from ..jobspec import StageError
from ..naming import safe_project_name
from .base import StageContext

NODATA_MDE = -32767.0


def run(ctx: StageContext) -> None:
    if ctx.state.mdt_key is None:
        raise StageError("Não há MDT. Rode a etapa do MDT antes das curvas.")
    api, job, st = ctx.api_, ctx.job, ctx.state
    work = job.project_dir / "work"
    work.mkdir(parents=True, exist_ok=True)
    name = safe_project_name(job.project_name)
    ctx.progress(5, "Exportando o MDT")
    mdt_tif = work / f"{name}_MDT_solo.tif"
    api.export_raster(mdt_tif, source="dem", key=st.mdt_key, nodata=NODATA_MDE, progress=ctx.sub_progress(5, 30))
    mds_tif = None
    if st.mds_key is not None:  # só existe se o MDS já foi gerado (a etapa dsm vem depois das curvas)
        mds_tif = work / f"{name}_MDS.tif"
        ctx.progress(30, "Exportando o MDS")
        api.export_raster(mds_tif, source="dem", key=st.mds_key, nodata=NODATA_MDE)
    base = job.output_dir / (name + "_curvas")
    job.output_dir.mkdir(parents=True, exist_ok=True)
    prj = None
    if st.crs_epsg:
        prj = work / f"{name}_curvas.prj"
        prj.write_text(crs.esri_prj_wkt(st.crs_epsg), encoding="ascii")
    ctx.progress(40, "Limpando as curvas de nível")
    out = limpar_curvas(
        str(mdt_tif), str(base), ctx.params, mds_path=str(mds_tif) if mds_tif else None,
        prj_path=str(prj) if prj else None, epsg=st.crs_epsg, imagem=True,
    )
    log = out["log"]
    ctx.progress(90, "Registrando os arquivos")
    # Um shapefile são vários arquivos (.shp .shx .dbf .prj): vai num .zip, senão a entrega ao cliente sai incompleta.
    shp_zip = job.output_dir / (name + "_curvas_shp.zip")
    with zipfile.ZipFile(shp_zip, "w", zipfile.ZIP_DEFLATED) as z:
        for ext in (".shp", ".shx", ".dbf", ".prj"):
            part = Path(str(base) + ext)
            if part.exists():
                z.write(part, arcname=part.name)
    ctx.add_output("contours_shp", shp_zip)
    for kind, key in (("contours_dxf", "dxf"), ("contours_geojson", "geojson"), ("comparison_png", "comparacao_png")):
        if key in out["files"]:
            ctx.add_output(kind, out["files"][key])
    ctx.metrics["contours"] = {
        "antes": log["curvas_brutas_entrada"] or log["curvas_brutas_ms"],
        "antes_origem": "agisoft" if log["curvas_brutas_entrada"] else "marching_squares",
        "depois": log["curvas_finais"],
        "mestras": log["mestras"],
        "comprimento_km": log["comprimento_total_km"],
        "corrigido_pct": log.get("M2_celulas_corrigidas_pct", 0.0),
        "vegetacao_pct": log.get("M3_area_vegetacao_pct"),
        "fechadas_removidas": log.get("M6_fechadas_pequenas"),
        "fragmentos_removidos": log.get("M7_fragmentos_curtos"),
    }
    ctx.metrics["mds_used"] = mds_tif is not None
