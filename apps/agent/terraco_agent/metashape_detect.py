"""Detecta o Agisoft Metashape na máquina (caminho, versão e estado da licença)."""
from __future__ import annotations

import json
import os
import subprocess
import sys
from dataclasses import dataclass
from pathlib import Path

PROBE_SCRIPT = Path(__file__).with_name("scripts") / "metashape_probe.py"
WINDOWS_CANDIDATES = [
    r"C:\Program Files\Agisoft\Metashape Pro\metashape.exe",
    r"C:\Program Files\Agisoft\Metashape\metashape.exe",
]


@dataclass
class MetashapeInfo:
    found: bool
    path: str | None = None
    version: str | None = None
    license_status: str = "missing"  # 'active' | 'trial' | 'demo' | 'missing'
    trial_days_left: int | None = None
    message: str = ""


def find_metashape(configured: str | None = None) -> Path | None:
    candidates = [configured, os.environ.get("METASHAPE_PATH"), *(WINDOWS_CANDIDATES if sys.platform.startswith("win") else [])]
    for c in candidates:
        if c and Path(c).is_file():
            return Path(c)
    return None


def headless_args() -> list[str]:
    """Opções para rodar um script sem janela. No Windows não há opção a passar: o Metashape só traz o plugin Qt
    'windows' e, com ``-platform offscreen``, abre uma caixa de erro e não roda o script."""
    return [] if sys.platform.startswith("win") else ["-platform", "offscreen"]


def probe(exe: Path, timeout: float = 90.0) -> MetashapeInfo:
    """Roda o script metashape_probe.py no Metashape e lê versão e licença."""
    try:
        r = subprocess.run([str(exe), "-r", str(PROBE_SCRIPT), *headless_args()], capture_output=True, text=True,
                           errors="replace", timeout=timeout)
    except (OSError, subprocess.SubprocessError) as e:
        return MetashapeInfo(True, str(exe), message=f"Não foi possível abrir o Metashape: {e}")
    for line in (r.stdout or "").splitlines():
        if line.startswith("TERRACO_PROBE "):
            d = json.loads(line[len("TERRACO_PROBE "):])
            return MetashapeInfo(True, str(exe), d.get("version"), d.get("license_status", "missing"), d.get("trial_days_left"))
    return MetashapeInfo(True, str(exe), message="O Metashape abriu, mas não respondeu à verificação de licença.")


def detect(configured: str | None = None, *, dry_run: bool = False, fake: dict | None = None) -> MetashapeInfo:
    if dry_run:
        f = fake or {}
        return MetashapeInfo(True, "(simulado)", "2.3.2-fake", f.get("license", "active"), f.get("trial_days") if f.get("license") == "trial" else None)
    exe = find_metashape(configured)
    if exe is None:
        return MetashapeInfo(False, message="Metashape não encontrado. Informe o caminho do metashape.exe nas configurações.")
    return probe(exe)
