#!/usr/bin/env bash
# Start backend (FastAPI, auto-reload) and frontend (Vite) together. Ctrl+C stops both.
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
PY="$ROOT/backend/.venv/bin/python"

if [[ ! -x "$PY" || ! -d "$ROOT/frontend/node_modules" ]]; then
  echo "Dependencies missing. Run: make install" >&2
  exit 1
fi

# Load .env so BMO_PORT etc. apply to both processes.
if [[ -f "$ROOT/.env" ]]; then
  set -a; source "$ROOT/.env"; set +a
fi
HOST="${BMO_HOST:-127.0.0.1}"
PORT="${BMO_PORT:-8000}"
export BMO_BACKEND_URL="http://$HOST:$PORT"

trap 'trap - EXIT INT TERM; kill 0' EXIT INT TERM

(cd "$ROOT/backend" && "$PY" -m uvicorn app.main:app --reload --host "$HOST" --port "$PORT") &
(cd "$ROOT/frontend" && npm run dev) &

wait
