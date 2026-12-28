"""Production on the Pi: the backend serving the built screen (single-page fallback, cache
headers, module types), the warnings for mocks left on, and the kiosk/production checks in
the diagnostics (docs/production.md)."""

from __future__ import annotations

import re
import tempfile
from pathlib import Path
from typing import Any

from fastapi.testclient import TestClient

from app.core.config import Settings
from app.core.frontend import IMMUTABLE, REVALIDATE, cache_control, is_app_route
from app.core.production import production_warnings
from app.device.diagnostics import KIOSK_OFF_FLAG, KIOSK_POLICY, MAINTENANCE_FLAG, Diagnostics
from app.main import create_app

INDEX = "<!doctype html><title>BMO</title><script type=module src=./assets/index-AbC_12-z.js>"


def make_dist(root: Path) -> Path:
    dist = root / "dist"
    files = {
        "index.html": INDEX,
        "assets/index-AbC_12-z.js": "console.log('bmo')",
        "assets/ort-wasm-simd-threaded.jsep-Bx9kLm0Q.wasm": "\0asm",
        "assets/ort.bundle.min-Q1w2E3r4.mjs": "export {}",
        "assets/games/overworld/tiles-abcdefgh.png": "png",  # public/: never hashed
        "models/wakeword/silero_vad.onnx": "onnx",
    }
    for rel, text in files.items():
        (dist / rel).parent.mkdir(parents=True, exist_ok=True)
        (dist / rel).write_text(text)
    return dist


def make_client(dist: Path | str = "/nonexistent", **overrides: Any) -> TestClient:
    overrides.setdefault("llm_provider", "mock")
    overrides.setdefault("assistant_data_dir", tempfile.mkdtemp(prefix="bmo-test-"))
    overrides.setdefault("photos_dir", tempfile.mkdtemp(prefix="bmo-photos-"))
    overrides.setdefault("backup_dir", tempfile.mkdtemp(prefix="bmo-backups-"))
    settings = Settings(_env_file=None, frontend_dist=dist, **overrides)  # type: ignore[call-arg]
    return TestClient(create_app(settings))


# --- the built screen ------------------------------------------------------------------


def test_the_screen_is_served_with_safe_caching(tmp_path: Path) -> None:
    with make_client(make_dist(tmp_path)) as c:
        index = c.get("/")
        assert index.status_code == 200 and "<title>BMO</title>" in index.text
        assert index.headers["cache-control"] == REVALIDATE  # never an old index after an update
        bundle = c.get("/assets/index-AbC_12-z.js")
        assert bundle.headers["cache-control"] == IMMUTABLE
        assert bundle.headers["content-type"].startswith("text/javascript")
        game = c.get("/assets/games/overworld/tiles-abcdefgh.png")
        assert game.status_code == 200 and game.headers["cache-control"] == REVALIDATE
        model = c.get("/models/wakeword/silero_vad.onnx")
        assert model.status_code == 200 and model.headers["cache-control"] == REVALIDATE
        # Revalidation is a cheap 304.
        again = c.get("/", headers={"if-none-match": index.headers["etag"]})
        assert again.status_code == 304


def test_onnxruntime_files_get_their_types(tmp_path: Path) -> None:
    with make_client(make_dist(tmp_path)) as c:
        wasm = c.get("/assets/ort-wasm-simd-threaded.jsep-Bx9kLm0Q.wasm")
        assert wasm.headers["content-type"] == "application/wasm"
        mjs = c.get("/assets/ort.bundle.min-Q1w2E3r4.mjs")
        assert mjs.headers["content-type"].startswith("text/javascript")


def test_single_page_fallback_never_hides_a_missing_file_or_the_api(tmp_path: Path) -> None:
    with make_client(make_dist(tmp_path)) as c:
        page = c.get("/qualquer/tela")
        assert page.status_code == 200 and "<title>BMO</title>" in page.text
        assert page.headers["cache-control"] == REVALIDATE
        assert c.get("/assets/missing-AbCdEf12.js").status_code == 404
        assert c.get("/models/wakeword/missing.onnx").status_code == 404
        api = c.get("/api/does-not-exist")
        assert api.status_code == 404 and api.headers["content-type"] == "application/json"
        assert c.get("/ws").status_code == 404
        assert c.get("/share").status_code == 404
        assert c.get("/api/health").json()["status"] == "ok"  # the API still wins


