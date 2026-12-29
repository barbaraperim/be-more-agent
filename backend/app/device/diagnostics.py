"""Device diagnostics: is this Raspberry Pi ready to be BMO? (docs/raspberry-pi.md §6)

Every check is read-only, quick (each command has a short timeout) and never guesses: what
cannot be read is reported as such. Nothing is sent anywhere. Run it from the dashboard
(``GET /api/device/diagnostics``) or on the Pi itself::

    cd backend && .venv/bin/python -m app.device.diagnostics
"""

from __future__ import annotations

import contextlib
import importlib.util
import json
import os
import shutil
import subprocess
import sys
import urllib.request
from collections.abc import Callable
from dataclasses import asdict, dataclass
from pathlib import Path
from typing import Any, Literal

from app.core.config import Settings
from app.core.production import production_warnings
from app.device.build import summary as build_summary
from app.protocol import PROTOCOL_VERSION

Status = Literal["ok", "warn", "fail", "info"]
# Where the kiosk's Chromium (deploy/pi/kiosk.sh) notes the Widevine it downloaded by itself.
KIOSK_WIDEVINE_HINT = (
    Path.home() / ".config" / "bmo-kiosk" / "WidevineCdm" / "latest-component-updated-widevine-cdm"
)
# The kiosk's switches (scripts/pi/bmo.sh kiosk|maintenance, read by deploy/pi/kiosk.sh) and
# its narrow Chromium permissions (scripts/pi/install.sh --admin; docs/production.md).
BMO_CONFIG_DIR = Path.home() / ".config" / "bmo"
KIOSK_OFF_FLAG = BMO_CONFIG_DIR / "kiosk-off"
MAINTENANCE_FLAG = BMO_CONFIG_DIR / "maintenance"
KIOSK_POLICY = Path("/etc/chromium/policies/managed/bmo-kiosk.json")
Run = Callable[[list[str]], "str | None"]
Read = Callable[[str], "str | None"]


@dataclass(frozen=True)
class Check:
    id: str
    label: str
    status: Status
    detail: str
    hint: str | None = None


def run_command(cmd: list[str], timeout_s: float = 3.0) -> str | None:
    """stdout of a command, or None if it is missing, fails or hangs."""
    if shutil.which(cmd[0]) is None:
        return None
    try:
        out = subprocess.run(cmd, capture_output=True, text=True, timeout=timeout_s, check=False)
    except (OSError, subprocess.SubprocessError):
        return None
    return out.stdout if out.returncode == 0 else None


def read_file(path: str) -> str | None:
    try:
        return Path(path).read_text(errors="replace")
    except OSError:
        return None


def _has_module(name: str) -> bool:
    try:
        return importlib.util.find_spec(name) is not None
    except (ImportError, ValueError):
        return False


def _gpio_chips() -> list[tuple[str, bool]]:
    """``/dev/gpiochip*`` and whether this user may open them (the gpio group)."""
    return [
        (str(p), os.access(p, os.R_OK | os.W_OK)) for p in sorted(Path("/dev").glob("gpiochip*"))
    ]


THROTTLE_BITS = {
    0: "subtensão agora",
    1: "frequência limitada agora",
    2: "CPU reduzida agora (throttling)",
    3: "limite de temperatura agora",
    16: "já houve subtensão",
    18: "já houve throttling",
    19: "já atingiu o limite de temperatura",
}


