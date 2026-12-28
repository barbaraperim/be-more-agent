"""Bring a ``.env`` up to date for the Raspberry Pi without losing anything (scripts/pi/install.sh).

Run by the installer with the system Python, before or after the venv exists, so this file
imports nothing from the app::

    python3 backend/app/device/envmigrate.py .env --example .env.example [--camera picamera2]

Rules (docs/raspberry-pi.md §3):

- A missing ``.env`` is created from ``.env.example`` with the device values.
- A key that is missing gets the device value (appended, never reordered).
- A key whose value is still the development default from ``.env.example`` (``mock``,
  ``browser``...) is switched to the device value: that value was never a choice.
- Any other value is somebody's choice and is kept; if it differs from what the device needs,
  it is reported as needing attention, never overwritten.
- Secrets (keys, tokens, client ids) are never read for anything but their presence, never
  printed, never changed.
- Before any change the old file is copied to ``.env.bak-<timestamp>`` (mode 600).

The network never opens wider by itself: ``BMO_HOST`` is only set to ``0.0.0.0`` in a new
file, together with ``BMO_LAN_ACCESS=share_only`` (other machines then reach only the photo
share pages). An existing ``BMO_HOST`` is never changed; ``BMO_LAN_ACCESS=all`` is reported.
"""

from __future__ import annotations

import argparse
import os
import re
import shutil
import sys
import time
from dataclasses import dataclass, field
from pathlib import Path

_LINE = re.compile(r"^\s*(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=(.*)$")


@dataclass(frozen=True)
class Want:
    key: str
    value: str
    # Values that are only the development default: safe to replace with ``value``.
    replace: frozenset[str] = frozenset()
    why: str = ""


@dataclass
class Report:
    created: bool = False
    added: list[str] = field(default_factory=list)  # "KEY=value"
    upgraded: list[str] = field(default_factory=list)  # "KEY: old -> new"
    attention: list[str] = field(default_factory=list)  # human sentences (pt-BR)
    backup: Path | None = None

    @property
    def changed(self) -> bool:
        return self.created or bool(self.added or self.upgraded)


def device_wants(camera: str, pins: str | None = None) -> list[Want]:
    wants = [
        Want("BMO_DEVICE_MODE", "device", frozenset({"browser", ""}), "modo de dispositivo"),
        Want("BMO_HARDWARE", "gpio", frozenset({"mock", ""}), "botões físicos"),
        Want(
            "BMO_CAMERA_SOURCE",
            camera,
            frozenset({"screen", ""}) if camera == "picamera2" else frozenset({""}),
            "câmera",
        ),
        Want("BMO_LAN_ACCESS", "share_only", frozenset({""}), "acesso pela rede"),
    ]
    if pins:
        wants.append(Want("BMO_GPIO_PINS", pins, frozenset({""}), "pinos dos botões"))
    return wants


def parse(text: str) -> dict[str, str]:
    values: dict[str, str] = {}
    for line in text.splitlines():
        m = _LINE.match(line)
        if m:
            values[m.group(1)] = _unquote(m.group(2).strip())
    return values


def _unquote(value: str) -> str:
    if len(value) >= 2 and value[0] == value[-1] and value[0] in "'\"":
        return value[1:-1]
    return value.split(" #", 1)[0].strip()


def _set(text: str, key: str, value: str) -> str:
    """Replace the first ``KEY=`` line, or append one. Comments and order are kept."""
    pattern = re.compile(rf"^(\s*(?:export\s+)?){re.escape(key)}\s*=.*$", re.MULTILINE)
    if pattern.search(text):
        return pattern.sub(lambda m: f"{m.group(1)}{key}={value}", text, count=1)
    if text and not text.endswith("\n"):
        text += "\n"
    return text + f"{key}={value}\n"