def test_route_and_cache_rules() -> None:
    assert is_app_route("jogo") and is_app_route("a/b")
    assert not is_app_route("api/x") and not is_app_route("api")
    assert not is_app_route("ws") and not is_app_route("share/abc")
    assert not is_app_route("favicon.ico") and not is_app_route("assets/x.js")
    assert cache_control("assets/index-AbC_12-z.js") == IMMUTABLE
    assert cache_control("assets/sub/index-AbC_12-z.js") == REVALIDATE
    assert cache_control("assets/logo.png") == REVALIDATE  # no hash
    assert cache_control("index.html") == REVALIDATE


# --- mocks left on in production ------------------------------------------------------


def settings(**overrides: Any) -> Settings:
    return Settings(_env_file=None, **overrides)  # type: ignore[call-arg]


def test_production_warns_about_mocks_and_simulations(tmp_path: Path) -> None:
    dist = make_dist(tmp_path)
    clean = settings(
        env="production",
        frontend_dist=dist,
        device_mode="device",
        llm_provider="groq",
        stt_provider="groq",
        tts_provider="piper",
    )
    assert production_warnings(clean, is_pi=lambda: True) == []
    noisy = settings(
        env="production",
        frontend_dist=tmp_path / "nope",
        device_mode="device",
        llm_provider="mock",
        stt_provider="mock",
        tts_provider="mock",
        power_adapter="simulated",
    )
    found = " | ".join(production_warnings(noisy, is_pi=lambda: True))
    for part in (
        "frontend/dist ausente",
        "BMO_LLM_PROVIDER=mock",
        "BMO_STT_PROVIDER=mock",
        "BMO_TTS_PROVIDER=mock",
        "BMO_POWER_ADAPTER=simulated",
    ):
        assert part in found
    browser_on_pi = settings(env="production", frontend_dist=dist, device_mode="browser")
    assert "BMO_DEVICE_MODE=browser" in production_warnings(browser_on_pi, is_pi=lambda: True)[0]
    assert production_warnings(browser_on_pi, is_pi=lambda: False) == []  # make start, a PC
    # Development uses the mocks on purpose: nothing to say.
    assert production_warnings(settings(env="development", llm_provider="mock")) == []


def test_health_lists_the_warnings(tmp_path: Path) -> None:
    with make_client(make_dist(tmp_path), env="production", tts_provider="mock") as c:
        body = c.get("/api/health").json()
    assert body["env"] == "production"
    assert any("BMO_LLM_PROVIDER=mock" in w for w in body["warnings"])
    assert any("BMO_TTS_PROVIDER=mock" in w for w in body["warnings"])
    with make_client(env="development") as c:
        assert c.get("/api/health").json()["warnings"] == []


# --- diagnostics: production and the kiosk --------------------------------------------

PI_MODEL = "Raspberry Pi 5 Model B Rev 1.0\x00"


def diag(files: dict[str, str], commands: dict[tuple[str, ...], str], **overrides: Any):
    files = {"/proc/device-tree/model": PI_MODEL, **files}
    d = Diagnostics(
        settings(**overrides),
        run=lambda cmd: commands.get(tuple(cmd)),
        read=files.get,
        has_module=lambda name: True,
        gpio_chips=lambda: [("/dev/gpiochip4", True)],
    )
    return {c["id"]: c for c in d.report()["checks"]}


LOOP = {("pgrep", "-f", "deploy/pi/kiosk.sh"): "1234\n"}


