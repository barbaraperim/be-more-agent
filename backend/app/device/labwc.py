"""The kiosk's labwc window rule: no pointer on BMO's face (scripts/pi/install.sh, bmo.sh).

At boot the kiosk window opens under labwc's arrow, and the page's ``cursor: none`` only takes
over once the pointer moves or the screen is touched (seen on the Pi 5, 2026-12-28). labwc's
``HideCursor`` action, run by a window rule when the kiosk window opens, hides it from the
start. Chromium gets the ``bmo-kiosk`` app id from ``--class`` (deploy/pi/kiosk.sh). The
pointer comes back with the next mouse move, and the page hides it again.

The rule goes in the user's ``~/.config/labwc/rc.xml``, which labwc merges with the system one
(Raspberry Pi OS starts it with ``--merge-config``). Only BMO's block is added or removed; the
rest of the file stays as it is, a backup is made first, and nothing is written unless the
result is valid XML. Run with the system Python (it imports nothing from the app)::

    python3 backend/app/device/labwc.py add|remove|check ~/.config/labwc/rc.xml
"""

from __future__ import annotations

import os
import re
import shutil
import sys
import time
import xml.etree.ElementTree as ET
from pathlib import Path

APP_ID = "bmo-kiosk"
MARK = "BMO kiosk"
BLOCK = (
    f"\t<!-- {MARK} (scripts/pi/install.sh): no pointer when its window opens -->\n"
    "\t<windowRules>\n"
    f'\t\t<windowRule identifier="{APP_ID}">\n'
    '\t\t\t<action name="HideCursor" />\n'
    "\t\t</windowRule>\n"
    "\t</windowRules>\n"
)
NEW_FILE = '<?xml version="1.0"?>\n<labwc_config>\n' + BLOCK + "</labwc_config>\n"

_RULE = re.compile(r'<windowRule\b[^>]*\bidentifier="' + APP_ID + '"')
_CLOSE = re.compile(r"</(openbox_config|labwc_config)>\s*$")
_OUR_COMMENT = re.compile(r"[ \t]*<!-- " + MARK + r" .*?-->[ \t]*\n?", re.S)
_ANY_RULE = re.compile(
    r'[ \t]*<windowRule\b[^>]*\bidentifier="'
    + APP_ID
    + r'"[^>]*?(?:/>|>.*?</windowRule>)[ \t]*\n?',
    re.S,
)
_EMPTY_RULES = re.compile(r"[ \t]*<windowRules>\s*</windowRules>[ \t]*\n?")


def has_rule(text: str) -> bool:
    return bool(_RULE.search(text))


def add_rule(text: str) -> str | None:
    """The file with BMO's rule (unchanged when it is already there), or None when it is not a
    labwc config this can change safely."""
    if has_rule(text):
        return text
    if not text.strip():
        return NEW_FILE
    close = _CLOSE.search(text)
    if close is None:
        return None
    before = text[: close.start()]
    if not before.endswith("\n"):
        before += "\n"
    return before + BLOCK + text[close.start() :]


def remove_rule(text: str) -> str:
    """The file without BMO's rule, even if another tool reformatted it."""
    out = _ANY_RULE.sub("", text)
    out = _OUR_COMMENT.sub("", out)
    return _EMPTY_RULES.sub("", out)


def is_valid(text: str) -> bool:
    try:
        ET.fromstring(text.encode())
    except ET.ParseError:
        return False
    return True


def main(argv: list[str]) -> int:
    if len(argv) != 3 or argv[1] not in ("add", "remove", "check"):
        print("uso: labwc.py add|remove|check RC_XML", file=sys.stderr)
        return 2
    action, path = argv[1], Path(argv[2])
    text = path.read_text() if path.exists() else ""
    if action == "check":
        return 0 if has_rule(text) else 1
    new = add_rule(text) if action == "add" else remove_rule(text)
    if new is None or not is_valid(new):
        print(f"{path}: formato inesperado, nada mudou", file=sys.stderr)
        return 3
    if new == text:
        return 0
    path.parent.mkdir(parents=True, exist_ok=True)
    if text:
        backup = path.with_name(f"{path.name}.bak-{time.strftime('%Y%m%d-%H%M%S')}")
        shutil.copy2(path, backup)
        print(f"backup: {path} -> {backup}")
    tmp = path.with_name(path.name + ".tmp")
    tmp.write_text(new)
    os.replace(tmp, path)
    print(f"{path}: regra do cursor {'adicionada' if action == 'add' else 'removida'}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main(sys.argv))
