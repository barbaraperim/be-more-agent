"""The kiosk (deploy/pi/kiosk.sh), run for real with a fake Chromium and a fake backend: the
waiting page, the duplicate guard, the switches, the watchdog, the narrow permissions, and
never a flag that weakens Chromium's security. Plus the files it relies on: the waiting page,
the Chromium policy and the systemd unit (docs/production.md)."""

from __future__ import annotations

import contextlib
import json
import os
import re
import shutil
import signal
import socket
import subprocess
import time
from collections.abc import Callable, Iterator
from pathlib import Path

import pytest

REPO = Path(__file__).resolve().parents[2]
KIOSK = REPO / "deploy" / "pi" / "kiosk.sh"
START_PAGE = REPO / "deploy" / "pi" / "kiosk-start.html"
pytestmark = pytest.mark.skipif(
    shutil.which("bash") is None or shutil.which("flock") is None, reason="needs bash and flock"
)

Start = Callable[..., subprocess.Popen]

# Flags that would weaken Chromium (or open it to other programs): never in the kiosk.
FORBIDDEN = (
    "--no-sandbox",
    "--disable-setuid-sandbox",
    "--disable-gpu-sandbox",
    "--disable-web-security",
    "--ignore-certificate-errors",
    "--allow-running-insecure-content",
    "--unsafely-treat-insecure-origin-as-secure",
    "--remote-debugging-port",
    "--remote-debugging-pipe",
    "--disable-site-isolation-trials",
)


def write_stub(bins: Path, name: str, body: str) -> None:
    p = bins / name
    p.write_text("#!/bin/bash\n" + body + "\n")
    p.chmod(0o755)


@pytest.fixture
def fake(tmp_path: Path) -> dict[str, str]:
    """A session: fake Chromium (records its arguments), fake backend (curl), journal (file)."""
    bins = tmp_path / "bin"
    bins.mkdir()
    write_stub(
        bins,
        "chromium",
        'echo "$*" >>"$FAKE_CHROMIUM_LOG"\n'
        "trap 'kill $s 2>/dev/null; exit 0' TERM\n"
        'sleep "${FAKE_CHROMIUM_SLEEP:-30}" & s=$!\nwait $s',
    )
    # The backend: down unless FAKE_HEALTH holds a body.
    write_stub(bins, "curl", '[[ -n "${FAKE_HEALTH:-}" ]] || exit 7\necho "$FAKE_HEALTH"')
    write_stub(bins, "systemd-cat", 'cat >>"$FAKE_JOURNAL"')
    runtime = tmp_path / "run"
    runtime.mkdir()
    home = tmp_path / "home"
    home.mkdir()
    (tmp_path / "chromium.log").write_text("")
    return {
        "PATH": f"{bins}:/usr/bin:/bin",
        "HOME": str(home),
        "XDG_RUNTIME_DIR": str(runtime),
        "WAYLAND_DISPLAY": "wayland-test",
        "FAKE_CHROMIUM_LOG": str(tmp_path / "chromium.log"),
        "FAKE_JOURNAL": str(tmp_path / "journal.log"),
        "BMO_CHROMIUM_POLICY": str(tmp_path / "no-policy.json"),
        "BMO_KIOSK_WAIT_S": "1",
        "BMO_KIOSK_TICK_S": "1",
        "BMO_KIOSK_WATCHDOG_S": "0",
        "LANG": "C.UTF-8",
    }


@pytest.fixture
def kiosk(fake: dict[str, str]) -> Iterator[Start]:
    procs: list[subprocess.Popen] = []

    def start(**extra: str) -> subprocess.Popen:
        p = subprocess.Popen(
            ["bash", str(KIOSK)],
            env={**fake, **extra},
            stdout=subprocess.PIPE,
            stderr=subprocess.PIPE,
            text=True,
            start_new_session=True,
        )
        procs.append(p)
        return p

    yield start
    for p in procs:
        with contextlib.suppress(ProcessLookupError):
            os.killpg(p.pid, signal.SIGKILL)
        p.wait(timeout=10)


