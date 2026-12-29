#!/usr/bin/env bash
# Install a newer version of BMO from GitHub, as asked on BMO's screen (docs/updates.md).
# Started by the backend in its own systemd user unit (bmo-upgrade), never by hand:
#
#   scripts/pi/upgrade.sh <commit> <report.json>
#
# 1. downloads the branch again and checks that <commit> follows the current code (a
#    fast-forward, no local changes): otherwise nothing changes;
# 2. moves the code to <commit> (branch main, as after a git pull);
# 3. runs bmo.sh update (rebuild the screen, migrate, restart the backend and the kiosk);
# 4. if that fails, puts the previous commit back and runs bmo.sh update again.
#
# Each step goes to <report.json> ({"phase", "from", "to", "at", "error"}), which the backend
# shows while this runs and reads on its next start. Never touches data/ or .env, never uses
# sudo, never forces anything over local changes. Logs: journalctl --user-unit=bmo-upgrade.
set -uo pipefail

ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
cd "$ROOT"
TARGET="${1:?commit}"
REPORT="${2:?report file}"
REMOTE="${BMO_UPDATE_REMOTE:-origin}"
BRANCH="${BMO_UPDATE_BRANCH:-main}"
STARTED="$(date +%s)"
FROM="$(git rev-parse HEAD 2>/dev/null || echo "")"

report() { # phase [error]
  local err="${2:-}"
  local tmp="$REPORT.tmp"
  printf '{"phase": "%s", "from": "%s", "to": "%s", "at": %s, "error": %s}\n' \
    "$1" "$FROM" "$TARGET" "$STARTED" "$([[ -n "$err" ]] && printf '"%s"' "$err" || echo null)" >"$tmp" &&
    mv "$tmp" "$REPORT"
  echo "upgrade: $1${err:+ ($err)}"
}
fail() { report failed "$1"; exit 1; }

exec 9>"${XDG_RUNTIME_DIR:-/tmp}/bmo-upgrade.lock"
flock -n 9 || { echo "upgrade: another one is running"; exit 1; }

report downloading
[[ -n "$FROM" ]] || fail git
git fetch --quiet --no-tags "$REMOTE" "$BRANCH" || fail offline
git cat-file -e "$TARGET^{commit}" 2>/dev/null || fail not_found
git merge-base --is-ancestor "$TARGET" "refs/remotes/$REMOTE/$BRANCH" || fail not_on_branch
git merge-base --is-ancestor HEAD "$TARGET" || fail diverged
[[ -z "$(git status --porcelain --untracked-files=no)" ]] || fail local_changes
# A local main with commits of its own would lose them: leave it to a person.
if git show-ref --verify --quiet "refs/heads/$BRANCH"; then
  git merge-base --is-ancestor "refs/heads/$BRANCH" "$TARGET" || fail diverged
fi

report installing
git checkout --quiet -B "$BRANCH" "$TARGET" || fail git
git branch --quiet --set-upstream-to="$REMOTE/$BRANCH" "$BRANCH" 2>/dev/null || true
if scripts/pi/bmo.sh update; then
  report done
  exit 0
fi

# The new version did not come up: back to the one that worked.
report reverting
if git checkout --quiet -B "$BRANCH" "$FROM" && scripts/pi/bmo.sh update; then
  fail update_failed
fi
fail revert_failed
