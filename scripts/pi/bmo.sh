#!/usr/bin/env bash
# BMO on the Raspberry Pi, day to day. Run ON the Pi, from the checkout, as the desktop user
# (docs/production.md):
#
#   scripts/pi/bmo.sh status                  backend, health, kiosk, code, last deployments
#   scripts/pi/bmo.sh logs [-f] [kiosk]       the backend's journal (or the kiosk's)
#   scripts/pi/bmo.sh start|stop|restart      the backend now (systemd user service)
#   scripts/pi/bmo.sh enable|disable          BMO at boot, or not: backend and kiosk (also now)
#   scripts/pi/bmo.sh kiosk on|off|restart    Chromium on the screen (off: the desktop shows)
#   scripts/pi/bmo.sh maintenance on|off      "em manutenção" on the screen
#   scripts/pi/bmo.sh update                  after YOU updated the code (git pull/checkout):
#                                             rebuild, migrate, restart (install.sh --update)
#   scripts/pi/bmo.sh rollback [commit] [-y]  back to the previous deployment
#   scripts/pi/bmo.sh install | admin         scripts/pi/install.sh [--admin] (asks for sudo)
#   scripts/pi/bmo.sh uninstall [--admin] [-y]  removes the service and the kiosk's autostart
#   scripts/pi/bmo.sh diag                    diagnostics, as the service sees them
#   scripts/pi/bmo.sh buttons [seconds]       the physical buttons one by one, as the running
#                                             service sees them (read-only, no GPIO opened)
#
# Never runs git pull or touches git credentials (rollback only checks out a commit you
# already have, after asking). Never deletes data/, .env or the code. sudo only in install,
# admin and uninstall --admin. Anything that changes the device refuses to run off a
# Raspberry Pi (BMO_ALLOW_NON_PI=1 forces it, for tests).
set -uo pipefail

ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
cd "$ROOT"
PORT="${BMO_PORT:-8000}"
HEALTH="http://127.0.0.1:$PORT/api/health"
UNIT=bmo-backend.service
UNIT_FILE="$HOME/.config/systemd/user/$UNIT"
CONF="$HOME/.config/bmo"
OFF_FLAG="$CONF/kiosk-off"
MAINT_FLAG="$CONF/maintenance"
PROFILE="$HOME/.config/bmo-kiosk"
AUTOSTART="$HOME/.config/labwc/autostart"
RCXML="$HOME/.config/labwc/rc.xml"
DESKTOP_DIR="$HOME/.config/pcmanfm/default"
WALLPAPER="$HOME/.local/share/bmo/wallpaper.png"
RUNTIME="${XDG_RUNTIME_DIR:-/run/user/$(id -u)}"
START_WAIT_S="${BMO_KIOSK_START_WAIT_S:-6}"
KIOSK="$ROOT/deploy/pi/kiosk.sh"
HISTORY="$HOME/.local/state/bmo/deployments.log"
POLICY="${BMO_CHROMIUM_POLICY:-/etc/chromium/policies/managed/bmo-kiosk.json}"
RULE=/etc/polkit-1/rules.d/50-bmo.rules
STAMP_NOW="$(date +%Y%m%d-%H%M%S)"

say() { printf '\033[1;36m== %s\033[0m\n' "$*"; }
warn() { printf '\033[1;33m!! %s\033[0m\n' "$*" >&2; }
die() { printf '\033[1;31m✘ %s\033[0m\n' "$*" >&2; exit 1; }

usage() { sed -n '2,/^set -uo/{/^set -uo/d;s/^# \{0,1\}//;p}' "$0"; }

is_pi() { { tr -d '\0' </proc/device-tree/model; } 2>/dev/null | grep -q "Raspberry Pi"; }
needs_pi() {
  is_pi || [[ "${BMO_ALLOW_NON_PI:-0}" == 1 ]] ||
    die "isto não parece um Raspberry Pi: '$1' só muda o aparelho no Pi (BMO_ALLOW_NON_PI=1 força)"
}
confirm() {
  $YES && return 0
  local answer
  read -r -p "$1 [s/N] " answer || answer=""
  [[ "$answer" == [sSyY]* ]] || die "nada mudou"
}

