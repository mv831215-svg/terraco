#!/usr/bin/env bash
# Roda todas as suítes. Uso: scripts/test-all.sh [--e2e]
#   Precisa de: Python 3.11+ com `pip install -e packages/pipeline[dev] -e apps/agent[dev] "psycopg[binary]"`,
#   pnpm, e (opcional) um Postgres para o teste das migrações (TERRACO_TEST_PG; sem ele, esses testes são pulados).
set -euo pipefail
cd "$(dirname "$0")/.."
PY="${PYTHON:-python}"
step() { printf '\n\033[1m== %s\033[0m\n' "$1"; }

step "pipeline (Python)";  (cd packages/pipeline && $PY -m pytest)
step "agente (Python)";    (cd apps/agent && $PY -m pytest)
step "banco: migrações + RLS (Postgres)"; (cd supabase && $PY -m pytest -p no:cacheprovider)
step "painel web: design system + tipos + testes"; (cd apps/web && pnpm lint && pnpm test)
if [[ "${1:-}" == "--e2e" ]]; then step "ponta a ponta (painel + agente + pipeline)"; scripts/e2e.sh; fi
printf '\n\033[1;32mTudo verde.\033[0m\n'
