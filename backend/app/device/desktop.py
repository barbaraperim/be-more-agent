"""The Pi's desktop behind the kiosk: BMO's face as the wallpaper, no icons (install.sh, bmo.sh).

The desktop shows for a few seconds at boot, before the kiosk opens, and whenever the kiosk is
off. Raspberry Pi OS draws it with ``pcmanfm --desktop``, which reads one file per screen,
``~/.config/pcmanfm/default/desktop-items-<output>.conf`` (``DSI-2`` for the Freenove screen),
over the system's ``/etc/xdg/pcmanfm/default``. This sets only BMO's keys in those files: the
wallpaper (``deploy/pi/wallpaper.png``, the face of the kiosk's waiting page, 800x480), the
same green behind it, and the trash, drives, home and documents icons off. Every other key
stays, a backup is made first, and running it again changes nothing. ``remove`` takes BMO's
keys out (the system's defaults come back) and leaves the rest. Run with the system Python (it
imports nothing from the app)::

    python3 backend/app/device/desktop.py apply CONFIG_DIR WALLPAPER OUTPUT...
    python3 backend/app/device/desktop.py remove|check CONFIG_DIR WALLPAPER   (every screen)
"""

from __future__ import annotations

import os
import shutil
import sys
import time
from pathlib import Path

SECTION = "[*]"
# Same green as deploy/pi/kiosk-start.html (and the wallpaper's own background).
BACKGROUND = "#9fe3c9"
NO_ICONS = {"show_trash": "0", "show_mounts": "0", "show_documents": "0", "show_home": "0"}


def wanted(wallpaper: str) -> dict[str, str]:
    return {
        "wallpaper": wallpaper,
        "wallpaper_mode": "crop",
        "wallpaper_common": "1",
        "desktop_bg": BACKGROUND,
        **NO_ICONS,
    }


def _split(text: str) -> tuple[list[str], list[str], list[str]]:
    """Lines before ``[*]``, inside it, and from the next section on."""
    lines = text.splitlines()
    try:
        start = lines.index(SECTION)
    except ValueError:
        return lines, [], []
    end = next((i for i in range(start + 1, len(lines)) if lines[i].startswith("[")), len(lines))
    return lines[:start], lines[start + 1 : end], lines[end:]


def _key(line: str) -> str | None:
    if "=" not in line or line.lstrip().startswith(("#", ";")):
        return None
    return line.split("=", 1)[0].strip()


def _join(before: list[str], body: list[str], after: list[str]) -> str:
    while body and not body[-1].strip():
        body = body[:-1]
    parts = [*before, SECTION, *body]
    if after:
        parts += ["", *after]
    return "\n".join(parts).strip("\n") + "\n"


def apply(text: str, wallpaper: str) -> str:
    """The file with BMO's keys set (unchanged when they already are)."""
    keys = wanted(wallpaper)
    before, body, after = _split(text)
    seen: set[str] = set()
    out = []
    for line in body:
        k = _key(line)
        if k in keys:
            if k in seen:
                continue
            seen.add(k)
            out.append(f"{k}={keys[k]}")
        else:
            out.append(line)
    out += [f"{k}={v}" for k, v in keys.items() if k not in seen]
    new = _join(before, out, after)
    return text if new == text else new


def remove(text: str, wallpaper: str) -> str:
    """The file without BMO's keys: only those still holding BMO's values go."""
    keys = wanted(wallpaper)
    before, body, after = _split(text)
    ours = {f"{k}={v}" for k, v in keys.items()}
    out = [line for line in body if line.strip() not in ours]
    if not any(line.strip() for line in out) and not before and not after:
        return ""
    new = _join(before, out, after)
    return text if new == text else new


def is_applied(text: str, wallpaper: str) -> bool:
    return apply(text, wallpaper) == text and bool(text)


def _write(path: Path, text: str, new: str) -> None:
    if text:
        backup = path.with_name(f"{path.name}.bak-{time.strftime('%Y%m%d-%H%M%S')}")
        shutil.copy2(path, backup)
        print(f"backup: {path} -> {backup}")
    if not new:
        path.unlink()
        return
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_name(path.name + ".tmp")
    tmp.write_text(new)
    os.replace(tmp, path)


def main(argv: list[str]) -> int:
    if len(argv) < 4 or argv[1] not in ("apply", "remove", "check"):
        usage = "uso: desktop.py apply|remove|check CONFIG_DIR WALLPAPER [OUTPUT...]"
        print(usage, file=sys.stderr)
        return 2
    action, folder, wallpaper, outputs = argv[1], Path(argv[2]), argv[3], argv[4:]
    if outputs:
        files = [folder / f"desktop-items-{o}.conf" for o in dict.fromkeys(outputs)]
    elif action == "apply":
        print("desktop.py apply: diga para quais telas (OUTPUT...)", file=sys.stderr)
        return 2
    else:  # remove/check: every screen's file there is
        files = sorted(folder.glob("desktop-items-*.conf"))
    if action == "check":
        return 0 if any(f.exists() and is_applied(f.read_text(), wallpaper) for f in files) else 1
    changed = 0
    for f in files:
        text = f.read_text() if f.exists() else ""
        if action == "remove" and not text:
            continue
        new = apply(text, wallpaper) if action == "apply" else remove(text, wallpaper)
        if new != text:
            _write(f, text, new)
            changed += 1
    if changed:
        what = "fundo do BMO, sem ícones" if action == "apply" else "fundo do sistema de volta"
        print(f"área de trabalho: {what} ({changed} tela(s))")
    return 0


if __name__ == "__main__":
    raise SystemExit(main(sys.argv))
