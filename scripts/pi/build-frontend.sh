#!/usr/bin/env bash
# Build the screen without ever leaving a broken frontend/dist behind (docs/raspberry-pi.md):
# build into frontend/dist.new, write build-manifest.json (commit, date, protocol version,
# every file with size and SHA-256), verify it, and only then swap it in. If anything fails,
# frontend/dist is left exactly as it was and this exits non-zero: a failed build is never
# hidden behind the old one.
#
#   ./scripts/pi/build-frontend.sh          # used by deploy.sh and install.sh
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
cd "$ROOT/frontend"
PY="${PYTHON:-python3}"
NEW=dist.new
OLD=dist.prev
rm -rf "$NEW" "$OLD"
trap 'rm -rf "$NEW"' EXIT

npm run build -- --outDir "$NEW" --emptyOutDir
"$PY" "$ROOT/backend/app/device/build.py" write "$NEW"
"$PY" "$ROOT/backend/app/device/build.py" verify "$NEW"

# The swap: two renames on the same filesystem. If the second fails, the old one comes back.
if [[ -e dist ]]; then mv dist "$OLD"; fi
if mv "$NEW" dist; then
  rm -rf "$OLD"
else
  [[ -e "$OLD" ]] && mv "$OLD" dist
  echo "could not put the new build in place: the old one stays" >&2
  exit 1
fi
trap - EXIT
echo "frontend/dist updated"