health_json() { curl -fsS --max-time 2 "$HEALTH" 2>/dev/null; }
healthy() { health_json >/dev/null; }
wait_healthy() {
  local i
  for ((i = 0; i < ${1:-45}; i++)); do
    healthy && return 0
    systemctl --user is-failed --quiet "$UNIT" 2>/dev/null && return 1
    sleep 1
  done
  return 1
}
browser_pids() { pgrep -f -- "--user-data-dir=$PROFILE( |$)"; }
loop_pids() { pgrep -f -- "bash $KIOSK|^$KIOSK" | grep -vx "$$"; }
manifest_commit() { sed -nE 's/.*"commit": "([^"]+)".*/\1/p' "$1/build-manifest.json" 2>/dev/null | head -1; }
record() {
  mkdir -p "${HISTORY%/*}"
  printf '%s\t%s\t%s\t%s\n' "$(date -Iseconds)" "$1" \
    "$(git rev-parse --short=12 HEAD 2>/dev/null || echo -)" "$(manifest_commit frontend/dist)" \
    >>"$HISTORY"
}

# --- the kiosk -----------------------------------------------------------------------------
# The loop (deploy/pi/kiosk.sh) owns Chromium: closing Chromium makes it reopen with the
# current mode and screen; the switches are files it checks every few seconds.
close_browser() {
  local pids
  pids="$(browser_pids)"
  [[ -n "$pids" ]] && kill $pids 2>/dev/null
  return 0
}
start_loop() {
  local lock i
  # A loop that was just stopped may still be letting go of its lock: wait for it (bounded).
  for lock in "$RUNTIME/bmo-kiosk.lock" "/tmp/bmo-kiosk-$(id -u).lock"; do
    [[ -e "$lock" ]] && flock -w 15 "$lock" true 2>/dev/null
  done
  setsid -f "$KIOSK" </dev/null >/dev/null 2>&1
  for ((i = 0; i < START_WAIT_S; i++)); do
    sleep 1
    [[ -n "$(loop_pids)" ]] && { echo "kiosk iniciado"; return 0; }
  done
  warn "o kiosk não abriu (sem sessão gráfica?): ele abre no próximo login. scripts/pi/bmo.sh logs kiosk"
}
stop_loop() {
  local pids
  pids="$(loop_pids)"
  [[ -n "$pids" ]] && kill $pids 2>/dev/null
  close_browser
}
autostart_has_kiosk() { grep -qsF "$KIOSK" "$AUTOSTART"; }
add_autostart() {
  autostart_has_kiosk && return 0
  mkdir -p "${AUTOSTART%/*}"
  [[ -s "$AUTOSTART" ]] && cp -p "$AUTOSTART" "$AUTOSTART.bak-$STAMP_NOW"
  echo "$KIOSK &" >>"$AUTOSTART"
  echo "kiosk adicionado ao autostart do labwc ($AUTOSTART)"
}
remove_autostart() {
  autostart_has_kiosk || return 0
  cp -p "$AUTOSTART" "$AUTOSTART.bak-$STAMP_NOW"
  grep -vF "$KIOSK" "$AUTOSTART.bak-$STAMP_NOW" >"$AUTOSTART"
  echo "kiosk tirado do autostart do labwc (cópia: $AUTOSTART.bak-$STAMP_NOW)"
}

cmd_kiosk() {
  mkdir -p "$CONF"
  case "${1:-}" in
    on)
      rm -f "$OFF_FLAG"
      if [[ -n "$(loop_pids)" ]]; then echo "kiosk ligado: o Chromium abre em instantes"; else start_loop; fi
      ;;
    off)
      touch "$OFF_FLAG"
      close_browser
      echo "kiosk desligado: a área de trabalho aparece (continua assim depois de reiniciar)."
      echo "Para voltar: scripts/pi/bmo.sh kiosk on"
      ;;
    restart)
      stop_loop
      sleep 1
      start_loop
      ;;
    *) die "uso: bmo.sh kiosk on|off|restart" ;;
  esac
}

cmd_maintenance() {
  mkdir -p "$CONF"
  case "${1:-}" in
    on)
      touch "$MAINT_FLAG"
      close_browser
      echo "manutenção ligada: a tela mostra 'BMO em manutenção' (também depois de reiniciar)."
      echo "O backend pode parar e voltar à vontade (bmo.sh stop/start/logs)."
      echo "Para sair: scripts/pi/bmo.sh maintenance off"
      ;;
    off)
      rm -f "$MAINT_FLAG"
      close_browser
      echo "manutenção desligada: a tela volta para o BMO"
      ;;
    *) die "uso: bmo.sh maintenance on|off" ;;
  esac
}

