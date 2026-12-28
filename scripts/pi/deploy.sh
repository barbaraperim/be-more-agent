#!/usr/bin/env bash
# From the development computer: build the screen and copy the project to the Pi.
#
#   PI=bmo@bmo.local ./scripts/pi/deploy.sh            # copy, then restart BMO
#   PI=bmo@bmo.local ./scripts/pi/deploy.sh --install  # first time: also run install.sh
#
# The Pi needs no Node: the built frontend/dist goes with the code. Never copied, and never
# deleted on the Pi by --delete: .env and its backups (API keys stay where you put them),
# data/ (saves, photos, memories, Spotify tokens), venvs, node_modules, git history.
#
# A Pi that holds a git clone is updated there instead (docs/production.md §5: git pull,
# then scripts/pi/bmo.sh update): copying over it would leave its working tree full of
# changes git did not make. --force copies anyway.
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
PI="${PI:?set PI=user@host (e.g. PI=bmo@bmo.local)}"
DEST="${PI_DIR:-be-more-agent}"
INSTALL=false
FORCE=false
for arg in "$@"; do
  case "$arg" in
    --install) INSTALL=true ;;
    --force) FORCE=true ;;
    *) echo "usage: PI=user@host $0 [--install] [--force]" >&2; exit 2 ;;
  esac
done

cd "$ROOT"
if ! $FORCE && ssh "$PI" "test -d ~/$DEST/.git"; then
  echo "$PI:~/$DEST is a git clone: update it there (git pull, then scripts/pi/bmo.sh update)," >&2
  echo "or copy over it anyway with --force." >&2
  exit 1
fi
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
