#!/usr/bin/env bash
# Teste ponta a ponta: sobe o painel (build de produção), roda o agente em --dry-run e conduz o navegador (Chromium).
# Precisa de: pnpm, Playwright (`npx playwright install chromium` se faltar) e o Python com o pipeline e o agente instalados.
set -euo pipefail
cd "$(dirname "$0")/.."
PY="${PYTHON:-python}"; PORT="${PORT:-3100}"; DIR="$(mktemp -d)"
cd apps/web
pnpm build >/dev/null
TERRACO_DATA_DIR="$DIR/data" TERRACO_SECRET=e2e npx next start -p "$PORT" >"$DIR/server.log" 2>&1 &
SRV=$!
trap 'kill $SRV 2>/dev/null; pkill -f next-server 2>/dev/null || true' EXIT
for _ in $(seq 1 40); do curl -s -o /dev/null "http://localhost:$PORT/entrar" && break; sleep 0.5; done
BASE="http://localhost:$PORT" DATA="$DIR/data" PY="$PY" SHOTS="${SHOTS:-$DIR/capturas}" node tests/e2e/flow.cjs
