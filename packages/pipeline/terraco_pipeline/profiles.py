"""Perfis de processamento (perfis_padrao.json / tabela processing_profiles).

Regra 9: parâmetros de processamento vêm de perfis, nunca fixos no código.
Resolve ``herda`` (mescla profunda: o perfil filho sobrescreve só o que declara)
e expõe ``pular`` (etapas que o perfil não executa).
"""
from __future__ import annotations

import copy
import json
from functools import lru_cache
from pathlib import Path
from typing import Any

from pydantic import BaseModel, Field

DEFAULT_PROFILES_PATH = Path(__file__).with_name("perfis_padrao.json")


class ProfileError(ValueError):
    pass


class Profile(BaseModel):
    id: str
    nome: str
    terreno: str = ""
    entrega: str = ""
    validado: str = ""
    herda: str | None = None
    params: dict[str, dict[str, Any]] = Field(default_factory=dict)
    pular: list[str] = Field(default_factory=list)

    @property
    def is_validated(self) -> bool:
        return not self.validado.lower().startswith("não")

    def stage_params(self, stage: str) -> dict[str, Any]:
        return copy.deepcopy(self.params.get(stage, {}))

    def skips(self, stage: str) -> bool:
        return stage in self.pular

    def with_overrides(self, overrides: dict[str, dict[str, Any]] | None) -> "Profile":
        """Perfil novo com ajustes por etapa (ex.: parâmetros editados pela empresa)."""
        if not overrides:
            return self.model_copy(deep=True)
        return self.model_copy(update={"params": deep_merge(self.params, overrides)}, deep=True)


def deep_merge(base: dict, extra: dict) -> dict:
    out = copy.deepcopy(base)
    for key, value in extra.items():
        if isinstance(value, dict) and isinstance(out.get(key), dict):
            out[key] = deep_merge(out[key], value)
        else:
            out[key] = copy.deepcopy(value)
    return out


def _resolve(raw: dict[str, dict], pid: str, trail: tuple[str, ...] = ()) -> Profile:
    if pid in trail:
        raise ProfileError("Herança circular entre perfis: " + " -> ".join(trail + (pid,)))
    if pid not in raw:
        raise ProfileError(f"Perfil não encontrado: {pid}")
    item = raw[pid]
    parent_id = item.get("herda")
    if parent_id:
        parent = _resolve(raw, parent_id, trail + (pid,))
        params = deep_merge(parent.params, item.get("params", {}))
        # `pular` não é herdado: cada perfil declara as etapas que pula.
    else:
        params = copy.deepcopy(item.get("params", {}))
    return Profile(
        id=item["id"],
        nome=item["nome"],
        terreno=item.get("terreno", ""),
        entrega=item.get("entrega", ""),
        validado=item.get("validado", ""),
        herda=parent_id,
        params=params,
        pular=list(item.get("pular", [])),
    )


def load_profiles(path: str | Path | None = None) -> dict[str, Profile]:
    """Carrega todos os perfis com a herança resolvida, na ordem do arquivo."""
    data = json.loads(Path(path or DEFAULT_PROFILES_PATH).read_text(encoding="utf-8"))
    raw = {p["id"]: p for p in data["perfis"]}
    if len(raw) != len(data["perfis"]):
        raise ProfileError("Há ids de perfil repetidos.")
    return {pid: _resolve(raw, pid) for pid in raw}


@lru_cache(maxsize=1)
def _default_profiles() -> dict[str, Profile]:
    return load_profiles()


def get_profile(profile_id: str, path: str | Path | None = None) -> Profile:
    profiles = load_profiles(path) if path else _default_profiles()
    try:
        return profiles[profile_id].model_copy(deep=True)
    except KeyError:
        raise ProfileError(f"Perfil não encontrado: {profile_id}") from None