def migrate(
    env: Path,
    example: Path,
    wants: list[Want],
    *,
    now: float | None = None,
    dry_run: bool = False,
) -> Report:
    report = Report()
    if env.exists():
        original = env.read_text(encoding="utf-8")
    else:
        original = example.read_text(encoding="utf-8") if example.exists() else ""
        report.created = True
    text = original
    current = parse(text)

    if report.created:
        # A new file starts from the example's development defaults: every wanted key wins,
        # and the photo share pages become reachable on the Wi-Fi (and nothing else).
        for w in wants:
            if current.get(w.key) != w.value:
                text = _set(text, w.key, w.value)
        if current.get("BMO_HOST") in (None, "", "127.0.0.1"):
            text = _set(text, "BMO_HOST", "0.0.0.0")
        text = _set(text, "BMO_LAN_ACCESS", "share_only")
    else:
        for w in wants:
            old = current.get(w.key)
            if old is None:
                text = _set(text, w.key, w.value)
                report.added.append(f"{w.key}={w.value}")
            elif old == w.value:
                continue
            elif old in w.replace:
                text = _set(text, w.key, w.value)
                report.upgraded.append(f"{w.key}: {old or '(vazio)'} -> {w.value}")
            else:
                report.attention.append(
                    f"{w.key}={old} foi mantido ({w.why}); o dispositivo usaria {w.value}."
                )
        final = parse(text)
        if final.get("BMO_LAN_ACCESS") == "all":
            report.attention.append(
                "BMO_LAN_ACCESS=all deixa qualquer aparelho da rede usar a API e a tela: "
                "no BMO use share_only."
            )
        if final.get("BMO_HOST", "127.0.0.1") in ("127.0.0.1", "localhost", "::1"):
            report.attention.append(
                "BMO_HOST=127.0.0.1: o QR code de fotos não abre no celular. Para liberar só "
                "as páginas de fotos na rede, use BMO_HOST=0.0.0.0 com BMO_LAN_ACCESS=share_only."
            )

    if not dry_run:
        _keep_private(env)  # also when nothing changes: a file copied in by hand
    if text == original and not report.created:
        return report
    if dry_run:
        return report
    if env.exists():
        stamp = time.strftime("%Y%m%d-%H%M%S", time.localtime(now))
        backup = env.with_name(f"{env.name}.bak-{stamp}")
        shutil.copy2(env, backup)
        os.chmod(backup, 0o600)
        report.backup = backup
    tmp = env.with_name(env.name + ".tmp")
    fd = os.open(tmp, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600)
    with os.fdopen(fd, "w", encoding="utf-8") as f:
        f.write(text)
        f.flush()
        os.fsync(f.fileno())
    os.replace(tmp, env)
    os.chmod(env, 0o600)
    return report


def _keep_private(env: Path) -> None:
    """The .env and its backups hold the API keys and OAuth secrets: this user only."""
    for path in (env, *env.parent.glob(env.name + ".bak*")):
        try:
            if path.is_file() and path.stat().st_mode & 0o077:
                os.chmod(path, 0o600)
        except OSError:  # pragma: no cover - not ours to fix; diag shows the mode
            pass


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(description=__doc__.split("\n", 1)[0])
    ap.add_argument("env", type=Path)
    ap.add_argument("--example", type=Path, required=True)
    ap.add_argument("--camera", choices=("screen", "picamera2"), default="screen")
    ap.add_argument("--dry-run", action="store_true")
    args = ap.parse_args(argv)
    report = migrate(args.env, args.example, device_wants(args.camera), dry_run=args.dry_run)
    if report.created:
        print(f"criado {args.env} (modo dispositivo, câmera: {args.camera})")
    for item in report.added:
        print(f"  + {item}")
    for item in report.upgraded:
        print(f"  ~ {item}")
    if report.backup:
        print(f"  cópia de segurança: {report.backup}")
    if not report.changed:
        print(f"{args.env}: nada a mudar")
    for item in report.attention:
        print(f"  ! {item}")
    # 3: worked, but something needs a person (the installer shows it in the summary).
    return 3 if report.attention else 0


if __name__ == "__main__":
    sys.exit(main())