def launches(env: dict[str, str]) -> list[str]:
    return Path(env["FAKE_CHROMIUM_LOG"]).read_text().splitlines()


def wait_until(check, timeout: float = 8.0) -> bool:
    end = time.monotonic() + timeout
    while time.monotonic() < end:
        if check():
            return True
        time.sleep(0.1)
    return False


def print_command(env: dict[str, str]) -> str:
    out = subprocess.run(
        ["bash", str(KIOSK), "--print"], env=env, capture_output=True, text=True, timeout=30
    )
    assert out.returncode == 0, out.stderr
    return out.stdout


# --- the command ---------------------------------------------------------------------------


def test_permissions_are_narrow_once_the_policy_is_installed(
    fake: dict[str, str], tmp_path: Path
) -> None:
    broad = print_command(fake)
    assert "--use-fake-ui-for-media-stream" in broad and "flags amplas" in broad
    policy = tmp_path / "bmo-kiosk.json"
    policy.write_text("{}")
    narrow = print_command({**fake, "BMO_CHROMIUM_POLICY": str(policy)})
    assert "--use-fake-ui-for-media-stream" not in narrow
    assert "--autoplay-policy" not in narrow
    assert "política do Chromium" in narrow


def test_display_detection(fake: dict[str, str]) -> None:
    assert "--ozone-platform=wayland" in print_command(fake)
    x11 = {k: v for k, v in fake.items() if k != "WAYLAND_DISPLAY"} | {"DISPLAY": ":0"}
    assert "--ozone-platform=x11" in print_command(x11)
    # Started over SSH: the session's own Wayland socket is found.
    runtime = Path(fake["XDG_RUNTIME_DIR"])
    sock_path = runtime / "wayland-0"
    sock = socket.socket(socket.AF_UNIX)
    sock.bind(str(sock_path))
    try:
        ssh = {k: v for k, v in fake.items() if k != "WAYLAND_DISPLAY"}
        assert "Wayland (wayland-0" in print_command(ssh)
    finally:
        sock.close()


def test_never_weakens_chromium(fake: dict[str, str]) -> None:
    source = KIOSK.read_text()
    for cmd in (print_command(fake), source):
        for flag in FORBIDDEN:
            assert flag not in cmd, flag
    command = print_command(fake)
    assert "--kiosk" in command
    assert "--class=bmo-kiosk" in command  # the app id labwc's pointer rule matches
    # A persistent profile (Spotify's Widevine, the game's browser copies), not a temporary one.
    assert f"--user-data-dir={fake['HOME']}/.config/bmo-kiosk" in command


# --- the loop ------------------------------------------------------------------------------


def test_backend_down_opens_the_waiting_page_and_one_loop_only(
    kiosk: Start, fake: dict[str, str]
) -> None:
    first = kiosk()
    assert wait_until(lambda: launches(fake)), first.stderr
    url = launches(fake)[0].split()[-1]
    assert url.startswith("file://") and "kiosk-start.html?app=" in url
    assert "app=http%3A%2F%2F127.0.0.1%3A8000%2F%3Fkiosk" in url
    second = kiosk()
    assert second.wait(timeout=10) == 0
    assert "already running" in second.stderr.read()
    assert len(launches(fake)) == 1
    journal = Path(fake["FAKE_JOURNAL"]).read_text()
    assert "página de espera" in journal and "flags amplas" in journal


def test_backend_up_opens_bmo_directly(kiosk: Start, fake: dict[str, str]) -> None:
    kiosk(FAKE_HEALTH='{"status":"ok","clients":1}')
    assert wait_until(lambda: launches(fake))
    assert launches(fake)[0].split()[-1] == "http://127.0.0.1:8000/?kiosk"


def test_switches_off_and_maintenance(kiosk: Start, fake: dict[str, str]) -> None:
    conf = Path(fake["HOME"]) / ".config" / "bmo"
    conf.mkdir(parents=True)
    (conf / "kiosk-off").touch()
    kiosk(FAKE_HEALTH='{"clients":1}')
    time.sleep(2.5)
    assert launches(fake) == []  # off: no Chromium, the desktop shows
    (conf / "maintenance").touch()
    (conf / "kiosk-off").unlink()
    assert wait_until(lambda: launches(fake))
    assert "kiosk-start.html?mode=maintenance" in launches(fake)[0]
    (conf / "maintenance").unlink()  # the loop closes the maintenance page by itself
    assert wait_until(lambda: len(launches(fake)) >= 2)
    assert launches(fake)[1].split()[-1] == "http://127.0.0.1:8000/?kiosk"


