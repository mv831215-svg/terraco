"""Uma etapa por arquivo. Cada módulo expõe ``run(ctx)``; a ordem vem de ``jobspec.STAGE_ORDER``."""
from __future__ import annotations

import importlib
from typing import Callable

from ..jobspec import STAGE_ORDER
from .base import StageContext


def get_stage(name: str) -> Callable[[StageContext], None]:
    if name not in STAGE_ORDER:
        raise KeyError(f"Etapa desconhecida: {name}")
    return importlib.import_module(f"{__name__}.{name}").run


__all__ = ["get_stage", "StageContext", "STAGE_ORDER"]
