"""The installer's .env migration (app/device/envmigrate.py) and the install script's shape."""

from __future__ import annotations

import os
import stat
from pathlib import Path

from app.device.envmigrate import device_wants, main, migrate, parse

REPO = Path(__file__).resolve().parents[2]
EXAMPLE = REPO / ".env.example"


def test_new_env_gets_device_values_and_restricted_lan(tmp_path: Path) -> None:
    env = tmp_path / ".env"
    report = migrate(env, EXAMPLE, device_wants("picamera2"))
    values = parse(env.read_text())
    assert report.created and report.backup is None
    assert values["BMO_DEVICE_MODE"] == "device"
    assert values["BMO_HARDWARE"] == "gpio"
    assert values["BMO_CAMERA_SOURCE"] == "picamera2"
    # Reachable on the Wi-Fi, but only the photo share pages.
    assert values["BMO_HOST"] == "0.0.0.0" and values["BMO_LAN_ACCESS"] == "share_only"
    assert stat.S_IMODE(env.stat().st_mode) == 0o600
    # The rest of the example (comments, other keys) is still there.
    assert "# Hardware adapter" in env.read_text() and "BMO_PORT=8000" in env.read_text()


def test_old_env_from_the_example_is_upgraded_keeping_secrets(tmp_path: Path) -> None:
    env = tmp_path / ".env"
    env.write_text(
        "BMO_HOST=127.0.0.1\nBMO_HARDWARE=mock\nBMO_DEVICE_MODE=browser\n"
        "GROQ_API_KEY=gsk_secret_value\nSPOTIFY_CLIENT_ID=abc123\n# my note\n"
    )
    os.chmod(env, 0o600)
    report = migrate(env, EXAMPLE, device_wants("screen"), now=0)
    text = env.read_text()
    values = parse(text)
    assert values["BMO_HARDWARE"] == "gpio" and values["BMO_DEVICE_MODE"] == "device"
    assert values["GROQ_API_KEY"] == "gsk_secret_value" and values["SPOTIFY_CLIENT_ID"] == "abc123"
    assert "# my note" in text
    assert "BMO_CAMERA_SOURCE=screen" in report.added
    assert "BMO_LAN_ACCESS=share_only" in report.added
    # The host is never opened by a migration: reported instead.
    assert values["BMO_HOST"] == "127.0.0.1"
    assert any("BMO_HOST" in a for a in report.attention)
    # A backup of the original, private.
    assert report.backup is not None and "gsk_secret_value" in report.backup.read_text()
    assert stat.S_IMODE(report.backup.stat().st_mode) == 0o600


def test_personal_choices_are_kept_and_reported(tmp_path: Path) -> None:
    env = tmp_path / ".env"
    env.write_text(
        "BMO_DEVICE_MODE=device\nBMO_HARDWARE=gpio\nBMO_CAMERA_SOURCE=screen\n"
        "BMO_GPIO_PINS=up=6,down=27,left=22,right=23,red=24,green=25,triangle=5\n"
        "BMO_HOST=0.0.0.0\nBMO_LAN_ACCESS=all\n"
    )
    report = migrate(env, EXAMPLE, device_wants("picamera2"))
    values = parse(env.read_text())
    # A USB webcam user chose "screen" on purpose? We can't know: the camera module answered
    # but "screen" is the example default, so it is upgraded.
    assert values["BMO_CAMERA_SOURCE"] == "picamera2"
    assert values["BMO_GPIO_PINS"].startswith("up=6")
    assert values["BMO_LAN_ACCESS"] == "all"  # kept...
    assert any("BMO_LAN_ACCESS=all" in a for a in report.attention)  # ...but flagged


def test_migration_is_idempotent(tmp_path: Path) -> None:
    env = tmp_path / ".env"
    migrate(env, EXAMPLE, device_wants("screen"))
    first = env.read_text()
    report = migrate(env, EXAMPLE, device_wants("screen"))
    assert not report.changed and report.backup is None
    assert env.read_text() == first
    assert list(tmp_path.glob(".env.bak-*")) == []


def test_quoted_and_exported_values(tmp_path: Path) -> None:
    env = tmp_path / ".env"
    env.write_text('export BMO_HARDWARE="mock"\nBMO_DEVICE_MODE=device # on the Pi\n')
    migrate(env, EXAMPLE, device_wants("screen"))
    values = parse(env.read_text())
    assert values["BMO_HARDWARE"] == "gpio" and values["BMO_DEVICE_MODE"] == "device"
    assert "export BMO_HARDWARE=gpio" in env.read_text()


def test_cli_never_prints_secrets(tmp_path: Path, capsys) -> None:  # type: ignore[no-untyped-def]
    env = tmp_path / ".env"
    env.write_text("GROQ_API_KEY=gsk_do_not_print\nBMO_HARDWARE=mock\n")
    code = main([str(env), "--example", str(EXAMPLE)])
    out = capsys.readouterr().out
    assert "gsk_do_not_print" not in out
    assert "BMO_HARDWARE: mock -> gpio" in out
    assert code == 3  # BMO_HOST needs a person


def test_install_script_validates_before_saying_done() -> None:
    script = (REPO / "scripts/pi/install.sh").read_text()
    # Never rebuilds blindly; checks the venv can import the system packages.
    assert "venv_ok" in script and "--system-site-packages" in script
    assert "envmigrate.py" in script
    # A summary with critical and optional parts, and a failing exit code.
    assert "SUMMARY" in script and "exit 1" in script


def test_env_and_its_backups_are_kept_private_even_when_nothing_changes(tmp_path: Path) -> None:
    """They hold the API keys and the YouTube login secret. A file copied in by hand (or an old
    backup) with 644 is closed by the next install or update, which runs the migration."""
    env = tmp_path / ".env"
    migrate(env, EXAMPLE, device_wants("screen"))
    old_backup = tmp_path / ".env.bak-voz-20261228-021447"
    old_backup.write_text("GROQ_API_KEY=x\n")
    for path in (env, old_backup):
        os.chmod(path, 0o644)
    report = migrate(env, EXAMPLE, device_wants("screen"))
    assert not report.changed and report.backup is None  # nothing to migrate...
    for path in (env, old_backup):
        assert stat.S_IMODE(path.stat().st_mode) == 0o600, path  # ...but private again
    os.chmod(env, 0o644)
    migrate(env, EXAMPLE, device_wants("screen"), dry_run=True)
    assert stat.S_IMODE(env.stat().st_mode) == 0o644  # a dry run changes nothing at all