class Diagnostics:
    def __init__(
        self,
        settings: Settings,
        *,
        run: Run = run_command,
        read: Read = read_file,
        has_module: Callable[[str], bool] = _has_module,
        runtime: Any = None,  # the running app, if any (hardware state, screens)
        gpio_chips: Callable[[], list[tuple[str, bool]]] | None = None,
    ) -> None:
        self.s = settings
        self._run = run
        self._read = read
        self._has = has_module
        self._rt = runtime
        self._gpio_chips = gpio_chips or _gpio_chips

    def collect(self) -> list[Check]:
        checks: list[Check] = []
        for fn in (
            self.board,
            self.system,
            self.venv,
            self.power,
            self.temperature,
            self.memory,
            self.disk,
            self.clock,
            self.network,
            self.gpio,
            self.camera,
            self.audio_out,
            self.audio_in,
            self.screen,
            self.frontend,
            self.production,
            self.services,
            self.kiosk,
            self.voice,
            self.voice_models,
            self.spotify_player,
            self.youtube,
            self.youtube_account,
            self.audio_focus,
            self.wifi,
            self.shutdown,
            self.saves,
            self.backups,
            self.rest,
        ):
            try:
                checks.append(fn())
            except Exception as exc:  # a broken check must not hide the others
                checks.append(Check(fn.__name__, fn.__name__, "warn", f"erro ao verificar: {exc}"))
        return checks

    def report(self) -> dict[str, Any]:
        checks = self.collect()
        worst = "ok"
        for c in checks:
            if c.status == "fail":
                worst = "fail"
            elif c.status == "warn" and worst != "fail":
                worst = "warn"
        return {"status": worst, "checks": [asdict(c) for c in checks]}

    # --- checks ---------------------------------------------------------------------------

    def _is_pi(self) -> bool:
        return "raspberry pi" in (self._read("/proc/device-tree/model") or "").lower()

    def board(self) -> Check:
        model = (self._read("/proc/device-tree/model") or "").strip("\x00\n ")
        if not model:
            return Check(
                "board", "Placa", "info", "não é um Raspberry Pi (computador de desenvolvimento)"
            )
        mem = ""
        meminfo = self._read("/proc/meminfo") or ""
        for line in meminfo.splitlines():
            if line.startswith("MemTotal:"):
                mem = f", {round(int(line.split()[1]) / 1024 / 1024)} GB"
        status: Status = "ok" if "raspberry pi 5" in model.lower() else "warn"
        hint = None if status == "ok" else "o projeto mira o Raspberry Pi 5 (8 GB)"
        return Check("board", "Placa", status, model + mem, hint)

    def system(self) -> Check:
        release = self._read("/etc/os-release") or ""
        fields = dict(line.split("=", 1) for line in release.splitlines() if "=" in line)
        name = fields.get("PRETTY_NAME", "").strip('"') or sys.platform
        arch = os.uname().machine if hasattr(os, "uname") else "?"
        py = ".".join(map(str, sys.version_info[:3]))
        return Check("system", "Sistema", "info", f"{name} · {arch} · Python {py}")

    def venv(self) -> Check:
        """The backend's virtualenv must see apt's gpiozero/lgpio/Picamera2 on the Pi."""
        if sys.prefix == sys.base_prefix:
            return Check("venv", "Virtualenv", "info", "fora de uma venv")
        cfg = self._read(str(Path(sys.prefix) / "pyvenv.cfg")) or ""
        system_site = any(
            line.replace(" ", "").lower() == "include-system-site-packages=true"
            for line in cfg.splitlines()
        )
        if not self._is_pi():
            return Check("venv", "Virtualenv", "info", f"Python {sys.version.split()[0]}")
        if not system_site:
            return Check(
                "venv",
                "Virtualenv",
                "fail",
                "criada sem --system-site-packages (não enxerga gpiozero/Picamera2 do apt)",
                "rode scripts/pi/install.sh: ele reconstrói a venv sem apagar dados",
            )
        missing = [m for m in ("gpiozero", "lgpio") if not self._has(m)]
        if missing:
            return Check(
                "venv",
                "Virtualenv",
                "warn",
                f"não encontra {', '.join(missing)}",
                "sudo apt install python3-gpiozero python3-lgpio; depois scripts/pi/install.sh",
            )
        return Check("venv", "Virtualenv", "ok", f"Python {sys.version.split()[0]} + sistema")

    def power(self) -> Check:
        out = self._run(["vcgencmd", "get_throttled"])
        if out is None:
            if self._is_pi():
                return Check("power", "Alimentação", "warn", "vcgencmd indisponível")
            return Check("power", "Alimentação", "info", "só no Raspberry Pi")
        try:
            value = int(out.strip().split("=")[1], 16)
        except (IndexError, ValueError):
            return Check("power", "Alimentação", "warn", f"resposta inesperada: {out.strip()}")
        problems = [text for bit, text in THROTTLE_BITS.items() if value & (1 << bit)]
        if not problems:
            return Check("power", "Alimentação", "ok", "sem subtensão nem throttling")
        now = any(value & (1 << b) for b in (0, 1, 2, 3))
        return Check(
            "power",
            "Alimentação",
            "fail" if now else "warn",
            "; ".join(problems),
            "use a fonte oficial de 27 W (5 V / 5 A) do Pi 5",
        )

    def temperature(self) -> Check:
        raw = self._read("/sys/class/thermal/thermal_zone0/temp")
        if not raw or not raw.strip().lstrip("-").isdigit():
            return Check("temperature", "Temperatura", "info", "sensor indisponível")
        c = int(raw.strip()) / 1000
        if c >= 80:
            return Check("temperature", "Temperatura", "fail", f"{c:.0f} °C", "precisa de cooler")
        if c >= 70:
            return Check(
                "temperature", "Temperatura", "warn", f"{c:.0f} °C", "considere o Active Cooler"
            )
        return Check("temperature", "Temperatura", "ok", f"{c:.0f} °C")

    def memory(self) -> Check:
        info: dict[str, int] = {}
        for line in (self._read("/proc/meminfo") or "").splitlines():
            key, _, rest = line.partition(":")
            if rest.split() and rest.split()[0].isdigit():
                info[key] = int(rest.split()[0]) // 1024
        if "MemAvailable" not in info:
            return Check("memory", "Memória", "info", "indisponível")
        free, total = info["MemAvailable"], info.get("MemTotal", 0)
        status: Status = "ok" if free >= 1200 else "warn"
        return Check("memory", "Memória", status, f"{free} MB livres de {total} MB")

    def disk(self) -> Check:
        try:
            usage = shutil.disk_usage(
                self.s.assistant_data_dir.parent
                if self.s.assistant_data_dir.parent.exists()
                else "/"
            )
        except OSError:
            return Check("disk", "Disco", "info", "indisponível")
        free_gb = usage.free / 1024**3
        pct = usage.used / usage.total * 100
        status: Status = "fail" if free_gb < 1 else "warn" if free_gb < 4 else "ok"
        hint = (
            "modelos locais (Ollama, whisper, Piper) ocupam alguns GB" if status != "ok" else None
        )
        return Check("disk", "Disco", status, f"{free_gb:.1f} GB livres ({pct:.0f}% usado)", hint)

    def clock(self) -> Check:
        out = self._run(["timedatectl", "show", "-p", "NTPSynchronized", "-p", "Timezone"])
        if out is None:
            return Check("clock", "Relógio", "info", "timedatectl indisponível")
        fields = dict(line.split("=", 1) for line in out.splitlines() if "=" in line)
        synced = fields.get("NTPSynchronized") == "yes"
        tz = fields.get("Timezone", "?")
        detail = f"{'sincronizado' if synced else 'NÃO sincronizado'} · fuso {tz}"
        if not synced:
            return Check(
                "clock",
                "Relógio",
                "warn",
                detail,
                "sem hora certa o BMO erra as horas; conecte à internet",
            )
        if tz != self.s.timezone:
            return Check(
                "clock", "Relógio", "warn", detail, f"o BMO usa {self.s.timezone} (BMO_TIMEZONE)"
            )
        return Check("clock", "Relógio", "ok", detail)

    def network(self) -> Check:
        route = self._run(["ip", "route", "show", "default"])
        if route is None:
            return Check("network", "Rede", "info", "comando ip indisponível")
        if not route.strip():
            return Check(
                "network",
                "Rede",
                "warn",
                "sem rota padrão (offline)",
                "jogos e comandos locais seguem funcionando",
            )
        parts = route.split()
        dev = parts[parts.index("dev") + 1] if "dev" in parts else "?"
        return Check("network", "Rede", "ok", f"conectado via {dev}")

    def gpio(self) -> Check:
        if self.s.hardware != "gpio":
            return Check(
                "gpio",
                "Botões (GPIO)",
                "info" if not self._is_pi() else "warn",
                "adaptador simulado (BMO_HARDWARE=mock): botões físicos desligados",
                "no Pi use BMO_HARDWARE=gpio" if self._is_pi() else None,
            )
        error = getattr(self._rt, "hardware_error", None) if self._rt else None
        if error:
            return Check(
                "gpio",
                "Botões (GPIO)",
                "fail",
                f"usando o adaptador SIMULADO: o GPIO não abriu ({error})",
                self._gpio_hint(),
            )
        if not self._has("gpiozero"):
            return Check(
                "gpio",
                "Botões (GPIO)",
                "fail",
                "gpiozero não instalado",
                "sudo apt install python3-gpiozero python3-lgpio (venv com "
                "--system-site-packages: rode scripts/pi/install.sh)",
            )
        chips = self._gpio_chips()
        if chips and not any(ok for _, ok in chips):
            return Check(
                "gpio",
                "Botões (GPIO)",
                "fail",
                "sem permissão em " + ", ".join(path for path, _ in chips),
                self._gpio_hint(),
            )
        describe = getattr(getattr(self._rt, "hardware", None), "describe", None)
        info = describe() if describe else None
        if not info or info.get("adapter") != "gpio":
            # bmo.sh diag with BMO stopped: the settings say gpio, but only the running
            # service knows whether the pins opened.
            return Check(
                "gpio",
                "Botões (GPIO)",
                "info",
                "BMO_HARDWARE=gpio, mas o BMO não está rodando: não dá para saber se os "
                "pinos abriram · " + self.s.gpio_pins,
                "com o BMO ligado: bmo.sh diag (ou bmo.sh buttons, botão por botão)",
            )
        pins = info.get("pins") or {}
        factory = info.get("pinFactory")
        detail = ", ".join(f"{k}={v}" for k, v in pins.items()) or self.s.gpio_pins
        return Check(
            "gpio",
            "Botões (GPIO)",
            "ok",
            "hardware real" + (f" ({factory})" if factory else "") + " · " + detail,
        )

    def _gpio_hint(self) -> str:
        return (
            "o usuário precisa estar no grupo gpio (sudo usermod -aG gpio $USER, depois "
            "reinicie); confira BMO_GPIO_PINS"
        )

    def camera(self) -> Check:
        if not self.s.camera_enabled:
            return Check("camera", "Câmera", "info", "desligada (BMO_CAMERA_ENABLED=false)")
        if self.s.camera_source == "screen":
            return Check(
                "camera", "Câmera", "info", "webcam do navegador (BMO_CAMERA_SOURCE=screen)"
            )
        if not self._has("picamera2"):
            return Check(
                "camera",
                "Câmera",
                "fail",
                "picamera2 não instalado",
                "sudo apt install python3-picamera2",
            )
        out = self._run(["rpicam-hello", "--list-cameras"]) or self._run(
            ["libcamera-hello", "--list-cameras"]
        )
        if out is None or "No cameras available" in out or not out.strip():
            return Check(
                "camera",
                "Câmera",
                "fail",
                "nenhuma câmera encontrada",
                "confira o cabo flat (lado dos contatos) e reinicie",
            )
        first = next(
            (ln.strip() for ln in out.splitlines() if ln.strip()[:2].rstrip(":").isdigit()),
            out.strip().splitlines()[-1],
        )
        return Check("camera", "Câmera", "ok", first[:120])

    def audio_out(self) -> Check:
        return self._audio("aplay", "audio_out", "Alto-falante", "nenhuma saída de som")

    def audio_in(self) -> Check:
        return self._audio("arecord", "audio_in", "Microfone", "nenhum microfone")

    def _audio(self, cmd: str, cid: str, label: str, none: str) -> Check:
        out = self._run([cmd, "-l"])
        if out is None:
            return Check(cid, label, "info", f"{cmd} indisponível")
        cards = [ln for ln in out.splitlines() if ln.startswith("card ")]
        if not cards:
            return Check(
                cid,
                label,
                "fail" if self._is_pi() else "warn",
                none,
                "conecte o adaptador USB e rode scripts/pi/audio.sh",
            )
        usb = [c for c in cards if "usb" in c.lower()]
        pick = (usb or cards)[0]
        name = pick.split(":", 1)[1].split("[")[1].split("]")[0] if "[" in pick else pick
        default = self._run(
            [
                "wpctl",
                "inspect",
                "@DEFAULT_AUDIO_SINK@" if cid == "audio_out" else "@DEFAULT_AUDIO_SOURCE@",
            ]
        )
        default_name = None
        for ln in (default or "").splitlines():
            if "node.description" in ln:
                default_name = ln.split("=", 1)[1].strip().strip('"')
        detail = f"{len(cards)} placa(s); USB: {name if usb else 'nenhuma'}"
        if default_name:
            detail += f" · padrão: {default_name}"
        status: Status = "ok" if usb or not self._is_pi() else "warn"
        return Check(
            cid,
            label,
            status,
            detail,
            None if status == "ok" else "o BMO espera um adaptador de som USB",
        )

    def screen(self) -> Check:
        clients = getattr(getattr(self._rt, "hub", None), "client_count", None)
        if clients is None:
            return Check("screen", "Tela", "info", "backend fora do ar (rode com o app ligado)")
        if clients == 0:
            return Check(
                "screen",
                "Tela",
                "warn",
                "nenhuma tela conectada",
                "o kiosk (Chromium) ainda não abriu?",
            )
        return Check("screen", "Tela", "ok", f"{clients} tela(s) conectada(s)")

    def frontend(self) -> Check:
        index = self.s.frontend_dist / "index.html"
        if index.is_file():
            info = build_summary(self.s.frontend_dist, PROTOCOL_VERSION)
            if info["compatible"]:
                return Check(
                    "frontend",
                    "Tela compilada",
                    "ok",
                    f"commit {info['commit']}, {info['builtAt']}, protocolo {PROTOCOL_VERSION}",
                )
            return Check(
                "frontend",
                "Tela compilada",
                "warn",
                "; ".join(info["problems"]),
                "PI=<user>@<host> ./scripts/pi/deploy.sh (ou scripts/pi/build-frontend.sh)",
            )
        status: Status = "fail" if self.s.env == "production" else "info"
        return Check(
            "frontend",
            "Tela compilada",
            status,
            "frontend/dist não existe",
            "cd frontend && npm run build (ou scripts/pi/deploy.sh)",
        )

    def production(self) -> Check:
        """Mocks and simulations left on in production (app/core/production.py)."""
        if self.s.env != "production":
            return Check(
                "production",
                "Produção",
                "info",
                "desenvolvimento (BMO_ENV=development): ferramentas de teste ligadas",
            )
        found = production_warnings(
            self.s,
            is_pi=self._is_pi,
            hardware_error=getattr(self._rt, "hardware_error", None) if self._rt else None,
        )
        if found:
            return Check(
                "production",
                "Produção",
                "warn",
                "; ".join(found),
                "confira o .env (scripts/pi/install.sh --update migra os valores de dev)",
            )
        return Check("production", "Produção", "ok", "sem respostas de teste nem simulações")

    def kiosk(self) -> Check:
        """deploy/pi/kiosk.sh: running, in which mode, and how Chromium gets the microphone."""
        if not self._is_pi():
            return Check("kiosk", "Kiosk", "info", "só no Raspberry Pi")
        if self._read(str(MAINTENANCE_FLAG)) is not None:
            return Check(
                "kiosk",
                "Kiosk",
                "warn",
                "em manutenção: a tela mostra o aviso de manutenção",
                "scripts/pi/bmo.sh maintenance off",
            )
        if self._read(str(KIOSK_OFF_FLAG)) is not None:
            return Check(
                "kiosk",
                "Kiosk",
                "info",
                "desligado (área de trabalho)",
                "scripts/pi/bmo.sh kiosk on",
            )
        if not self._run(["pgrep", "-f", "deploy/pi/kiosk.sh"]):
            return Check(
                "kiosk",
                "Kiosk",
                "warn",
                "o kiosk não está rodando",
                "abre no login (autostart do labwc): scripts/pi/install.sh, depois reinicie",
            )
        if self._run(["pgrep", "-x", "swayidle"]):
            return Check(
                "kiosk",
                "Kiosk",
                "warn",
                "rodando, mas o swayidle pode apagar a tela",
                "sudo raspi-config nonint do_blanking 1",
            )
        if self._read(str(KIOSK_POLICY)) is None:
            return Check(
                "kiosk",
                "Kiosk",
                "warn",
                "rodando com permissões amplas (sem a política do Chromium)",
                "scripts/pi/install.sh --admin libera microfone e som só para o BMO",
            )
        return Check(
            "kiosk", "Kiosk", "ok", "rodando; microfone e som liberados só para a tela do BMO"
        )

    def services(self) -> Check:
        out = self._run(["systemctl", "--user", "is-active", "bmo-backend.service"])
        if out is None:
            enabled = self._run(["systemctl", "--user", "is-enabled", "bmo-backend.service"])
            if enabled is None:
                return Check(
                    "services",
                    "Inicialização",
                    "info" if not self._is_pi() else "warn",
                    "serviço bmo-backend não instalado",
                    "scripts/pi/install.sh" if self._is_pi() else None,
                )
            return Check(
                "services",
                "Inicialização",
                "warn",
                f"bmo-backend: {enabled.strip()}, mas não está ativo",
            )
        linger = (
            self._run(["loginctl", "show-user", os.environ.get("USER", ""), "-p", "Linger"]) or ""
        )
        detail = f"bmo-backend {out.strip()}"
        if "Linger=yes" not in linger:
            return Check(
                "services",
                "Inicialização",
                "warn",
                detail + " · linger desligado",
                "loginctl enable-linger para iniciar sem login",
            )
        return Check("services", "Inicialização", "ok", detail)

    def voice(self) -> Check:
        parts = []
        missing = []
        if self.s.offline_stt_provider == "whisper_cpp":
            model = self.s.whisper_cpp_model
            ok = (
                bool(shutil.which(self.s.whisper_cpp_bin))
                and bool(model)
                and Path(str(model)).is_file()
            )
            (parts if ok else missing).append("whisper.cpp")
        if self.s.tts_provider == "piper":
            model = self.s.piper_model
            ok = bool(shutil.which(self.s.piper_bin)) and bool(model) and Path(str(model)).is_file()
            (parts if ok else missing).append("Piper")
        if not missing:
            return Check("voice", "Voz local", "ok", ", ".join(parts) or "nada configurado")
        return Check(
            "voice",
            "Voz local",
            "warn",
            f"falta: {', '.join(missing)}",
            "sem eles a voz depende da internet (docs/assistant.md §4b)",
        )

    def voice_models(self) -> Check:
        """The screen's voice models (Silero VAD, wake word), served from frontend/dist."""
        d = self.s.frontend_dist / "models" / "wakeword"
        have = {p.name for p in d.glob("*.onnx")} if d.is_dir() else set()
        if not have:
            return Check(
                "voice_models",
                "Silero + wake word",
                "warn",
                "modelos ausentes: só o push-to-talk (A) funciona, com detector de volume",
                "scripts/fetch-wakeword-models.sh (o install.sh já chama)",
            )
        parts = []
        missing = []
        (parts if "silero_vad.onnx" in have else missing).append("Silero VAD")
        base = {"melspectrogram.onnx", "embedding_model.onnx"} <= have
        word = (
            "Hey BMO"
            if "hey_bimo.onnx" in have
            else "Hey Jarvis (provisório)"
            if "hey_jarvis_v0.1.onnx" in have
            else None
        )
        (parts if base and word else missing).append(f"wake word {word or ''}".strip())
        if missing:
            return Check(
                "voice_models",
                "Silero + wake word",
                "warn",
                f"falta: {', '.join(missing)}",
                "sem o Silero o fim da fala usa o volume; sem wake word, só o botão",
            )
        return Check("voice_models", "Silero + wake word", "ok", ", ".join(parts))

    def spotify_player(self) -> Check:
        """Spotify on BMO's own screen (the Web Playback SDK, docs/spotify.md §2): Chromium's
        Widevine in the kiosk profile, and whether the screen's player reported in. Never
        prints the account."""
        music = getattr(self._rt, "music", None)
        player = music.receiver_view()["player"] if music is not None else "unknown"
        hint = self._read(str(KIOSK_WIDEVINE_HINT))
        version = None
        if hint:
            with contextlib.suppress(ValueError, AttributeError, TypeError):
                version = Path(json.loads(hint)["Path"]).name
        if self._is_pi() and self.s.device_mode == "device" and not hint:
            return Check(
                "spotify_player",
                "Spotify na tela",
                "warn",
                "o Chromium do kiosk ainda não baixou o Widevine",
                "ele baixa sozinho com internet, alguns minutos depois de abrir;"
                " sem ele o Spotify não toca no BMO",
            )
        widevine = f"Widevine {version}" if version else None
        if player == "online":
            detail = ", ".join(x for x in ("player da tela pronto", widevine) if x)
            return Check("spotify_player", "Spotify na tela", "ok", detail)
        detail = {
            "offline": "o player da tela não está pronto",
            "unknown": "a tela ainda não abriu o player",
        }[player]
        return Check(
            "spotify_player",
            "Spotify na tela",
            "info",
            ", ".join(x for x in (detail, widevine) if x),
            "precisa do Spotify conectado (com a permissão de tocar) e da tela aberta",
        )

    def youtube(self) -> Check:
        """The video mode's YouTube key (docs/video-mode.md): set or not, and how the last
        search went. Never the key nor what was searched."""
        label = "Vídeos (YouTube)"
        if not self.s.youtube_api_key:
            return Check(
                "youtube",
                label,
                "info",
                "sem YOUTUBE_API_KEY: o modo vídeo fica desligado",
                "docs/video-mode.md explica como criar a chave",
            )
        video = getattr(self._rt, "video", None)
        last = video.view()["lastSearch"] if video is not None else None
        if last == "key_rejected":
            return Check(
                "youtube",
                label,
                "warn",
                "o YouTube recusou a chave",
                "confira a chave e se a YouTube Data API v3 está ativada no projeto",
            )
        if last == "quota_exceeded":
            return Check(
                "youtube",
                label,
                "warn",
                "as buscas de hoje acabaram (cota do YouTube)",
                "a cota volta à meia-noite do horário do Pacífico",
            )
        if last in ("no_network", "unavailable"):
            return Check("youtube", label, "info", "chave configurada; a última busca não chegou")
        detail = "última busca ok" if last == "ok" else "nenhuma busca ainda"
        return Check("youtube", label, "ok", f"chave configurada · {detail}")

    def youtube_account(self) -> Check:
        """Her YouTube account (docs/video-mode.md "Her account"): connected or not. Never a
        token, a playlist or a channel."""
        label = "Conta do YouTube"
        if not (self.s.youtube_client_id and self.s.youtube_client_secret):
            return Check(
                "youtube_account",
                label,
                "info",
                "sem YOUTUBE_CLIENT_ID/SECRET: só a busca (opcional)",
                "docs/video-mode.md explica como criar o cliente de login",
            )
        video = getattr(self._rt, "video", None)
        account = video.account.view() if video is not None and video.account else None
        if account is None:
            return Check("youtube_account", label, "info", "cliente configurado")
        if account["connected"]:
            return Check("youtube_account", label, "ok", "conectada")
        if account["lost"]:
            return Check(
                "youtube_account",
                label,
                "warn",
                "o Google desconectou a conta",
                "conecte de novo no menu Vídeos; se repetir a cada 7 dias, publique o app"
                " (Google Auth Platform → Público-alvo → Publicar app)",
            )
        return Check(
            "youtube_account", label, "info", "não conectada: menu Vídeos → Conectar YouTube"
        )

    def audio_focus(self) -> Check:
        music = getattr(self._rt, "music", None)
        if music is None:
            return Check("audio_focus", "Foco de áudio", "info", "backend fora do ar")
        v = music.receiver_view()["focus"]
        if v is None:
            return Check("audio_focus", "Foco de áudio", "info", "Spotify não toca na tela")
        detail = f"Spotify: {v['state']}"
        if v.get("pausedByFocus"):
            detail += " · pausado pelo foco (volta sozinho)"
        if v.get("ducked"):
            detail += " · volume abaixado (volta sozinho)"
        return Check("audio_focus", "Foco de áudio", "info", detail)

    def wifi(self) -> Check:
        """NetworkManager and the internet. The network's name is not printed."""
        if self.s.network_adapter == "simulated" or (
            self.s.network_adapter == "auto" and self.s.device_mode != "device"
        ):
            return Check("wifi", "Wi-Fi", "info", "adaptador simulado (fora do modo device)")
        out = self._run(["nmcli", "-t", "-f", "DEVICE,TYPE,STATE", "device"])
        if out is None:
            return Check(
                "wifi",
                "Wi-Fi",
                "fail" if self._is_pi() else "warn",
                "NetworkManager não responde (nmcli)",
                "sudo apt install network-manager; o Pi OS Bookworm já usa",
            )
        wifi = [ln.split(":") for ln in out.splitlines() if ":wifi:" in ln]
        if not wifi:
            return Check("wifi", "Wi-Fi", "warn", "nenhuma interface Wi-Fi")
        state = wifi[0][2] if len(wifi[0]) > 2 else "?"
        internet = (self._run(["nmcli", "networking", "connectivity"]) or "unknown").strip()
        status: Status = "ok" if state == "connected" and internet == "full" else "warn"
        hint = None
        if internet in ("portal", "limited"):
            hint = "rede com portal de login: o BMO não abre portais (docs/network.md)"
        return Check("wifi", "Wi-Fi", status, f"{wifi[0][0]}: {state} · internet: {internet}", hint)

    def shutdown(self) -> Check:
        """May BMO's user turn the device off without a password (polkit)?"""
        if self.s.device_mode != "device" or self.s.power_adapter == "simulated":
            return Check(
                "shutdown",
                "Desligar pela tela",
                "info",
                "simulado (fora do modo device)" + self._power(),
            )
        out = self._run(
            [
                "busctl",
                "call",
                "org.freedesktop.login1",
                "/org/freedesktop/login1",
                "org.freedesktop.login1.Manager",
                "CanPowerOff",
            ]
        )
        answer = (out or "").strip().split(" ", 1)[-1].strip('"') or "unknown"
        if answer == "yes":
            return Check(
                "shutdown", "Desligar pela tela", "ok", "permitido (logind/polkit)" + self._power()
            )
        return Check(
            "shutdown",
            "Desligar pela tela",
            "warn",
            f"logind responde: {answer}",
            "scripts/pi/install.sh instala /etc/polkit-1/rules.d/50-bmo.rules",
        )

    def _power(self) -> str:
        """The shutdown coordinator, when something is under way or failed."""
        power = getattr(self._rt, "power", None)
        if power is None:
            return ""
        st = power.status()
        if st.get("phase") in (None, "idle"):
            return ""
        return f" · agora: {st['phase']}" + (f" ({st['error']})" if st.get("error") else "")

    def saves(self) -> Check:
        """Each adventure readable, its save version, and whether BMO (the assistant) can
        talk about it (docs/adventure.md). Counts and versions only, never content."""
        root = self.s.save_dir / "slots"
        if not root.is_dir():
            return Check("saves", "Aventuras", "info", "nenhuma aventura salva ainda")
        parts, bad = [], []
        for d in sorted(p for p in root.iterdir() if p.is_dir()):
            f = d / "save.json"
            if not f.exists():
                continue
            text = self._read(str(f))
            try:
                version = json.loads(text or "").get("version")
                parts.append(f"{d.name} v{version}")
            except (ValueError, AttributeError):
                bad.append(d.name)
        adventure = getattr(self._rt, "adventure", None)
        if adventure is not None:
            state = adventure.current()["state"]
            parts.append(
                {"ok": "o BMO conhece o progresso", "unknown": "progresso: no próximo save"}.get(
                    state, "sem aventura para o BMO comentar"
                )
            )
        if bad:
            return Check(
                "saves",
                "Aventuras",
                "warn",
                f"ilegível: {', '.join(bad)} · " + ", ".join(parts),
                "o jogo recupera da cópia mais recente ao abrir (docs/save-system.md)",
            )
        return Check("saves", "Aventuras", "ok", ", ".join(parts) or "nenhuma aventura salva")

    def backups(self) -> Check:
        """Where a backup could go now (docs/backup.md). No file names."""
        svc = getattr(self._rt, "backups", None)
        if svc is None:
            return Check("backups", "Backups", "info", "backend fora do ar")
        usb = [d for d in svc.all_destinations() if d.kind == "usb"]
        found = svc.list_backups()
        detail = f"{len(found)} cópia(s) encontrada(s) · " + (
            f"{len(usb)} pendrive(s) conectado(s)" if usb else "nenhum pendrive"
        )
        if svc.busy:
            detail += f" · agora: {svc.phase}"
        if svc.needs_recovery:  # the card refused to finish it (docs/backup.md)
            return Check(
                "backups",
                "Backups",
                "warn",
                detail + " · uma restauração não terminou",
                "reinicie o BMO; se continuar, o cartão pode estar com defeito",
            )
        return Check(
            "backups",
            "Backups",
            "ok" if found else "info",
            detail,
            None if found else "Configurações → Meus dados → Criar backup",
        )

    def rest(self) -> Check:
        """Resting and the display's brightness control (docs/rest-mode.md)."""
        rest = getattr(self._rt, "rest", None)
        light = getattr(self._rt, "backlight", None)
        if rest is None or light is None:
            return Check("rest", "Descanso", "info", "backend fora do ar")
        minutes = rest.after_min
        when = "nunca sozinho" if minutes == 0 else f"sozinho após {minutes} min"
        b = light.status()
        if b["control"] == "backlight":
            how = f"brilho real ({b['device']})"
        elif b.get("reason") == "not_writable":
            how = f"só escurece a imagem ({b['device']} sem permissão de escrita)"
        else:
            how = "só escurece a imagem (tela sem controle de brilho)"
        return Check(
            "rest",
            "Descanso",
            "info",
            f"{when} · {how}",
            "regra udev opcional em docs/rest-mode.md"
            if b.get("reason") == "not_writable"
            else None,
        )


