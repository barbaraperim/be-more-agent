#!/usr/bin/env bash
# BMO's screen: Chromium full screen on the Pi's display. Started at login by labwc's
# autostart (scripts/pi/install.sh); managed with scripts/pi/bmo.sh (docs/production.md).
#
# One loop per session (a lock), which owns its Chromium:
#   - waits up to 3 s for the backend (longer showed the desktop meanwhile); if it is not up
#     by then, opens kiosk-start.html, which keeps trying (1 s growing to 10 s, forever) and
#     opens BMO's screen once it answers
#   - reopens Chromium when it closes or crashes (2 s, growing to 30 s while it keeps failing)
#   - watchdog: the backend answers but no screen has been connected for 60 s (Chromium stuck
#     on an error page, say): Chromium is reopened
#   - switches in ~/.config/bmo, checked every 5 s: kiosk-off (Chromium closed, the desktop
#     shows) and maintenance (the "em manutenção" page), set by scripts/pi/bmo.sh
#   - logs to the journal: journalctl -t bmo-kiosk
#
# Microphone, camera and sound without a click: by the Chromium policy installed by
# install.sh --admin, only for BMO's address. Without it (not installed yet), the older broad
# flags. Chromium's sandbox is never turned off.
#
#   deploy/pi/kiosk.sh --print    prints the Chromium command, starts nothing
set -uo pipefail

ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
PORT="${BMO_PORT:-8000}"
URL="${BMO_KIOSK_URL:-http://127.0.0.1:$PORT/?kiosk}"
BASE="${URL%%[?#]*}"
HEALTH="${BASE%/}/api/health"
PROFILE="${BMO_KIOSK_PROFILE:-$HOME/.config/bmo-kiosk}"
CONF="$HOME/.config/bmo"
OFF_FLAG="$CONF/kiosk-off"
MAINT_FLAG="$CONF/maintenance"
POLICY="${BMO_CHROMIUM_POLICY:-/etc/chromium/policies/managed/bmo-kiosk.json}"
START_PAGE="$ROOT/deploy/pi/kiosk-start.html"
WAIT_S="${BMO_KIOSK_WAIT_S:-3}"
WATCHDOG_S="${BMO_KIOSK_WATCHDOG_S:-60}" # 0: no watchdog
TICK_S="${BMO_KIOSK_TICK_S:-5}"
PRINT=false
case "${1:-}" in
  "") ;;
  --print) PRINT=true ;;
  *) echo "usage: $0 [--print]" >&2; exit 2 ;;
esac

log() { printf 'kiosk: %s\n' "$*"; }

# --- the display -------------------------------------------------------------------------
# labwc (Wayland) sets WAYLAND_DISPLAY for its autostart; an X11 session sets DISPLAY.
# Started from elsewhere (bmo.sh over SSH), use the session's own sockets.
RUNTIME="${XDG_RUNTIME_DIR:-/run/user/$(id -u)}"
if [[ -z "${WAYLAND_DISPLAY:-}" && -z "${DISPLAY:-}" ]]; then
  for sock in "$RUNTIME"/wayland-[0-9]; do
    [[ -S "$sock" ]] && { export WAYLAND_DISPLAY="${sock##*/}" XDG_RUNTIME_DIR="$RUNTIME"; break; }
  done
fi
if [[ -z "${DBUS_SESSION_BUS_ADDRESS:-}" && -S "$RUNTIME/bus" ]]; then
  export DBUS_SESSION_BUS_ADDRESS="unix:path=$RUNTIME/bus"
fi
PLATFORM=""
SESSION="none"
if [[ -n "${WAYLAND_DISPLAY:-}" ]]; then
  PLATFORM="--ozone-platform=wayland"
  SESSION="Wayland ($WAYLAND_DISPLAY$(pgrep -x labwc >/dev/null 2>&1 && echo ", labwc"))"
elif [[ -n "${DISPLAY:-}" ]]; then
  PLATFORM="--ozone-platform=x11"
  SESSION="X11 ($DISPLAY)"
fi

BROWSER="$(command -v chromium || command -v chromium-browser || true)"

FLAGS=(
  --kiosk
  # The Wayland app id: labwc hides the pointer when this window opens (backend/app/device/labwc.py).
  --class=bmo-kiosk
  --user-data-dir="$PROFILE"
  --noerrdialogs --no-first-run --no-default-browser-check
  --disable-session-crashed-bubble --disable-features=Translate,MediaRouter
  --password-store=basic --check-for-update-interval=31536000
  --overscroll-history-navigation=0 --disable-pinch
)
[[ -n "$PLATFORM" ]] && FLAGS+=("$PLATFORM")
if [[ -r "$POLICY" ]]; then
  PERMISSIONS="política do Chromium ($POLICY): microfone, câmera e som só para $BASE"
else
  # Fallback until install.sh --admin installs the policy: BMO must still hear and speak.
  FLAGS+=(--autoplay-policy=no-user-gesture-required --use-fake-ui-for-media-stream)
  PERMISSIONS="flags amplas (sem $POLICY: rode scripts/pi/install.sh --admin)"
fi

urlencode() {
  python3 -c 'import sys, urllib.parse; print(urllib.parse.quote(sys.argv[1], safe=sys.argv[2]))' \
    "$1" "${2:-}" 2>/dev/null || printf '%s' "$1"
}
start_page() { printf 'file://%s?%s' "$(urlencode "$START_PAGE" /)" "$1"; }