def test_a_killed_loop_never_blocks_the_next_one(kiosk: Start, fake: dict[str, str]) -> None:
    """bmo.sh kiosk restart kills the loop and starts another at once. What the old loop started
    (its sleep, the journal pipe, Chromium) must not keep the lock: on the Pi the new loop said
    "already running" and the screen stayed on the desktop."""
    first = kiosk(FAKE_HEALTH='{"clients":1}', BMO_KIOSK_TICK_S="5")
    assert wait_until(lambda: launches(fake))
    os.kill(first.pid, signal.SIGKILL)  # the loop only: its children live on for a while
    first.wait(timeout=5)
    second = kiosk(FAKE_HEALTH='{"clients":1}')
    assert wait_until(lambda: len(launches(fake)) >= 2), second.stderr
    assert second.poll() is None  # running, not "already running"


def test_watchdog_reopens_a_screen_that_never_connects(kiosk: Start, fake: dict[str, str]) -> None:
    kiosk(FAKE_HEALTH='{"status":"ok","clients":0}', BMO_KIOSK_WATCHDOG_S="2")
    assert wait_until(lambda: len(launches(fake)) >= 2, timeout=12)
    assert "nenhuma tela conectada" in Path(fake["FAKE_JOURNAL"]).read_text()


def test_a_crashing_chromium_is_reopened(kiosk: Start, fake: dict[str, str]) -> None:
    kiosk(FAKE_HEALTH='{"clients":1}', FAKE_CHROMIUM_SLEEP="0")
    assert wait_until(lambda: len(launches(fake)) >= 2, timeout=12)
    assert "Chromium saiu" in Path(fake["FAKE_JOURNAL"]).read_text()


# --- the files it relies on ----------------------------------------------------------------


def test_waiting_page_is_offline_and_opens_only_bmo() -> None:
    html = START_PAGE.read_text()
    assert not re.search(r"""(src|href)=["']?https?:""", html)  # nothing from the network
    assert "url.protocol === 'http:'" in html
    assert "url.hostname === '127.0.0.1' || url.hostname === 'localhost'" in html
    assert "mode: 'no-cors'" in html  # no CORS opening on the backend needed


def test_pages_are_portuguese_and_never_offer_a_translation() -> None:
    """Chromium showed its translate bubble over BMO's face on the Pi (the page said "en")."""
    for page in (START_PAGE, REPO / "frontend" / "index.html"):
        html = page.read_text()
        assert '<html lang="pt-BR" translate="no">' in html, page
        assert '<meta name="google" content="notranslate" />' in html, page


def test_chromium_policy_names_only_bmo() -> None:
    raw = (REPO / "deploy" / "pi" / "chromium-policy.json").read_text()
    policy = json.loads(raw.replace("@PORT@", "8000"))
    keys = {"AudioCaptureAllowedUrls", "VideoCaptureAllowedUrls", "AutoplayAllowlist"}
    assert set(policy) == keys
    for urls in policy.values():
        assert urls == ["http://127.0.0.1:8000", "http://localhost:8000"]


def test_backend_unit_restarts_forever_and_stays_unprivileged() -> None:
    unit = (REPO / "deploy" / "pi" / "bmo-backend.service").read_text()
    lines = dict(line.split("=", 1) for line in unit.splitlines() if "=" in line and line[0] != "#")
    assert lines["Restart"] == "always" and lines["StartLimitIntervalSec"] == "0"
    assert lines["NoNewPrivileges"] == "yes"
    assert lines["ExecStart"] == "@REPO@/backend/.venv/bin/python -m app"
    assert "User" not in lines and "Nice" not in lines
    assert "network-online" not in unit.split("[Service]")[0].split("After=")[-1]
