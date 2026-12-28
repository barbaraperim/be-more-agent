#!/usr/bin/env bash
# Build the screen without ever leaving a broken frontend/dist behind (docs/raspberry-pi.md):
# build into frontend/dist.new, write build-manifest.json (commit, date, protocol version,
# every file with size and SHA-256), verify it, and only then swap it in. If anything fails,
# frontend/dist is left exactly as it was and this exits non-zero: a failed build is never
# hidden behind the old one.
#
# The build it replaces is kept as frontend/dist.prev (only the last one), so
# scripts/pi/bmo.sh rollback can put it back without Node or internet.
#
#   ./scripts/pi/build-frontend.sh          # used by deploy.sh, install.sh and bmo.sh
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
cd "$ROOT/frontend"
PY="${PYTHON:-python3}"
NEW=dist.new
OLD=dist.prev
rm -rf "$NEW"
trap 'rm -rf "$NEW"' EXIT

npm run build -- --outDir "$NEW" --emptyOutDir
"$PY" "$ROOT/backend/app/device/build.py" write "$NEW"
"$PY" "$ROOT/backend/app/device/build.py" verify "$NEW"

# The swap: two renames on the same filesystem. If the second fails, the old one comes back.
if [[ -e dist ]]; then
  rm -rf "$OLD"
  mv dist "$OLD"
fi
if ! mv "$NEW" dist; then
  [[ -e "$OLD" ]] && mv "$OLD" dist
  echo "could not put the new build in place: the old one stays" >&2
  exit 1
fi
trap - EXIT
if [[ -e "$OLD" ]]; then
  echo "frontend/dist updated (the previous one is in frontend/dist.prev)"
else
  echo "frontend/dist updated"
fi
