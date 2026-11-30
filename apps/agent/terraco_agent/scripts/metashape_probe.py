"""Roda DENTRO do Metashape (metashape.exe -r metashape_probe.py -platform offscreen) e imprime versão e licença."""
import json

import Metashape

try:
    activated = bool(Metashape.app.activated)
except Exception:  # noqa: BLE001
    activated = False
print("TERRACO_PROBE " + json.dumps({"version": str(Metashape.app.version), "license_status": "active" if activated else "demo"}))
