#!/usr/bin/env bash
# Turn a Raspberry Pi (Raspberry Pi OS with desktop, 64-bit) into BMO. Run ON the Pi, from
# the checkout, as the desktop user (not root):
#
#   ./scripts/pi/install.sh            # first install, or a full re-install (safe to repeat)
#   ./scripts/pi/install.sh --update   # after deploy.sh: no apt, no kiosk, never sudo
#   ./scripts/pi/install.sh --admin    # only the system permissions (polkit, linger, groups)
#
# --update never asks for sudo and never changes system permissions or the kiosk. When the
# system part is out of date (a new polkit rule, linger off, a missing group) it says so and
# points at --admin.
#
# What it does, in order (docs/raspberry-pi.md §3):
#   1. apt packages: Python venv, gpiozero/lgpio, Picamera2, Chromium, audio tools
#   2. backend venv: kept if it already sees the system packages with the same Python;
#      rebuilt otherwise (the old one is moved aside until the new one works)
#   3. the screen: frontend/dist (built here if Node >= 22 exists, else brought by deploy.sh),
#      checked against its build-manifest.json (complete, same protocol as the backend)
#   4. .env: created, or migrated (missing keys added, dev defaults switched to device values,
#      personal values kept, a backup first). See backend/app/device/envmigrate.py.
#   5. systemd user service bmo-backend + linger (starts at boot, no login needed)
#   6. kiosk: Chromium full screen at login (labwc autostart), screen blanking off
#   7. checks: the backend answers, the screen is built, then the diagnostics
#
# Never touches data/ (saves, photos, memories), the Spotify tokens or the API keys.
# Ends with a summary; exits 1 if something BMO cannot work without failed.
set -uo pipefail

ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
cd "$ROOT"
UPDATE=false
ADMIN_ONLY=false
case "${1:-}" in
  "") ;;
  --update) UPDATE=true ;;
  --admin) ADMIN_ONLY=true ;;
  *) echo "usage: $0 [--update|--admin]" >&2; exit 2 ;;
esac
PORT="${BMO_PORT:-8000}"

say() { printf '\n\033[1;36m== %s\033[0m\n' "$*"; }
warn() { printf '\033[1;33m!! %s\033[0m\n' "$*" >&2; }
# The summary: critical parts (BMO does not work without them) and optional ones.
SUMMARY=()
CRITICAL_FAILED=false
ok() { SUMMARY+=("  ✔ $1"); }
optional() { SUMMARY+=("  ! $1"); }
critical() { SUMMARY+=("  ✘ $1"); CRITICAL_FAILED=true; }

if $UPDATE; then
  # A safety net: nothing in an update may ask for a password or change the system.
  sudo() { echo "BUG: sudo during --update ($*)" >&2; critical "o --update tentou usar sudo ($1)"; return 1; }
fi

# --- system permissions (first install and --admin only) ----------------------------------
# Wi-Fi and power from BMO's screen, without root or sudo: a polkit rule for this user only,
# for exactly the NetworkManager and logind actions it needs (deploy/pi/50-bmo.rules). The
# hash of the installed rule is kept in a user file, so --update can tell (without sudo:
# /etc/polkit-1/rules.d is not readable) whether the rule in the code changed.
RULE=/etc/polkit-1/rules.d/50-bmo.rules
STAMP_DIR="$HOME/.config/bmo"
RULE_STAMP="$STAMP_DIR/polkit-rule.sha256"
rule_text() { sed "s#@USER@#$USER#g" "$ROOT/deploy/pi/50-bmo.rules"; }
rule_hash() { rule_text | sha256sum | cut -d' ' -f1; }
admin_setup() {
  if rule_text | sudo tee "$RULE.tmp" >/dev/null && sudo chmod 644 "$RULE.tmp" && sudo mv "$RULE.tmp" "$RULE"; then
    mkdir -p "$STAMP_DIR" && rule_hash >"$RULE_STAMP"
    ok "polkit: Wi-Fi e desligar permitidos só para $USER"
  else
    optional "regra do polkit não instalada: Wi-Fi e desligar pela tela podem ser recusados"
  fi
  sudo loginctl enable-linger "$USER" || optional "linger não ligado: BMO só inicia depois do login"
  # The gpio group gives /dev/gpiochip* access without root (Pi OS adds the first user).
  if ! id -nG "$USER" | grep -qw gpio; then
    sudo usermod -aG gpio,video "$USER" && optional "$USER entrou nos grupos gpio,video: reinicie uma vez"
  fi
}
# What the system part still needs (printed, one per line), checked without sudo.
admin_needed() {
  [[ "$(cat "$RULE_STAMP" 2>/dev/null)" == "$(rule_hash)" ]] || echo "regra do polkit nova ou não instalada"
  [[ "$(loginctl show-user "$USER" -p Linger --value 2>/dev/null)" == "yes" ]] || echo "linger desligado"
  id -nG "$USER" | grep -qw gpio || echo "fora do grupo gpio"
}

