"""Configuração do agente, gravada em config.json na pasta de dados (%APPDATA%\\Terraco no Windows)."""
from __future__ import annotations

import json
import os
import sys
from pathlib import Path

from pydantic import BaseModel, Field


def data_dir() -> Path:
    env = os.environ.get("TERRACO_AGENT_HOME")
    if env:
        return Path(env)
    if sys.platform.startswith("win") and os.environ.get("APPDATA"):
        return Path(os.environ["APPDATA"]) / "Terraco"
    return Path.home() / ".terraco-agent"


class AgentConfig(BaseModel):
    panel_url: str = "http://localhost:3000"
    agent_token: str | None = None  # TODO(T1.5): guardar no Cofre de Credenciais do Windows; por ora, arquivo com permissão restrita
    machine_id: str | None = None
    machine_name: str = "Máquina"
    org_name: str | None = None
    brand_color: str | None = None
    work_dir: str = ""  # pasta de trabalho dos projetos
    metashape_path: str | None = None
    dry_run: bool = False  # Metashape simulado (sem Agisoft)
    fake: dict = Field(default_factory=dict)  # opções do Metashape simulado (licença, etc.)
    heartbeat_s: float = 30.0
    poll_s: float = 15.0
    progress_every_s: float = 2.0  # no máximo 1 progresso a cada 2 s para o painel
    http_timeout_s: float = 10.0

    @property
    def paired(self) -> bool:
        return bool(self.agent_token and self.machine_id)


class ConfigStore:
    def __init__(self, home: str | Path | None = None):
        self.home = Path(home) if home else data_dir()
        self.home.mkdir(parents=True, exist_ok=True)
        self.path = self.home / "config.json"

    def load(self) -> AgentConfig:
        if self.path.exists():
            return AgentConfig.model_validate_json(self.path.read_text(encoding="utf-8"))
        cfg = AgentConfig(work_dir=str(self.home / "projetos"))
        self.save(cfg)
        return cfg

    def save(self, cfg: AgentConfig) -> None:
        tmp = self.path.with_suffix(".tmp")
        tmp.write_text(cfg.model_dump_json(indent=2), encoding="utf-8")
        try:
            os.chmod(tmp, 0o600)  # o token do agente é segredo da máquina
        except OSError:
            pass
        os.replace(tmp, self.path)