def running_report(port: int, timeout: float = 20) -> dict[str, Any] | None:
    """The report of the BMO running on this machine (``GET /api/device/diagnostics``). It also
    has what only the running app knows: the screen, the audio focus, the backups, the rest
    mode, and the settings the service really uses (systemd sets ``BMO_ENV=production`` over
    the .env). None when nothing answers there."""
    url = f"http://127.0.0.1:{port}/api/device/diagnostics"
    try:
        with urllib.request.urlopen(url, timeout=timeout) as r:
            report = json.load(r)
    except (OSError, ValueError):
        return None
    return report if isinstance(report, dict) and isinstance(report.get("checks"), list) else None


def main() -> int:
    from app.core.config import get_settings

    settings = get_settings()
    report = running_report(settings.port)
    if report is None:
        report = Diagnostics(settings).report()
    else:
        print(f"(relatório do BMO rodando em :{settings.port})")
    marks = {"ok": "✔", "warn": "!", "fail": "✘", "info": "·"}
    for c in report["checks"]:
        line = f" {marks[c['status']]} {c['label']:<16} {c['detail']}"
        print(line)
        if c["hint"] and c["status"] in ("warn", "fail"):
            print(f"   {'':<16} → {c['hint']}")
    print(f"\nResultado: {report['status']}")
    return 1 if report["status"] == "fail" else 0


if __name__ == "__main__":
    raise SystemExit(main())
