#!/usr/bin/env bash
# Turn a Raspberry Pi (Raspberry Pi OS with desktop, 64-bit) into BMO. Run ON the Pi, from
# the checkout, as the desktop user (not root):
#
#   ./scripts/pi/install.sh
#
# Safe to run again (after a git pull or deploy.sh). What it does, in order:
#   1. apt packages: Python venv, gpiozero/lgpio, Picamera2, Chromium, audio tools
#   2. backend venv (--system-site-packages, so apt's gpiozero and picamera2 are visible)
#   3. the screen: frontend/dist (built here if Node >= 22 exists, else bring it with deploy.sh)
#   4. .env: created from .env.example with the device settings, never overwritten
#   5. systemd user service bmo-backend + linger (starts at boot, no login needed)
#   6. kiosk: Chromium full screen at login (labwc autostart), screen blanking off
#   7. diagnostics
# See docs/raspberry-pi.md.
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
cd "$ROOT"
say() { printf '\n\033[1;36m== %s\033[0m\n' "$*"; }
warn() { printf '\033[1;33m!! %s\033[0m\n' "$*" >&2; }

if [[ $EUID -eq 0 ]]; then
  echo "Run as the desktop user (sudo is used where needed), not as root." >&2
  exit 1
fi
MODEL="$(tr -d '\0' </proc/device-tree/model 2>/dev/null || true)"
if [[ "$MODEL" != *"Raspberry Pi"* ]]; then
  warn "This does not look like a Raspberry Pi ($MODEL). Continuing anyway."
fi

say "1/7 apt packages"
BROWSER_PKG=chromium
if ! apt-cache show chromium >/dev/null 2>&1; then BROWSER_PKG=chromium-browser; fi
sudo apt-get update -qq
sudo apt-get install -y --no-install-recommends \
  python3-venv python3-pip python3-gpiozero python3-lgpio python3-picamera2 \
  "$BROWSER_PKG" alsa-utils curl rsync

say "2/7 backend venv"
if [[ ! -x backend/.venv/bin/python ]]; then
  python3 -m venv --system-site-packages backend/.venv
fi
backend/.venv/bin/pip install -q --upgrade pip
backend/.venv/bin/pip install -q -e "backend[gemini]"

say "3/7 the screen (frontend/dist)"
NODE_MAJOR="$(node -v 2>/dev/null | sed -E 's/^v([0-9]+).*/\1/' || echo 0)"
if [[ "${NODE_MAJOR:-0}" -ge 22 ]]; then
  ./scripts/fetch-wakeword-models.sh
  (cd frontend && npm ci --no-audit --no-fund && npm run build)
elif [[ -f frontend/dist/index.html ]]; then
  echo "Using the frontend/dist that is already here (built by deploy.sh)."
else
  warn "No Node >= 22 and no frontend/dist: on the development computer run"
  warn "  PI=<user>@<host> ./scripts/pi/deploy.sh"
  warn "which builds the screen and copies it here."
fi

say "4/7 .env"
if [[ ! -f .env ]]; then
  cp .env.example .env
  CAMERA=screen
  if command -v rpicam-hello >/dev/null && rpicam-hello --list-cameras 2>/dev/null | grep -q '^[0-9] :'; then
    CAMERA=picamera2
  fi
  set_env() {  # replace KEY=... if present, else append
    if grep -q "^$1=" .env; then sed -i "s#^$1=.*#$1=$2#" .env; else echo "$1=$2" >>.env; fi
  }
  set_env BMO_DEVICE_MODE device
  set_env BMO_HARDWARE gpio
  set_env BMO_CAMERA_SOURCE "$CAMERA"
  chmod 600 .env
  echo "Created .env (camera: $CAMERA). Put the API keys in it (GROQ_API_KEY, GEMINI_API_KEY...)."
else
  echo ".env exists: left as is."
  grep -q '^BMO_HARDWARE=gpio' .env || warn ".env has no BMO_HARDWARE=gpio: the physical buttons stay off."
fi

say "5/7 systemd user service"
UNIT_DIR="$HOME/.config/systemd/user"
mkdir -p "$UNIT_DIR"
sed "s#@REPO@#$ROOT#g" deploy/pi/bmo-backend.service >"$UNIT_DIR/bmo-backend.service"
systemctl --user daemon-reload
systemctl --user enable bmo-backend.service >/dev/null
systemctl --user restart bmo-backend.service
sudo loginctl enable-linger "$USER"
# The gpio group gives /dev/gpiochip* access without root (Pi OS adds the first user).
id -nG "$USER" | grep -qw gpio || { sudo usermod -aG gpio,video "$USER"; warn "Added $USER to gpio,video: reboot once."; }

say "6/7 kiosk"
AUTOSTART="$HOME/.config/labwc/autostart"
mkdir -p "$(dirname "$AUTOSTART")"
LINE="$ROOT/deploy/pi/kiosk.sh &"
touch "$AUTOSTART"
grep -qF "$ROOT/deploy/pi/kiosk.sh" "$AUTOSTART" || echo "$LINE" >>"$AUTOSTART"
if command -v raspi-config >/dev/null; then
  sudo raspi-config nonint do_blanking 1 || true   # 1 = screen blanking off
  # Desktop autologin, so the kiosk opens after a power cut (B4 = desktop autologin).
  sudo raspi-config nonint do_boot_behaviour B4 || true
fi
if ! grep -qs labwc /etc/xdg/lxsession/LXDE-pi/desktop.conf 2>/dev/null && ! pgrep -x labwc >/dev/null; then
  warn "labwc not detected: on X11 (older Pi OS) start deploy/pi/kiosk.sh from your session's autostart instead."
fi

say "7/7 diagnostics"
for _ in $(seq 1 20); do
  curl -fsS --max-time 2 http://127.0.0.1:8000/api/health >/dev/null 2>&1 && break
  sleep 1
done
(cd backend && .venv/bin/python -m app.device.diagnostics) || true

say "Done"
echo "Reboot to start the kiosk: sudo reboot"
echo "Logs: journalctl --user -u bmo-backend -f"
