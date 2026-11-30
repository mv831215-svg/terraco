#!/usr/bin/env python3
"""Gera supabase/seed.sql a partir de packages/pipeline/terraco_pipeline/perfis_padrao.json.

Os perfis do sistema entram com a herança já resolvida (cada perfil guarda TODOS os parâmetros por etapa),
para o painel e o agente lerem um perfil sem precisar resolver `herda`. Rode de novo quando o JSON mudar:
    python supabase/gen_seed.py
O teste supabase/tests/test_seed.py confere que seed.sql está em dia com o JSON.
"""
from __future__ import annotations

import json
from pathlib import Path

from terraco_pipeline.profiles import load_profiles

ROOT = Path(__file__).resolve().parent


def q(s: str) -> str:
    return "'" + s.replace("'", "''") + "'"


def build() -> str:
    lines = [
        "-- GERADO por supabase/gen_seed.py a partir de perfis_padrao.json. Não edite à mão.",
        "-- Perfis do sistema (org_id nulo): só leitura para os usuários; duplicados viram perfis da empresa.",
    ]
    for i, p in enumerate(load_profiles().values()):
        skip = "'{" + ",".join(p.pular) + "}'"
        desc = p.entrega + (f" (validado: {p.validado})" if p.validado else "")
        lines.append(
            "insert into public.processing_profiles (org_id, slug, name, terrain_type, description, params, skip_stages, is_default, version) values "
            f"(null, {q(p.id)}, {q(p.nome)}, {q(p.terreno)}, {q(desc)}, {q(json.dumps(p.params, ensure_ascii=False, sort_keys=True))}::jsonb, {skip}::text[], {str(i == 0).lower()}, 1) "
            "on conflict (slug, version) where org_id is null do nothing;"
        )
    return "\n".join(lines) + "\n"


if __name__ == "__main__":
    (ROOT / "seed.sql").write_text(build(), encoding="utf-8")
    print("seed.sql atualizado")
