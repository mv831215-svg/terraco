"""Etapa 0 — photo_check (fora do Metashape): EXIF e pixels das fotos."""
from __future__ import annotations

import json

from ..jobspec import StageError
from ..photo_check import run_photo_check
from .base import StageContext


def run(ctx: StageContext) -> None:
    photos_dir = ctx.job.paths.photos_dir
    ctx.progress(2, "Lendo as fotos")
    try:
        res = run_photo_check(
            photos_dir,
            limits=ctx.params or None,
            default_height_m=ctx.job.options.get("default_height_m"),
            thumbs_dir=ctx.job.project_dir / "photo_check_thumbs",
        )
    except FileNotFoundError as e:
        raise StageError(f"{e} Confira a pasta das fotos: {photos_dir}") from e
    ctx.progress(90, "Gravando o relatório da checagem")
    report = ctx.job.project_dir / "photo_check.json"
    report.parent.mkdir(parents=True, exist_ok=True)
    report.write_text(json.dumps(res.model_dump(mode="json"), ensure_ascii=False, indent=2), encoding="utf-8")
    ctx.state.crs_epsg = ctx.state.crs_epsg or res.suggested_epsg
    ctx.state.no_gps_photos = [p.name for p in res.photos if not p.has_gps]
    ctx.metrics.update(
        {**res.metrics,
         "checks": [c.model_dump() for c in res.checks],
         "photo_alerts": [a.model_dump() for a in res.alerts],
         "blurry_photos": [p.name for p in res.photos if p.blurry],
         "has_danger": res.has_danger,
         "report_file": str(report)}
    )
