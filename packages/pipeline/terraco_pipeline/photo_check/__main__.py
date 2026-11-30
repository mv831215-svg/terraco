"""python -m terraco_pipeline.photo_check <pasta> [--altura M] — imprime o resultado em JSON."""
import argparse
import json

from . import run_photo_check

ap = argparse.ArgumentParser(description="Checagem das fotos do voo")
ap.add_argument("pasta")
ap.add_argument("--altura", type=float, help="altura de voo (m) quando o XMP não traz")
a = ap.parse_args()
res = run_photo_check(a.pasta, default_height_m=a.altura)
print(json.dumps(res.model_dump(mode="json", exclude={"photos"}), indent=2, ensure_ascii=False))