# --- the backend ---------------------------------------------------------------------------
cmd_service() {
  [[ -f "$UNIT_FILE" ]] || die "serviço não instalado: scripts/pi/bmo.sh install"
  systemctl --user "$1" "$UNIT" || die "systemctl --user $1 $UNIT falhou"
  if [[ "$1" == stop ]]; then
    echo "backend parado (volta sozinho no próximo boot; agora: bmo.sh start)"
  elif wait_healthy 45; then
    echo "backend respondendo em :$PORT"
  else
    warn "o backend não respondeu: scripts/pi/bmo.sh logs"
    return 1
  fi
}

cmd_enable() {
  [[ -f "$UNIT_FILE" ]] || die "serviço não instalado: scripts/pi/bmo.sh install"
  systemctl --user enable --now "$UNIT" || die "systemctl --user enable falhou"
  add_autostart
  cmd_kiosk on
  echo "BMO liga sozinho no boot (backend e kiosk)"
}

cmd_disable() {
  [[ -f "$UNIT_FILE" ]] && systemctl --user disable --now "$UNIT"
  cmd_kiosk off >/dev/null
  echo "BMO não liga mais sozinho: backend parado e desativado, kiosk desligado."
  echo "Nada foi apagado. Para voltar: scripts/pi/bmo.sh enable"
}

# --- status --------------------------------------------------------------------------------
cmd_status() {
  say "backend ($UNIT)"
  if [[ -f "$UNIT_FILE" ]]; then
    echo "  serviço: $(systemctl --user is-active "$UNIT" 2>/dev/null) · no boot: $(systemctl --user is-enabled "$UNIT" 2>/dev/null)"
  else
    echo "  serviço não instalado (scripts/pi/bmo.sh install)"
  fi
  local h
  h="$(health_json)"
  if [[ -n "$h" ]]; then
    printf '%s' "$h" | python3 -c '
import json, sys
d = json.load(sys.stdin)
b = d.get("build") or {}
line = "  saúde: ok · %s · telas conectadas: %s · tela servida: %s" % (
    d.get("env"), d.get("clients"), b.get("commit"))
if not b.get("compatible", True):
    line += " (incompatível: " + "; ".join(b.get("problems") or []) + ")"
print(line)
active, wanted = d.get("hardwareActive"), d.get("hardware")
if active == "gpio":
    print("  botões físicos: GPIO real (bmo.sh buttons testa um por um)")
elif active:
    why = "o GPIO não abriu, veja os avisos" if wanted == "gpio" else "BMO_HARDWARE=" + str(wanted)
    print("  botões físicos: SIMULADOS (" + why + ")")
for w in d.get("warnings") or []:
    print("  ! " + w)
' 2>/dev/null || echo "  saúde: ok"
  else
    echo "  saúde: sem resposta em :$PORT"
  fi

  say "kiosk"
  local mode=normal
  [[ -e "$MAINT_FLAG" ]] && mode="em manutenção (bmo.sh maintenance off)"
  [[ -e "$OFF_FLAG" ]] && mode="desligado (bmo.sh kiosk on)"
  echo "  modo: $mode"
  echo "  loop: $([[ -n "$(loop_pids)" ]] && echo rodando || echo parado) · Chromium: $([[ -n "$(browser_pids)" ]] && echo aberto || echo fechado)"
  echo "  autostart do labwc: $(autostart_has_kiosk && echo sim || echo não)"
  echo "  cursor: $(python3 backend/app/device/labwc.py check "$RCXML" && echo "escondido quando o kiosk abre" || echo "aparece até o primeiro toque (bmo.sh install)")"
  echo "  área de trabalho: $(python3 backend/app/device/desktop.py check "$DESKTOP_DIR" "$WALLPAPER" && echo "fundo do BMO, sem ícones" || echo "a do sistema (bmo.sh install)")"
  echo "  permissões: $([[ -r "$POLICY" ]] && echo "política do Chromium (só a tela do BMO)" || echo "flags amplas (rode bmo.sh admin)")"

  say "código e tela"
  if git rev-parse --git-dir >/dev/null 2>&1; then
    local ref dirty=""
    ref="$(git symbolic-ref -q --short HEAD || echo "commit avulso")"
    [[ -n "$(git status --porcelain --untracked-files=no 2>/dev/null)" ]] && dirty=" (com mudanças locais)"
    echo "  código: $(git rev-parse --short=12 HEAD) em $ref$dirty"
  else
    echo "  código: sem git (copiado pelo deploy.sh)"
  fi
  local now prev
  now="$(manifest_commit frontend/dist)"
  prev="$(manifest_commit frontend/dist.prev)"
  echo "  tela: ${now:-nenhuma} · anterior (para o rollback): ${prev:-nenhuma}"

  say "últimas implantações ($HISTORY)"
  if [[ -s "$HISTORY" ]]; then
    tail -n 5 "$HISTORY" | awk -F'\t' '{printf "  %s  %-8s código %s  tela %s\n", $1, $2, $3, $4}'
  else
    echo "  nenhuma registrada"
  fi
}

