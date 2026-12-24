#!/usr/bin/env bash
# Start backend (FastAPI, auto-reload) and frontend (Vite) together. Ctrl+C stops both.
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
PY="$ROOT/backend/.venv/bin/python"

if [[ ! -x "$PY" || ! -d "$ROOT/frontend/node_modules" ]]; then
  echo "Dependencies missing. Run: make install" >&2
  exit 1
fi

# Load .env so BMO_PORT etc. apply to both processes. Providers and BMO_HOST given on the
# command line (make dev-mock, BMO_HOST=0.0.0.0 make dev) win over the ones in .env.
PROVIDER_OVERRIDE="${BMO_PRIMARY_LLM_PROVIDER:-${BMO_LLM_PROVIDER:-}}"
STT_OVERRIDE="${BMO_STT_PROVIDER:-}"
HOST_OVERRIDE="${BMO_HOST:-}"
if [[ -f "$ROOT/.env" ]]; then
  set -a; source "$ROOT/.env"; set +a
fi
if [[ -n "$PROVIDER_OVERRIDE" ]]; then
  # BMO_PRIMARY_LLM_PROVIDER is read first, before PRIMARY_LLM_PROVIDER from .env.
  export BMO_PRIMARY_LLM_PROVIDER="$PROVIDER_OVERRIDE" BMO_LLM_PROVIDER="$PROVIDER_OVERRIDE"
fi
if [[ -n "$STT_OVERRIDE" ]]; then
  export BMO_STT_PROVIDER="$STT_OVERRIDE"
fi
# BMO_HOST=0.0.0.0 make dev: a phone on the Wi-Fi can open the photo QR code (docs/photos.md).
if [[ -n "$HOST_OVERRIDE" ]]; then
  export BMO_HOST="$HOST_OVERRIDE"
fi
HOST="${BMO_HOST:-127.0.0.1}"
PORT="${BMO_PORT:-8000}"
export BMO_BACKEND_URL="http://$HOST:$PORT"

trap 'trap - EXIT INT TERM; kill 0' EXIT INT TERM

(cd "$ROOT/backend" && "$PY" -m uvicorn app.main:app --reload --host "$HOST" --port "$PORT") &
(cd "$ROOT/frontend" && npm run dev) &

wait
