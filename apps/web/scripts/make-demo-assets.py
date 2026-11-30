#!/usr/bin/env python3
"""Gera os arquivos leves do projeto de demonstração rodando o pipeline em --dry-run (terreno sintético).

    python apps/web/scripts/make-demo-assets.py
Saída em apps/web/demo-assets/: curvas.geojson, comparacao.png, previa.webp e demo.json (métricas e limites da prévia).
"""
import json
import shutil
import tempfile
from pathlib import Path

from terraco_pipeline.dev.photo_factory import grid_flight
from terraco_pipeline.jobspec import STAGE_ORDER, Job, JobPaths, ProjectState, next_stage
from terraco_pipeline.profiles import get_profile
from terraco_pipeline.run_stage import run_stage

OUT = Path(__file__).resolve().parents[1] / "demo-assets"


def main() -> None:
    tmp = Path(tempfile.mkdtemp())
    grid_flight(tmp / "fotos", lines=5, per_line=9)
    results = {}
    while True:
        st = next_stage(ProjectState.load(tmp / "proj" / "terraco_state.json"), get_profile("topografia_plana"))
        if st is None:
            break
        r = run_stage(Job(job_id=f"demo-{st}", project_name="Fazenda Boa Vista", stage=st, paths=JobPaths(project_dir=str(tmp / "proj"), photos_dir=str(tmp / "fotos"))), dry_run=True)
        assert r.status == "done", (st, r.error_message)
        results[st] = r
    OUT.mkdir(exist_ok=True)
    out = {o.type: o for r in results.values() for o in r.outputs}
    shutil.copy(out["contours_geojson"].local_path, OUT / "curvas.geojson")
    shutil.copy(out["comparison_png"].local_path, OUT / "comparacao.png")
    shutil.copy(out["preview_png"].local_path, OUT / "previa.webp")
    meta = {
        "photo_check": {k: results["photo_check"].metrics[k] for k in ("n_photos", "gsd_cm", "suggested_epsg", "area_ha_est", "flight_height_m", "overlap_frontal_pct", "overlap_lateral_pct")},
        "contours": results["contours"].metrics["contours"],
        "preview_bounds": results["export"].metrics["preview_bounds"],
        "sizes": {t: o.size_bytes for t, o in out.items()},
        "alerts": [{"code": a.code, "severity": a.severity, "title": a.title, "message": a.message} for r in results.values() for a in r.alerts],
    }
    (OUT / "demo.json").write_text(json.dumps(meta, ensure_ascii=False, indent=2), encoding="utf-8")
    print("ok", {p.name: p.stat().st_size for p in OUT.iterdir()})


if __name__ == "__main__":
    main()