cmd_logs() {
  local follow=() tag=""
  local a
  for a in "$@"; do
    case "$a" in
      -f | --follow) follow=(-f) ;;
      kiosk) tag=bmo-kiosk ;;
      *) die "uso: bmo.sh logs [-f] [kiosk]" ;;
    esac
  done
  # Not `journalctl --user`: Raspberry Pi OS keeps the journal in RAM (Storage=volatile), with
  # no per-user file, so --user finds nothing. The shared journal has these lines either way
  # (the desktop user is in the adm group).
  if [[ -n "$tag" ]]; then
    journalctl -t "$tag" _UID="$(id -u)" -n 200 --no-pager "${follow[@]}"
  else
    journalctl --user-unit="$UNIT" -n 200 --no-pager "${follow[@]}"
  fi
}

# --- update and rollback -------------------------------------------------------------------
load_node() {
  command -v node >/dev/null && return 0
  [[ -s "${NVM_DIR:-$HOME/.nvm}/nvm.sh" ]] || return 0
  set +u
  # shellcheck disable=SC1091
  . "${NVM_DIR:-$HOME/.nvm}/nvm.sh" >/dev/null 2>&1
  set -u
}

cmd_update() {
  if git rev-parse --git-dir >/dev/null 2>&1; then
    say "código: $(git rev-parse --short=12 HEAD) ($(git log -1 --format=%s))"
    echo "Este comando não roda git: atualize o código antes (git pull ou git checkout)."
  fi
  if ! ./scripts/pi/install.sh --update; then
    warn "a atualização não terminou: veja o SUMMARY acima (o kiosk não foi recarregado)"
    return 1
  fi
  close_browser # the kiosk reopens with the new screen
}

cmd_rollback() {
  git rev-parse --git-dir >/dev/null 2>&1 ||
    die "rollback precisa de um checkout git. Copiado pelo deploy.sh? Rode o deploy.sh de novo a partir do commit anterior."
  [[ -z "$(git status --porcelain --untracked-files=no)" ]] ||
    die "há mudanças locais no código (git status): guarde-as antes de voltar"
  local current target short screen_prev subject
  current="$(git rev-parse --short=12 HEAD)"
  target="${TARGET:-}"
  if [[ -z "$target" ]]; then
    target="$(awk -F'\t' -v cur="$current" '$3 != "-" && $3 != cur { t = $3 } END { print t }' "$HISTORY" 2>/dev/null)"
    [[ -n "$target" ]] || die "nenhuma implantação anterior registrada em $HISTORY (dê o commit: bmo.sh rollback <commit>)"
  fi
  target="$(git rev-parse --verify --quiet "$target^{commit}")" || die "commit desconhecido aqui: ${TARGET:-$target}"
  short="$(git rev-parse --short=12 "$target")"
  [[ "$short" != "$current" ]] || die "o código já está em $short"
  subject="$(git log -1 --format=%s "$target")"
  screen_prev="$(manifest_commit frontend/dist.prev)"

  say "rollback"
  echo "  código: $current -> $short ($subject)"
  if [[ "$screen_prev" == "$short" ]]; then
    echo "  tela: a anterior (frontend/dist.prev), sem compilar"
  else
    echo "  tela: compilada de novo para $short (precisa do Node)"
  fi
  echo "  depois: reinicia o backend e o kiosk. data/ e .env não mudam."
  if ! git diff --quiet "$target" HEAD -- backend/pyproject.toml; then
    warn "as dependências do backend mudaram entre as versões: depois rode bmo.sh update (com internet)"
  fi
  confirm "Voltar o BMO para $short?"

  local back
  back="$(git symbolic-ref -q --short HEAD || git rev-parse HEAD)"
  git checkout --quiet --detach "$target" || die "git checkout falhou: nada mudou"
  if [[ "$screen_prev" == "$short" ]]; then
    mv frontend/dist frontend/dist.swap && mv frontend/dist.prev frontend/dist && mv frontend/dist.swap frontend/dist.prev ||
      die "não consegui trocar a tela (frontend/dist*): confira à mão"
  else
    load_node
    if ! ./scripts/pi/build-frontend.sh; then
      git checkout --quiet "$back"
      die "o build da tela falhou: o código voltou para $back, nada mudou"
    fi
  fi
  if [[ -f "$UNIT_FILE" ]]; then
    systemctl --user restart "$UNIT"
    if wait_healthy 45; then echo "backend respondendo em :$PORT"; else warn "o backend não respondeu: bmo.sh logs"; fi
  fi
  close_browser
  record rollback
  echo
  echo "BMO voltou para $short. Para voltar ao mais novo: git checkout $back && scripts/pi/bmo.sh update"
}