def test_kiosk_check_shows_mode_permissions_and_blanking(tmp_path: Path) -> None:
    policy = {str(KIOSK_POLICY): "{}"}
    assert diag(policy, LOOP)["kiosk"]["status"] == "ok"
    broad = diag({}, LOOP)["kiosk"]
    assert broad["status"] == "warn" and "permissões amplas" in broad["detail"]
    assert "install.sh --admin" in broad["hint"]
    stopped = diag(policy, {})["kiosk"]
    assert stopped["status"] == "warn" and "não está rodando" in stopped["detail"]
    off = diag({**policy, str(KIOSK_OFF_FLAG): ""}, {})["kiosk"]
    assert off["status"] == "info" and off["hint"] == "scripts/pi/bmo.sh kiosk on"
    maint = diag({**policy, str(MAINTENANCE_FLAG): ""}, LOOP)["kiosk"]
    assert maint["status"] == "warn" and maint["hint"] == "scripts/pi/bmo.sh maintenance off"
    idle = diag(policy, {**LOOP, ("pgrep", "-x", "swayidle"): "99\n"})["kiosk"]
    assert idle["status"] == "warn" and "swayidle" in idle["detail"]


def test_production_check(tmp_path: Path) -> None:
    dist = make_dist(tmp_path)
    dev = diag({}, {}, env="development")["production"]
    assert dev["status"] == "info"
    prod = diag({}, {}, env="production", frontend_dist=dist, llm_provider="mock")["production"]
    assert prod["status"] == "warn" and "BMO_LLM_PROVIDER=mock" in prod["detail"]
    fine = diag(
        {}, {}, env="production", frontend_dist=dist, device_mode="device", llm_provider="groq"
    )["production"]
    assert fine["status"] == "ok"


# --- secrets never reach the screen ------------------------------------------------------

REPO = Path(__file__).resolve().parents[2]
# Shapes of the provider keys BMO uses (Groq, Google for Gemini and YouTube, Tavily). Their names
# may appear in help texts; their values never.
KEY_SHAPES = (r"gsk_[A-Za-z0-9]{20,}", r"AIza[0-9A-Za-z_-]{30,}", r"tvly-[A-Za-z0-9]{20,}")


def test_no_secret_can_reach_the_frontend_bundle() -> None:
    """Only VITE_* variables are compiled into the screen: none may carry a secret, and no key
    may appear in the screen's code or in a build present here."""
    src = REPO / "frontend" / "src"
    names = set()
    for f in src.rglob("*.ts*"):
        names |= set(re.findall(r"import\.meta\.env\.(VITE_[A-Z0-9_]+)", f.read_text()))
    assert names <= {"VITE_STANDALONE"}, names
    shapes = re.compile("|".join(KEY_SHAPES))
    files = [*src.rglob("*.ts*"), *(REPO / "frontend" / "dist").rglob("*.js")]
    leaks = [str(f) for f in files if shapes.search(f.read_text(errors="replace"))]
    assert leaks == []


def test_restarts_are_bounded() -> None:
    """A client that stopped reading must not hold a restart until systemd's stop timeout."""
    from app.__main__ import GRACEFUL_SHUTDOWN_S

    unit = (REPO / "deploy" / "pi" / "bmo-backend.service").read_text()
    stop = int(re.search(r"(?m)^TimeoutStopSec=(\d+)$", unit).group(1))  # type: ignore[union-attr]
    assert 0 < GRACEFUL_SHUTDOWN_S < stop


def test_diagnostics_cli_asks_the_running_backend_first() -> None:
    """With BMO running, `make diag` / `bmo.sh diag` show its own report (screen, audio focus,
    backups, rest; BMO_ENV=production from the unit), not "backend fora do ar"."""
    import http.server
    import json
    import threading

    from app.device.diagnostics import running_report

    report = {"status": "ok", "checks": [{"id": "screen", "status": "ok"}]}

    class Handler(http.server.BaseHTTPRequestHandler):
        def do_GET(self) -> None:  # noqa: N802 (http.server's name)
            body = json.dumps(report).encode() if self.path == "/api/device/diagnostics" else b""
            self.send_response(200 if body else 404)
            self.end_headers()
            self.wfile.write(body)

        def log_message(self, *args: object) -> None:
            pass

    server = http.server.ThreadingHTTPServer(("127.0.0.1", 0), Handler)
    threading.Thread(target=server.serve_forever, daemon=True).start()
    try:
        assert running_report(server.server_port) == report
    finally:
        server.shutdown()
        server.server_close()
    # Nothing there (or not a report): the CLI falls back to its own checks.
    assert running_report(server.server_port, timeout=2) is None