if [[ $EUID -eq 0 ]]; then
  echo "Run as the desktop user (sudo is used where needed), not as root." >&2
  exit 1
fi
if $ADMIN_ONLY; then
  say "system permissions (--admin: asks for the sudo password)"
  admin_setup
  printf '%s\n' "${SUMMARY[@]}"
  exit 0
fi
MODEL="$(tr -d '\0' </proc/device-tree/model 2>/dev/null || true)"
if [[ "$MODEL" != *"Raspberry Pi"* ]]; then
  warn "This does not look like a Raspberry Pi ($MODEL). Continuing anyway."
fi

# --- 1. apt -------------------------------------------------------------------------------
if $UPDATE; then
  say "1/7 apt packages (skipped: --update)"
else
  say "1/7 apt packages"
  BROWSER_PKG=chromium
  if ! apt-cache show chromium >/dev/null 2>&1; then BROWSER_PKG=chromium-browser; fi
  if sudo apt-get update -qq && sudo apt-get install -y --no-install-recommends \
    python3-venv python3-pip python3-gpiozero python3-lgpio python3-picamera2 python3-numpy \
    "$BROWSER_PKG" alsa-utils curl rsync network-manager; then
    ok "pacotes do sistema"
  else
    critical "apt-get falhou (sem internet? rode de novo)"
  fi
fi

# --- 2. venv ------------------------------------------------------------------------------
say "2/7 backend venv"
VENV=backend/.venv
SYS_PY="$(command -v python3)"
py_version() { "$1" -c 'import sys; print("%d.%d" % sys.version_info[:2])' 2>/dev/null; }
# Why a venv may be unusable: printed, empty when fine.
venv_problem() {
  local py="$VENV/bin/python"
  [[ -x "$py" ]] || { echo "não existe"; return; }
  [[ "$(py_version "$py")" == "$(py_version "$SYS_PY")" ]] ||
    { echo "Python $(py_version "$py") ≠ sistema $(py_version "$SYS_PY")"; return; }
  grep -qiE '^include-system-site-packages *= *true' "$VENV/pyvenv.cfg" 2>/dev/null ||
    { echo "criada sem --system-site-packages"; return; }
  # The apt packages must be visible (only checked where apt installed them).
  for mod in gpiozero lgpio picamera2; do
    if "$SYS_PY" -c "import importlib.util,sys; sys.exit(importlib.util.find_spec('$mod') is None)" 2>/dev/null &&
      ! "$py" -c "import importlib.util,sys; sys.exit(importlib.util.find_spec('$mod') is None)" 2>/dev/null; then
      echo "não enxerga $mod do sistema"; return
    fi
  done
}
venv_ok() { [[ -z "$(venv_problem)" ]]; }

PROBLEM="$(venv_problem)"
OLD_VENV=""
if [[ -n "$PROBLEM" && -d "$VENV" ]]; then
  OLD_VENV="$VENV.old-$(date +%Y%m%d-%H%M%S)"
  warn "venv incompatível ($PROBLEM): reconstruindo (a antiga fica em $OLD_VENV até a nova funcionar)"
  mv "$VENV" "$OLD_VENV"
