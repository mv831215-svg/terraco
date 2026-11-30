"""Contrato entre o agente e o executor de etapas: job.json, progress.jsonl, result.json e estado do projeto.

O agente grava ``job.json`` na pasta do projeto, executa UMA etapa por processo e lê ``progress.jsonl``.
Ao terminar a etapa, ``run_stage`` escreve ``result.json`` (métricas, arquivos gerados e alertas).
O estado que sobrevive entre processos (EPSG, chaves dos MDEs, etapas concluídas) fica em
``terraco_state.json``: é ele que permite retomar da última etapa salva.
"""
from __future__ import annotations

import hashlib
import json
import os
import time
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Literal

from pydantic import BaseModel, Field

from .alerts import Alert
from .naming import safe_project_name
from .profiles import Profile, get_profile

# As 11 etapas da especificação, na ordem. `deliver` existe no enum do banco mas é a entrega ao cliente (painel/agente).
STAGE_ORDER: tuple[str, ...] = (
    "photo_check", "align", "optimize", "point_cloud", "classify_ground", "dtm",
    "contours", "dsm", "orthomosaic", "vegetation_index", "export",
)
ALL_STAGE_VALUES: tuple[str, ...] = STAGE_ORDER + ("deliver",)

StageStatus = Literal["done", "failed", "skipped"]


def now_iso() -> str:
    return datetime.now(timezone.utc).isoformat(timespec="seconds")


class JobPaths(BaseModel):
    project_dir: str
    photos_dir: str
    psx: str | None = None
    output_dir: str | None = None
    progress_file: str | None = None
    result_file: str | None = None
    cancel_file: str | None = None


class Job(BaseModel):
    job_id: str = "local"
    project_id: str | None = None
    project_name: str
    stage: str
    profile_id: str = "topografia_plana"
    profile: dict[str, Any] | None = None  # perfil já resolvido (ex.: da tabela processing_profiles)
    paths: JobPaths
    crs_epsg: int | None = None
    attempt: int = 1
    options: dict[str, Any] = Field(default_factory=dict)

    # --- caminhos derivados -----------------------------------------------------------------
    @property
    def project_dir(self) -> Path:
        return Path(self.paths.project_dir)

    @property
    def psx_path(self) -> Path:
        return Path(self.paths.psx) if self.paths.psx else self.project_dir / (safe_project_name(self.project_name) + ".psx")

    @property
    def output_dir(self) -> Path:
        return Path(self.paths.output_dir) if self.paths.output_dir else self.project_dir / "saida"

    @property
    def progress_path(self) -> Path:
        return Path(self.paths.progress_file) if self.paths.progress_file else self.project_dir / "progress.jsonl"

    @property
    def result_path(self) -> Path:
        return Path(self.paths.result_file) if self.paths.result_file else self.project_dir / "result.json"

    @property
    def cancel_path(self) -> Path:
        return Path(self.paths.cancel_file) if self.paths.cancel_file else self.project_dir / "cancel.flag"

    @property
    def state_path(self) -> Path:
        return self.project_dir / "terraco_state.json"

    def resolve_profile(self) -> Profile:
        if self.profile:
            return Profile(**{"id": self.profile_id, "nome": self.profile_id, **self.profile})
        return get_profile(self.profile_id)

    @classmethod
    def load(cls, path: str | Path) -> "Job":
        return cls.model_validate_json(Path(path).read_text(encoding="utf-8"))

    def save(self, path: str | Path | None = None) -> Path:
        path = Path(path) if path else self.project_dir / "job.json"
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(self.model_dump_json(indent=2), encoding="utf-8")
        return path


class OutputFile(BaseModel):
    type: str
    filename: str
    local_path: str
    size_bytes: int
    sha256: str


def describe_file(type_: str, path: str | Path) -> OutputFile:
    path = Path(path)
    h = hashlib.sha256()
    with open(path, "rb") as f:
        for chunk in iter(lambda: f.read(1 << 20), b""):
            h.update(chunk)
    return OutputFile(type=type_, filename=path.name, local_path=str(path), size_bytes=path.stat().st_size, sha256=h.hexdigest())


