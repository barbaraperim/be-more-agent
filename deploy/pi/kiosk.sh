#!/usr/bin/env bash
# BMO's screen: Chromium in kiosk mode on the Pi's display (started by labwc's autostart,
# see scripts/pi/install.sh). Waits for the backend, then opens it full screen and reopens it
# if it ever closes.
set -uo pipefail

URL="${BMO_KIOSK_URL:-http://127.0.0.1:8000/}"
HEALTH="${URL%/}/api/health"
PROFILE="$HOME/.config/bmo-kiosk"
BROWSER="$(command -v chromium || command -v chromium-browser || true)"

if [[ -z "$BROWSER" ]]; then
  echo "kiosk: Chromium not found (sudo apt install chromium)" >&2
  exit 1
fi

# The backend starts with the user session; give it up to a minute.
for _ in $(seq 1 60); do
  curl -fsS --max-time 2 "$HEALTH" >/dev/null 2>&1 && break
  sleep 1
done

# Last session never "crashed": no restore bubble after a power cut.
PREFS="$PROFILE/Default/Preferences"
if [[ -f "$PREFS" ]]; then
  sed -i 's/"exited_cleanly":false/"exited_cleanly":true/; s/"exit_type":"[^"]*"/"exit_type":"Normal"/' "$PREFS"
fi

FLAGS=(
  --kiosk "$URL"
  --user-data-dir="$PROFILE"
  --ozone-platform=wayland
  --noerrdialogs --disable-infobars --no-first-run
  --disable-session-crashed-bubble --disable-features=Translate,MediaRouter
  --password-store=basic --check-for-update-interval=31536000
  # BMO talks and rings alarms without a click first.
  --autoplay-policy=no-user-gesture-required
  # The page is on localhost (a secure context): grant the microphone and webcam without a
  # prompt nobody could click. BMO still only listens on push-to-talk / wake word.
  --use-fake-ui-for-media-stream
  --overscroll-history-navigation=0 --disable-pinch
)

while true; do
  "$BROWSER" "${FLAGS[@]}"
  sleep 2
done
