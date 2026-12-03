#!/usr/bin/env bash
# Start backend (FastAPI, auto-reload) and frontend (Vite) together. Ctrl+C stops both.
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
PY="$ROOT/backend/.venv/bin/python"

if [[ ! -x "$PY" || ! -d "$ROOT/frontend/node_modules" ]]; then
  echo "Dependencies missing. Run: make install" >&2
  exit 1
fi

# Load .env so BMO_PORT etc. apply to both processes. A provider given on the command
# line (make dev-mock) wins over the one in .env.
PROVIDER_OVERRIDE="${BMO_LLM_PROVIDER:-}"
if [[ -f "$ROOT/.env" ]]; then
  set -a; source "$ROOT/.env"; set +a
fi
if [[ -n "$PROVIDER_OVERRIDE" ]]; then
  export BMO_LLM_PROVIDER="$PROVIDER_OVERRIDE"
fi
HOST="${BMO_HOST:-127.0.0.1}"
PORT="${BMO_PORT:-8000}"
export BMO_BACKEND_URL="http://$HOST:$PORT"

trap 'trap - EXIT INT TERM; kill 0' EXIT INT TERM

(cd "$ROOT/backend" && "$PY" -m uvicorn app.main:app --reload --host "$HOST" --port "$PORT") &
(cd "$ROOT/frontend" && npm run dev) &

wait
