#!/usr/bin/env bash
# Turn a Raspberry Pi (Raspberry Pi OS with desktop, 64-bit) into BMO. Run ON the Pi, from
# the checkout, as the desktop user (not root):
#
#   ./scripts/pi/install.sh            # first install, or a full re-install (safe to repeat)
#   ./scripts/pi/install.sh --update   # after deploy.sh: no apt, no kiosk, never sudo
#   ./scripts/pi/install.sh --admin    # only the system permissions (polkit, Chromium policy,
#                                      # linger, groups)
#
# Day to day, scripts/pi/bmo.sh wraps it (install, update, admin) next to status, logs,
# kiosk, maintenance and rollback (docs/production.md).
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
#   6. kiosk: Chromium full screen at login (labwc autostart), screen blanking off, and BMO's
#      face as the desktop wallpaper behind it, without icons
#   7. checks: the backend answers, the screen is built, then the diagnostics
#
# Never changes or deletes what is in data/ (saves, photos, memories), the Spotify and YouTube
# logins or the API keys; it only makes data/ private to this user (modes). A system
# or desktop file it changes is backed up first (<file>.bak-<date>). Never runs git.
# Ends with a summary; exits 1 if something BMO cannot work without failed. A successful run
# is noted in ~/.local/state/bmo/deployments.log (what scripts/pi/bmo.sh rollback goes back to).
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
# The kiosk's microphone, camera and sound without a click, only for BMO's own address
# (deploy/pi/chromium-policy.json), instead of kiosk.sh's broad flags. Machine-wide, but it
# names nothing else: any other site in any profile still asks as usual. Chromium reads every
# file in managed/, so a backup goes to the folder above it.
POLICY_DIR=/etc/chromium/policies/managed
POLICY="$POLICY_DIR/bmo-kiosk.json"
POLICY_STAMP="$STAMP_DIR/chromium-policy.sha256"
policy_text() { sed "s#@PORT@#$PORT#g" "$ROOT/deploy/pi/chromium-policy.json"; }
policy_hash() { policy_text | sha256sum | cut -d' ' -f1; }
STAMP_NOW="$(date +%Y%m%d-%H%M%S)"
# Copy a system file aside before replacing it with different content (sudo: it may not be
# readable). $1 the file, $2 where the copy goes, stdin the new content.
backup_system_file() {
  local new
  new="$(cat)"
  sudo test -f "$1" || return 0
  printf '%s\n' "$new" | sudo cmp -s - "$1" && return 0
  sudo cp -p "$1" "$2" && echo "backup: $1 -> $2"
}
admin_setup() {
  if rule_text | backup_system_file "$RULE" "$RULE.bak-$STAMP_NOW" &&
    rule_text | sudo tee "$RULE.tmp" >/dev/null && sudo chmod 644 "$RULE.tmp" && sudo mv "$RULE.tmp" "$RULE"; then
    mkdir -p "$STAMP_DIR" && rule_hash >"$RULE_STAMP"
    ok "polkit: Wi-Fi e desligar permitidos só para $USER"
  else
    optional "regra do polkit não instalada: Wi-Fi e desligar pela tela podem ser recusados"
  fi
  if sudo install -d -m 755 "$POLICY_DIR" &&
    policy_text | backup_system_file "$POLICY" "${POLICY_DIR%/*}/bmo-kiosk.json.bak-$STAMP_NOW" &&
    policy_text | sudo tee "$POLICY.tmp" >/dev/null && sudo chmod 644 "$POLICY.tmp" && sudo mv "$POLICY.tmp" "$POLICY"; then
    mkdir -p "$STAMP_DIR" && policy_hash >"$POLICY_STAMP"
    ok "Chromium: microfone, câmera e som liberados só para a tela do BMO (127.0.0.1:$PORT)"
  else
    optional "política do Chromium não instalada: o kiosk usa as flags amplas de antes"
  fi
  sudo loginctl enable-linger "$USER" || optional "linger não ligado: BMO só inicia depois do login"
  # The gpio group gives /dev/gpiochip* access without root (Pi OS adds the first user).
  # One group at a time: a system without one of them still gets the other.
  local group added=()
  for group in gpio video; do
    getent group "$group" >/dev/null || continue
    id -nG "$USER" | grep -qw "$group" && continue
    sudo usermod -aG "$group" "$USER" && added+=("$group")
  done
  [[ ${#added[@]} -eq 0 ]] || optional "$USER entrou nos grupos ${added[*]}: reinicie uma vez"
}
# What the system part still needs (printed, one per line), checked without sudo.
admin_needed() {
  [[ "$(cat "$RULE_STAMP" 2>/dev/null)" == "$(rule_hash)" ]] || echo "regra do polkit nova ou não instalada"
  [[ "$(cat "$POLICY_STAMP" 2>/dev/null)" == "$(policy_hash)" ]] || echo "política do Chromium nova ou não instalada"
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

# The desktop session's Wayland display, for commands run from SSH as well as from a terminal.
in_session() {
  XDG_RUNTIME_DIR="${XDG_RUNTIME_DIR:-/run/user/$(id -u)}" WAYLAND_DISPLAY="${WAYLAND_DISPLAY:-wayland-0}" "$@"
}
# The screens pcmanfm keeps one desktop file for: the ones labwc reports now, and the Pi 5's
# usual outputs (the session may not be up yet, or the screen may change later).
desktop_outputs() {
  in_session wlr-randr 2>/dev/null | grep -o '^[^[:blank:]]\+' || true
  printf '%s\n' DSI-1 DSI-2 HDMI-A-1 HDMI-A-2
}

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
# Node from nvm is only on the PATH of interactive shells (~/.bashrc): load it here too.
if ! command -v node >/dev/null && [[ -s "${NVM_DIR:-$HOME/.nvm}/nvm.sh" ]]; then
  set +u
  # shellcheck disable=SC1091
  . "${NVM_DIR:-$HOME/.nvm}/nvm.sh" >/dev/null 2>&1 || true
  set -u
fi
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
# data/ (saves, photos, memories, conversation history, the Spotify and YouTube logins): this
# user only. Modes only, never contents. What the service writes is already private (UMask=0077);
# this closes files from before, or copied in by hand.
if [[ -d data ]] && [[ -n "$(find data -perm /077 -print -quit 2>/dev/null)" ]]; then
  if find data -perm /077 -exec chmod go-rwx {} + 2>/dev/null; then
    ok "data/: agora só $USER lê (mudaram só as permissões)"
  else
    optional "data/: não consegui fechar as permissões (chmod -R go-rwx data)"
  fi
fi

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

# --- 5b. Spotify on BMO's screen ---------------------------------------------------------
# Spotify plays in the kiosk itself (the Web Playback SDK, docs/spotify.md §2): nothing to
# install, Chromium downloads Widevine by itself once online. The old go-librespot receiver
# is removed: Spotify refuses it the audio keys (devices of its kind are being phased out),
# and its folder holds the paired account's credentials.
say "5b Spotify na tela do BMO"
if [[ -f "$UNIT_DIR/bmo-librespot.service" || -e "$HOME/.local/bin/go-librespot" || -d "$HOME/.config/go-librespot" ]]; then
  systemctl --user disable --now bmo-librespot.service >/dev/null 2>&1 || true
  rm -f "$UNIT_DIR/bmo-librespot.service" "$HOME/.local/bin/go-librespot"
  rm -rf "$HOME/.config/go-librespot"
  systemctl --user daemon-reload || true
  ok "receptor go-librespot antigo removido (o Spotify não toca mais nele)"
fi
ok "Spotify toca na própria tela (conecte pelo QR code: 'BMO, conecta o Spotify')"

# --- 6. kiosk -----------------------------------------------------------------------------
if $UPDATE; then
  say "6/7 kiosk (skipped: --update)"
else
  say "6/7 kiosk"
  # Added to the user's labwc autostart (run in addition to the system's: Raspberry Pi OS
  # starts labwc with --merge-config). The file is backed up before the line is added.
  AUTOSTART="$HOME/.config/labwc/autostart"
  mkdir -p "$(dirname "$AUTOSTART")"
  if ! grep -qsF "$ROOT/deploy/pi/kiosk.sh" "$AUTOSTART"; then
    [[ -s "$AUTOSTART" ]] && cp -p "$AUTOSTART" "$AUTOSTART.bak-$STAMP_NOW"
    echo "$ROOT/deploy/pi/kiosk.sh &" >>"$AUTOSTART"
  fi
  # No pointer over BMO's face from the start: a labwc window rule for the kiosk window (only
  # BMO's block is added to the user's rc.xml, with a backup; see backend/app/device/labwc.py).
  "$SYS_PY" backend/app/device/labwc.py add "$HOME/.config/labwc/rc.xml" ||
    optional "cursor: o rc.xml do labwc tem um formato inesperado; o cursor só some no primeiro toque"
  # The desktop behind the kiosk (seen at boot and while the kiosk is off): BMO's face as the
  # wallpaper, no icons. Only BMO's keys change in pcmanfm's per-screen files, with backups
  # (backend/app/device/desktop.py); a running desktop picks them up at once.
  WALLPAPER="$HOME/.local/share/bmo/wallpaper.png"
  mkdir -p "$(dirname "$WALLPAPER")"
  cp "$ROOT/deploy/pi/wallpaper.png" "$WALLPAPER"
  if "$SYS_PY" backend/app/device/desktop.py apply "$HOME/.config/pcmanfm/default" "$WALLPAPER" \
    $(desktop_outputs); then
    if pgrep -x pcmanfm >/dev/null 2>&1; then
      in_session timeout 5 pcmanfm --reconfigure >/dev/null 2>&1 || true
    fi
  else
    optional "área de trabalho: não deu para pôr o fundo do BMO (o kiosk não muda)"
  fi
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
  journalctl --user-unit=bmo-backend -n 20 --no-pager 2>/dev/null || true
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
# What is running now, for scripts/pi/bmo.sh status and rollback: date, action, the code's
# commit (when this is a git checkout) and the screen's (from its manifest).
HISTORY="$HOME/.local/state/bmo/deployments.log"
mkdir -p "$(dirname "$HISTORY")"
printf '%s\t%s\t%s\t%s\n' "$(date -Iseconds)" "$($UPDATE && echo update || echo install)" \
  "$(git -C "$ROOT" rev-parse --short=12 HEAD 2>/dev/null || echo -)" \
  "$(sed -nE 's/.*"commit": "([^"]+)".*/\1/p' frontend/dist/build-manifest.json 2>/dev/null | head -1)" \
  >>"$HISTORY"
echo
if $UPDATE; then
  echo "BMO atualizado. Logs: scripts/pi/bmo.sh logs -f"
else
  echo "Pronto. Reinicie para abrir o kiosk: sudo reboot"
  echo "Logs: scripts/pi/bmo.sh logs -f"
fi