fi
if [[ ! -x "$VENV/bin/python" ]]; then
  "$SYS_PY" -m venv --system-site-packages "$VENV"
fi
if "$VENV/bin/pip" install -q --upgrade pip && "$VENV/bin/pip" install -q -e "backend[gemini]" &&
  "$VENV/bin/python" -c 'import app.main' && venv_ok; then
  ok "venv do backend (Python $(py_version "$VENV/bin/python"), pacotes do sistema visíveis)"
  [[ -n "$OLD_VENV" ]] && rm -rf "$OLD_VENV"
else
  if [[ -n "$OLD_VENV" ]]; then
    warn "a venv nova não funcionou: voltando para a antiga"
    rm -rf "$VENV"
    mv "$OLD_VENV" "$VENV"
  fi
  critical "venv do backend: $(venv_problem || true) (pip install falhou? veja acima)"
fi

# BMO's voice effect (the "voice" extra: numpy + pyworld). Optional: without it Piper speaks
# with its own voice. numpy comes from apt (python3-numpy, seen through the system packages);
# pyworld has no guaranteed wheel for the Pi's Python, so: a wheel if PyPI has one, else a
# source build only if a compiler and the Python headers are here. Never fatal.
voice_effect() {
  local py="$VENV/bin/python" pip="$VENV/bin/pip"
  "$py" -c 'import numpy, pyworld' 2>/dev/null && { ok "efeito de voz do BMO (pyworld)"; return; }
  if "$pip" install -q --only-binary=pyworld "pyworld>=0.3.4" "setuptools<81" 2>/dev/null ||
    { command -v cc >/dev/null &&
      [[ -f "$("$py" -c 'import sysconfig; print(sysconfig.get_paths()["include"])')/Python.h" ]] &&
      "$pip" install -q "pyworld>=0.3.4" "setuptools<81"; }; then
    if "$py" -c 'import numpy, pyworld' 2>/dev/null; then
      ok "efeito de voz do BMO (pyworld)"
      return
    fi
  fi
  optional "efeito de voz do BMO indisponível: o Piper fala com a voz original (para compilar: sudo apt install build-essential python3-dev, depois rode de novo)"
}
if [[ "${BMO_SKIP_VOICE_EFFECT:-0}" == 1 ]]; then
  optional "efeito de voz do BMO pulado (BMO_SKIP_VOICE_EFFECT=1)"
elif venv_ok; then
  voice_effect
fi

# --- 3. screen ----------------------------------------------------------------------------
say "3/7 the screen (frontend/dist)"
NODE_MAJOR="$(node -v 2>/dev/null | sed -E 's/^v([0-9]+).*/\1/' || echo 0)"
BUILD_FAILED=false
if [[ "${NODE_MAJOR:-0}" -ge 22 ]]; then
  ./scripts/fetch-wakeword-models.sh || optional "modelos de wake word/VAD não baixados"
  # Built into dist.new and swapped in only when complete: a failure leaves the old one.
  if ! (cd frontend && npm ci --no-audit --no-fund) || ! ./scripts/pi/build-frontend.sh; then
    BUILD_FAILED=true
  fi
elif [[ -f frontend/dist/index.html ]]; then
  echo "Using the frontend/dist that is already here (built by deploy.sh)."
fi
# Valid: index.html, every file in build-manifest.json with its size and SHA-256, and the
# same protocol version as this backend.
DIST_PROBLEMS="$("$SYS_PY" backend/app/device/build.py verify frontend/dist 2>&1)"
DIST_STATUS=$?
if $BUILD_FAILED; then
  # Never hidden behind an old build: the screen would not match this code.
  critical "o build da tela falhou (veja acima); frontend/dist ficou como estava e não corresponde a este código"