class StageResult(BaseModel):
    job_id: str
    stage: str
    status: StageStatus
    started_at: str
    finished_at: str
    duration_s: float
    attempt: int = 1
    metrics: dict[str, Any] = Field(default_factory=dict)
    outputs: list[OutputFile] = Field(default_factory=list)
    alerts: list[Alert] = Field(default_factory=list)
    error_code: str | None = None
    error_message: str | None = None
    next_stage: str | None = None
    cancelled: bool = False


class ProjectState(BaseModel):
    """Estado que persiste entre processos (uma etapa por processo)."""

    crs_epsg: int | None = None
    mdt_key: int | None = None
    mds_key: int | None = None
    ignored_photos: list[str] = Field(default_factory=list)  # fotos que o operador mandou ignorar (ex.: borradas)
    no_gps_photos: list[str] = Field(default_factory=list)  # ficam sempre fora do alinhamento
    done: dict[str, dict[str, Any]] = Field(default_factory=dict)  # etapa -> {attempt, finished_at, metrics}

    @classmethod
    def load(cls, path: str | Path) -> "ProjectState":
        p = Path(path)
        return cls.model_validate_json(p.read_text(encoding="utf-8")) if p.exists() else cls()

    def save(self, path: str | Path) -> None:
        p = Path(path)
        p.parent.mkdir(parents=True, exist_ok=True)
        tmp = p.with_suffix(".tmp")
        tmp.write_text(self.model_dump_json(indent=2), encoding="utf-8")
        os.replace(tmp, p)  # escrita atômica: queda de energia não corrompe o estado

    def invalidate_from(self, stage: str) -> None:
        """Reprocessar a partir de uma etapa: apaga o 'feito' dela e das seguintes."""
        idx = STAGE_ORDER.index(stage)
        for s in STAGE_ORDER[idx:]:
            self.done.pop(s, None)
        if idx <= STAGE_ORDER.index("dtm"):
            self.mdt_key = None
        if idx <= STAGE_ORDER.index("dsm"):
            self.mds_key = None


def next_stage(state: ProjectState, profile: Profile) -> str | None:
    """Próxima etapa a rodar: a primeira da ordem que não está feita nem é pulada pelo perfil."""
    for s in STAGE_ORDER:
        if s in state.done or profile.skips(s):
            continue
        return s
    return None


class StageCancelled(Exception):
    """O agente pediu para cancelar (arquivo cancel.flag)."""


class StageError(Exception):
    """Falha esperada da etapa, com mensagem para o usuário em pt-BR."""

    def __init__(self, message: str, code: str | None = None):
        super().__init__(message)
        self.code = code


class ProgressWriter:
    """Escreve progress.jsonl e confere o pedido de cancelamento a cada atualização.

    Uma linha por atualização: {"ts", "stage", "percent", "eta_seconds", "message"}.
    O agente repassa ao painel no máximo 1 a cada 2 s; aqui limitamos a escrita a 4 por segundo.
    """

    def __init__(self, path: str | Path, stage: str, cancel_path: str | Path | None = None, min_interval_s: float = 0.25):
        self.path = Path(path)
        self.stage = stage
        self.cancel_path = Path(cancel_path) if cancel_path else None
        self.min_interval_s = min_interval_s
        self._t0 = time.monotonic()
        self._last = 0.0
        self.path.parent.mkdir(parents=True, exist_ok=True)

    def __call__(self, percent: float, message: str = "") -> None:
        if self.cancel_path and self.cancel_path.exists():
            raise StageCancelled("Cancelado pelo operador.")
        percent = max(0.0, min(100.0, float(percent)))
        now = time.monotonic()
        if percent not in (0.0, 100.0) and now - self._last < self.min_interval_s:
            return
        self._last = now
        elapsed = now - self._t0
        eta = round(elapsed * (100.0 - percent) / percent) if percent >= 3.0 else None
        line = {"ts": now_iso(), "stage": self.stage, "percent": round(percent, 1), "eta_seconds": eta, "message": message}
        with open(self.path, "a", encoding="utf-8") as f:
            f.write(json.dumps(line, ensure_ascii=False) + "\n")


def read_progress(path: str | Path) -> list[dict]:
    """Lê progress.jsonl ignorando uma última linha cortada (processo morto no meio da escrita)."""
    p = Path(path)
    if not p.exists():
        return []
    out = []
    for line in p.read_text(encoding="utf-8").splitlines():
        try:
            out.append(json.loads(line))
        except json.JSONDecodeError:
            continue
    return out