cmd_uninstall() {
  say "desinstalar"
  echo "  remove: o serviço $UNIT, a linha do kiosk no autostart do labwc, a regra do cursor e o"
  echo "          fundo do BMO na área de trabalho (com cópias)"
  echo "  mantém: o código, data/, .env, a venv, o perfil do Chromium e o linger"
  $ADMIN && echo "  --admin: também a regra do polkit e a política do Chromium (sudo, com cópias)"
  confirm "Desinstalar?"
  if [[ -f "$UNIT_FILE" ]]; then
    systemctl --user disable --now "$UNIT" 2>/dev/null
    rm -f "$UNIT_FILE"
    systemctl --user daemon-reload
    echo "serviço removido"
  fi
  stop_loop
  remove_autostart
  python3 backend/app/device/labwc.py remove "$RCXML"
  python3 backend/app/device/desktop.py remove "$DESKTOP_DIR" "$WALLPAPER"
  rm -f "$OFF_FLAG" "$MAINT_FLAG"
  if $ADMIN; then
    if sudo test -f "$RULE"; then
      sudo cp -p "$RULE" "$RULE.bak-$STAMP_NOW" && sudo rm -f "$RULE" && rm -f "$CONF/polkit-rule.sha256" &&
        echo "regra do polkit removida (cópia: $RULE.bak-$STAMP_NOW)"
    fi
    if [[ -f "$POLICY" ]]; then
      local copy="${POLICY%/*/*}/bmo-kiosk.json.bak-$STAMP_NOW"
      sudo cp -p "$POLICY" "$copy" && sudo rm -f "$POLICY" && rm -f "$CONF/chromium-policy.sha256" &&
        echo "política do Chromium removida (cópia: $copy)"
    fi
  fi
  echo "Pronto. O linger continua ligado (sudo loginctl disable-linger $USER para desligar)."
}

cmd_buttons() {
  # Read-only: asks the running backend (GET /api/device/buttons); without it, `pinctrl get`.
  (cd backend && .venv/bin/python -m app.hardware.check "$@")
}

cmd_diag() {
  # The running backend's own report when it answers; otherwise as the service would see it
  # (the unit sets BMO_ENV=production over the .env).
  (cd backend && BMO_ENV=production .venv/bin/python -m app.device.diagnostics)
}

[[ $EUID -eq 0 ]] && die "rode como o usuário da área de trabalho, não como root"
YES=false
ADMIN=false
TARGET=""
cmd="${1:-help}"
[[ $# -gt 0 ]] && shift
args=()
for a in "$@"; do
  case "$a" in
    -y | --yes) YES=true ;;
    --admin) ADMIN=true ;;
    *) args+=("$a") ;;
  esac
done
set -- "${args[@]+"${args[@]}"}"

case "$cmd" in
  status) cmd_status ;;
  logs) cmd_logs "$@" ;;
  diag) cmd_diag ;;
  buttons) cmd_buttons "$@" ;;
  start | stop | restart) needs_pi "$cmd" && cmd_service "$cmd" ;;
  enable) needs_pi enable && cmd_enable ;;
  disable) needs_pi disable && cmd_disable ;;
  kiosk) needs_pi kiosk && cmd_kiosk "$@" ;;
  maintenance) needs_pi maintenance && cmd_maintenance "$@" ;;
  update) needs_pi update && cmd_update ;;
  rollback)
    TARGET="${1:-}"
    needs_pi rollback && cmd_rollback
    ;;
  install) needs_pi install && exec ./scripts/pi/install.sh ;;
  admin) needs_pi admin && exec ./scripts/pi/install.sh --admin ;;
  uninstall) needs_pi uninstall && cmd_uninstall ;;
  help | -h | --help) usage ;;
  *)
    usage >&2
    exit 2
    ;;
esac
