"""Contexto compartilhado pelas etapas."""
from __future__ import annotations

from dataclasses import dataclass, field
from pathlib import Path
from typing import Any, Callable

from ..jobspec import Job, OutputFile, ProgressWriter, ProjectState, StageError, describe_file
from ..metashape_api import MetashapeAPI
from ..profiles import Profile


@dataclass
class StageContext:
    job: Job
    profile: Profile
    params: dict[str, Any]
    api: MetashapeAPI | None
    state: ProjectState
    progress: ProgressWriter
    dry_run: bool = False
    metrics: dict[str, Any] = field(default_factory=dict)
    outputs: list[OutputFile] = field(default_factory=list)

    def need(self, *keys: str) -> None:
        """Garante que o perfil trouxe os parâmetros da etapa (regra 9: nada fixo no código)."""
        missing = [k for k in keys if k not in self.params]
        if missing:
            raise StageError(f"O perfil '{self.profile.id}' não define {', '.join(missing)} para esta etapa.")

    def sub_progress(self, lo: float, hi: float) -> Callable[[float, str], None]:
        """Callback para a API: mapeia 0–100% da chamada longa para a faixa [lo, hi] da etapa."""
        return lambda pct, msg="": self.progress(lo + (hi - lo) * max(0.0, min(100.0, pct)) / 100.0, msg)

    def add_output(self, type_: str, path: str | Path) -> OutputFile:
        out = describe_file(type_, path)
        self.outputs.append(out)
        return out

    @property
    def api_(self) -> MetashapeAPI:
        if self.api is None:
            raise StageError("Esta etapa precisa do Metashape.")
        return self.api