elif [[ $DIST_STATUS -eq 0 ]]; then
  ok "tela compilada (frontend/dist, $(sed -nE 's/.*"commit": "([^"]+)".*/commit \1/p' frontend/dist/build-manifest.json))"
else
  printf '%s\n' "$DIST_PROBLEMS" >&2
  critical "tela ausente, incompleta ou de outra versão: no computador de desenvolvimento rode PI=<user>@<host> ./scripts/pi/deploy.sh"
fi
[[ -f frontend/dist/models/wakeword/silero_vad.onnx ]] ||
  optional "Silero VAD ausente: o fim da fala usa o detector de volume"

# --- 4. .env ------------------------------------------------------------------------------
say "4/7 .env"
CAMERA=screen
if command -v rpicam-hello >/dev/null && rpicam-hello --list-cameras 2>/dev/null | grep -q '^[0-9] :'; then
  CAMERA=picamera2
fi
"$SYS_PY" backend/app/device/envmigrate.py .env --example .env.example --camera "$CAMERA"
case $? in
  0) ok ".env (modo dispositivo, câmera: $CAMERA)" ;;
  3) optional ".env: alguns valores pessoais foram mantidos e precisam de atenção (veja '!' acima)" ;;
  *) critical ".env: a migração falhou (nada foi alterado)" ;;
esac
grep -qE '^(GROQ_API_KEY|GEMINI_API_KEY)=.+' .env 2>/dev/null ||
  optional "sem GROQ_API_KEY/GEMINI_API_KEY no .env: BMO conversa só no modo local"

# --- 5. systemd ---------------------------------------------------------------------------
say "5/7 systemd user service"
UNIT_DIR="$HOME/.config/systemd/user"
mkdir -p "$UNIT_DIR"
sed "s#@REPO@#$ROOT#g" deploy/pi/bmo-backend.service >"$UNIT_DIR/bmo-backend.service" ||
  critical "não consegui escrever o serviço systemd em $UNIT_DIR"
systemctl --user daemon-reload
systemctl --user enable bmo-backend.service >/dev/null 2>&1 || critical "systemctl enable bmo-backend falhou"
if $UPDATE; then
  NEEDED="$(admin_needed)"
  if [[ -n "$NEEDED" ]]; then
    optional "precisa de administrador ($(echo "$NEEDED" | paste -sd ';' | sed 's/;/; /g')): rode ./scripts/pi/install.sh --admin no Pi"
  else
    ok "permissões do sistema em dia (polkit, linger, grupos)"
  fi
else
  admin_setup
fi
systemctl --user restart bmo-backend.service || true

# --- 5b. Spotify Connect receiver (go-librespot) ---------------------------------------
say "5b Spotify Connect receiver (go-librespot)"
LIBRESPOT_VERSION="${LIBRESPOT_VERSION:-v0.10.8}"
LIBRESPOT_BIN="$HOME/.local/bin/go-librespot"
LIBRESPOT_DIR="$HOME/.config/go-librespot"
case "$(uname -m)" in
  aarch64) LIBRESPOT_ASSET=go-librespot_linux_arm64.tar.gz ;;
  x86_64) LIBRESPOT_ASSET=go-librespot_linux_x86_64.tar.gz ;;
  *) LIBRESPOT_ASSET="" ;;
esac
if [[ "${BMO_SKIP_LIBRESPOT:-0}" == "1" ]]; then
  optional "receptor Spotify Connect não instalado (BMO_SKIP_LIBRESPOT=1)"
elif [[ -z "$LIBRESPOT_ASSET" ]]; then
  optional "receptor Spotify Connect: arquitetura $(uname -m) sem binário"