if $PRINT; then
  printf '# session: %s\n# permissions: %s\n' "$SESSION" "$PERMISSIONS"
  printf '%q ' "${BROWSER:-chromium}" "${FLAGS[@]}" "$URL"
  echo
  exit 0
fi

# --- one loop per session ----------------------------------------------------------------
if [[ -z "$BROWSER" ]]; then
  echo "kiosk: Chromium not found (sudo apt install chromium)" >&2
  exit 1
fi
if [[ -z "$PLATFORM" ]]; then
  echo "kiosk: no display (WAYLAND_DISPLAY and DISPLAY unset): start it from the desktop session" >&2
  exit 1
fi
mkdir -p "$CONF" "$PROFILE"
if command -v flock >/dev/null; then
  exec 9>"$RUNTIME/bmo-kiosk.lock" || exec 9>"/tmp/bmo-kiosk-$(id -u).lock"
  if ! flock -n 9; then
    echo "kiosk: already running in this session" >&2
    exit 0
  fi
fi
# Only this shell holds the lock: the slow children get it closed (9>&-). Otherwise a sleep, the
# journal pipe or Chromium outliving a killed loop kept it, and the next start said "already
# running" (seen on the Pi with bmo.sh kiosk restart).
nap() { sleep "$1" 9>&-; }
# Everything below (and Chromium's own output) to the journal, which rotates by itself.
trap '' PIPE
if command -v systemd-cat >/dev/null; then
  exec > >(exec systemd-cat -t bmo-kiosk 9>&-) 2>&1
fi
log "sessão $SESSION, $PERMISSIONS"

mode() {
  if [[ -e "$OFF_FLAG" ]]; then echo off
  elif [[ -e "$MAINT_FLAG" ]]; then echo maintenance
  else echo app
  fi
}
health() { curl -fsS --max-time 2 "$HEALTH" 2>/dev/null 9>&-; }
wait_health() {
  local i
  for ((i = 0; i < $1; i++)); do
    health >/dev/null && return 0
    nap 1
  done
  health >/dev/null
}
# Screens connected to the backend; empty when it does not answer.
screens() { health | grep -oE '"clients": *[0-9]+' | grep -oE '[0-9]+$'; }
profile_pids() { pgrep -f -- "--user-data-dir=$PROFILE( |$)"; }

stop_browser() {
  local pid=$1 i
  kill -TERM "$pid" 2>/dev/null
  for ((i = 0; i < 10; i++)); do
    kill -0 "$pid" 2>/dev/null || return 0
    nap 0.5
  done
  kill -KILL "$pid" 2>/dev/null
}

prepare_profile() {
  # This loop holds the lock: a Chromium on this profile is a leftover of an earlier one.
  local pid
  for pid in $(profile_pids); do stop_browser "$pid"; done
  # A stale profile lock (power cut, host renamed) makes Chromium ask "in use by another
  # computer?", which nobody can answer.
  rm -f "$PROFILE/SingletonLock" "$PROFILE/SingletonSocket" "$PROFILE/SingletonCookie"
  # The last session never "crashed": no restore bubble after a power cut.
  local prefs="$PROFILE/Default/Preferences"
  [[ -f "$prefs" ]] &&
    sed -i 's/"exited_cleanly":false/"exited_cleanly":true/; s/"exit_type":"[^"]*"/"exit_type":"Normal"/' "$prefs"
  return 0
}

# Until Chromium exits; closes it when the mode changes or the screen never connects.
REASON=""
watch_browser() {
  local pid=$1 m=$2 lonely=0 n
  REASON=""
  while kill -0 "$pid" 2>/dev/null; do
    nap "$TICK_S"
    kill -0 "$pid" 2>/dev/null || return 0
    if [[ "$(mode)" != "$m" ]]; then
      REASON="modo $(mode)"
      stop_browser "$pid"
      return 0
    fi
    [[ "$m" == app && "$WATCHDOG_S" -gt 0 ]] || continue
    n="$(screens)"
    if [[ "$n" == 0 ]]; then lonely=$((lonely + TICK_S)); else lonely=0; fi
    if ((lonely >= WATCHDOG_S)); then
      REASON="backend no ar, mas nenhuma tela conectada há ${lonely}s"
      stop_browser "$pid"
      return 0
    fi
  done
}

fails=0
last=""
while true; do
  m="$(mode)"
  if [[ "$m" == off ]]; then
    [[ "$last" == off ]] || log "desligado ($OFF_FLAG): esperando 'scripts/pi/bmo.sh kiosk on'"
    last=off
    nap "$TICK_S"
    continue
  fi
  if [[ "$m" == maintenance ]]; then
    target="$(start_page mode=maintenance)"
  elif wait_health "$WAIT_S"; then
    target="$URL"
  else
    log "backend sem resposta em ${WAIT_S}s: página de espera (ela abre o BMO quando ele responder)"
    target="$(start_page "app=$(urlencode "$URL")")"
  fi
  prepare_profile
  log "abrindo ($m): $target"
  started=$SECONDS
  "$BROWSER" "${FLAGS[@]}" "$target" 9>&- &
  pid=$!
  watch_browser "$pid" "$m"
  wait "$pid"
  code=$?
  ran=$((SECONDS - started))
  last="$m"
  if [[ -n "$REASON" ]]; then
    log "Chromium fechado: $REASON"
    delay=1
  else
    if ((ran >= 60)); then fails=0; else fails=$((fails + 1)); fi
    delay=$((fails <= 1 ? 2 : fails >= 5 ? 30 : 2 ** fails))
    log "Chromium saiu (código $code, depois de ${ran}s); reabrindo em ${delay}s"
  fi
  nap "$delay"
done
