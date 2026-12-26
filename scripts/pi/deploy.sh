#!/usr/bin/env bash
# From the development computer: build the screen and copy the project to the Pi.
#
#   PI=bmo@bmo.local ./scripts/pi/deploy.sh            # copy, then restart BMO
#   PI=bmo@bmo.local ./scripts/pi/deploy.sh --install  # first time: also run install.sh
#
# The Pi needs no Node: the built frontend/dist goes with the code. Never copied, and never
# deleted on the Pi by --delete: .env and its backups (API keys stay where you put them),
# data/ (saves, photos, memories, Spotify tokens), venvs, node_modules, git history.
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
PI="${PI:?set PI=user@host (e.g. PI=bmo@bmo.local)}"
DEST="${PI_DIR:-be-more-agent}"
INSTALL=false
[[ "${1:-}" == "--install" ]] && INSTALL=true

cd "$ROOT"
echo "== wake word and VAD models (into the build)"
./scripts/fetch-wakeword-models.sh
echo "== building the screen (into dist.new, swapped in only when complete)"
./scripts/pi/build-frontend.sh

echo "== copying to $PI:~/$DEST"
ssh "$PI" "mkdir -p ~/$DEST"
rsync -az --delete \
  --exclude .git/ --exclude '/.env' --exclude '/.env.bak-*' --exclude '/.env.tmp' \
  --exclude '/data/' --exclude '/backend/.venv/' --exclude '/backend/.venv.old-*/' \
  --exclude 'frontend/node_modules/' --exclude 'frontend/dist.new/' --exclude 'frontend/dist.prev/' \
  --exclude '__pycache__/' --exclude '.pytest_cache/' --exclude '.ruff_cache/' \
  ./ "$PI:$DEST/"

if $INSTALL; then
  echo "== installing (asks for the Pi's sudo password)"
  ssh -t "$PI" "cd ~/$DEST && ./scripts/pi/install.sh"
else
  echo "== updating BMO (venv check, .env migration, restart, checks)"
  ssh "$PI" "cd ~/$DEST && ./scripts/pi/install.sh --update"
  # The kiosk reopens the screen by itself with the new build.
  ssh "$PI" "pkill -f 'user-data-dir=.*[b]mo-kiosk' || true"
fi
echo "Done. Diagnostics: ssh $PI 'cd ~/$DEST/backend && .venv/bin/python -m app.device.diagnostics'"