else
  mkdir -p "$(dirname "$LIBRESPOT_BIN")" "$LIBRESPOT_DIR"
  STAMP="$LIBRESPOT_DIR/.installed-version"
  if [[ ! -x "$LIBRESPOT_BIN" || "$(cat "$STAMP" 2>/dev/null)" != "$LIBRESPOT_VERSION" ]]; then
    TMP="$(mktemp -d)"
    if curl -fsSL --max-time 120 -o "$TMP/l.tgz" \
      "https://github.com/devgianlu/go-librespot/releases/download/$LIBRESPOT_VERSION/$LIBRESPOT_ASSET" &&
      tar -xzf "$TMP/l.tgz" -C "$TMP" && [[ -f "$TMP/go-librespot" ]]; then
      install -m 755 "$TMP/go-librespot" "$LIBRESPOT_BIN"
      echo "$LIBRESPOT_VERSION" >"$STAMP"
    else
      warn "não consegui baixar o go-librespot $LIBRESPOT_VERSION"
    fi
    rm -rf "$TMP"
  fi
  # The config is copied once: later edits on the Pi are kept.
  [[ -f "$LIBRESPOT_DIR/config.yml" ]] || cp deploy/pi/go-librespot.yml "$LIBRESPOT_DIR/config.yml"
  if [[ -x "$LIBRESPOT_BIN" ]]; then
    cp deploy/pi/bmo-librespot.service "$UNIT_DIR/bmo-librespot.service"
    systemctl --user daemon-reload
    systemctl --user enable bmo-librespot.service >/dev/null 2>&1
    systemctl --user restart bmo-librespot.service || true
    sleep 2
    if systemctl --user is-active --quiet bmo-librespot.service; then
      ok "receptor Spotify Connect 'BMO' ($LIBRESPOT_VERSION): associe pelo app do Spotify no celular"
    else
      optional "receptor Spotify Connect não iniciou (journalctl --user -u bmo-librespot)"
    fi
  else
    optional "receptor Spotify Connect ausente: a música toca em outro aparelho"
  fi
fi

# --- 6. kiosk -----------------------------------------------------------------------------
if $UPDATE; then
  say "6/7 kiosk (skipped: --update)"
else
  say "6/7 kiosk"
  AUTOSTART="$HOME/.config/labwc/autostart"
  mkdir -p "$(dirname "$AUTOSTART")"
  touch "$AUTOSTART"
  grep -qF "$ROOT/deploy/pi/kiosk.sh" "$AUTOSTART" || echo "$ROOT/deploy/pi/kiosk.sh &" >>"$AUTOSTART"
  if command -v raspi-config >/dev/null; then
    sudo raspi-config nonint do_blanking 1 || true   # 1 = screen blanking off
    # Desktop autologin, so the kiosk opens after a power cut (B4 = desktop autologin).
    sudo raspi-config nonint do_boot_behaviour B4 || true
  fi
  if ! grep -qs labwc /etc/xdg/lxsession/LXDE-pi/desktop.conf 2>/dev/null && ! pgrep -x labwc >/dev/null; then
    optional "labwc não detectado: no X11 inicie deploy/pi/kiosk.sh pelo autostart da sessão"
  else
    ok "kiosk (Chromium em tela cheia no login)"
  fi
fi

# --- 7. checks ----------------------------------------------------------------------------
say "7/7 checks"
HEALTHY=false
for _ in $(seq 1 45); do
  if curl -fsS --max-time 2 "http://127.0.0.1:$PORT/api/health" >/dev/null 2>&1; then
    HEALTHY=true
    break
  fi
  # A unit that already gave up will not answer: stop waiting.
  systemctl --user is-failed --quiet bmo-backend.service && break
  sleep 1
done
if $HEALTHY; then
  ok "backend respondendo em :$PORT ($(systemctl --user is-active bmo-backend.service 2>/dev/null))"
else
  critical "o backend não respondeu (estado: $(systemctl --user is-active bmo-backend.service 2>/dev/null))"
  journalctl --user -u bmo-backend -n 20 --no-pager 2>/dev/null || true
fi
if [[ -x "$VENV/bin/python" ]]; then
  (cd backend && .venv/bin/python -m app.device.diagnostics) || optional "os diagnósticos apontaram problemas (✘ acima)"
fi

say "SUMMARY"
printf '%s\n' "${SUMMARY[@]}"
if $CRITICAL_FAILED; then
  echo
  echo "BMO ainda NÃO está pronto: corrija os ✘ e rode este script de novo (é seguro repetir)."
  exit 1
fi
echo
if $UPDATE; then
  echo "BMO atualizado. Logs: journalctl --user -u bmo-backend -f"
else
  echo "Pronto. Reinicie para abrir o kiosk: sudo reboot"
  echo "Logs: journalctl --user -u bmo-backend -f"
fi
