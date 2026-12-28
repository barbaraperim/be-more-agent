"""BMO resting (docs/rest-mode.md): eyes closed, a calm face, less of everything.

Four different things, never confused:

- **awake**: BMO's face, everything running;
- **resting** (this module): the assistant's ``sleeping`` state, ``app_mode: sleep``. The
  screen stays on (dimmed when the display allows it), the app, the music and what is needed
  to wake (buttons, touch, the wake word when the person turned it on) keep running;
- **screen off**: not done by BMO;
- **system off**: only Configurações → Energia (docs/power.md). Resting never powers off.

BMO rests when asked (Configurações → Descanso, or "BMO, vai dormir"), or by himself after a
configurable time with nothing happening (Nunca, 5, 10, 15, 30 minutes). Never by himself
during the game, a conversation, a recording, a photo, the settings (Wi-Fi), the Spotify
login, a backup or restore, or a shutdown. Music keeps playing.
"""

from __future__ import annotations

import json
import logging
import random
import time
from collections.abc import Callable
from pathlib import Path
from typing import Any

from app.protocol import Expression
from app.saves.store import atomic_write

log = logging.getLogger(__name__)

REST_OPTIONS = (0, 5, 10, 15, 30)  # minutes; 0 = never
PREFS_FILE = "preferences.json"

ENTER_LINES = (
    "BMO vai descansar os olhos um pouquinho.",
    "BMO não está desligado. BMO está pensando de olhos fechados.",
)
WAKE_LINES = (
    "BMO acordou!",
    "BMO estava sonhando com circuitos elétricos.",
    "Guerreiro! BMO estava economizando energia para novas aventuras.",
)
# Waking up: one face at random, for a moment (docs/faces.md). The serene one most often.
WAKE_FACES: tuple[tuple[Expression, int], ...] = (
    ("calm", 4),  # Rosto-15, sereno
    ("morning", 1),  # bom dia feliz
    ("groggy", 1),  # ainda grogue
    ("twinkly", 1),  # olhinhos brilhando
    ("excited", 1),  # animado em te ver
    ("stretching", 1),  # espreguiçando
    ("blushing", 1),  # bochechinha corada
)


class Backlight:
    """The display's backlight through ``/sys/class/backlight`` when this user may write it
    (a udev rule, docs/rest-mode.md); otherwise nothing, and the screen dims visually only
    (which may not save any power)."""

    def __init__(self, root: Path = Path("/sys/class/backlight")) -> None:
        self.root = root
        self._saved: int | None = None

    def _device(self) -> Path | None:
        try:
            devices = sorted(p for p in self.root.iterdir() if (p / "brightness").exists())
        except OSError:
            return None
        return devices[0] if devices else None

    def status(self) -> dict[str, Any]:
        dev = self._device()
        if dev is None:
            return {"control": "visual", "reason": "no_backlight"}
        if not _writable(dev / "brightness"):
            return {"control": "visual", "reason": "not_writable", "device": dev.name}
        return {"control": "backlight", "device": dev.name}

    def dim(self, percent: int) -> bool:
        dev = self._device()
        if dev is None:
            return False
        try:
            current = int((dev / "brightness").read_text().strip())
            top = int((dev / "max_brightness").read_text().strip())
            target = max(1, top * percent // 100)
            if current <= target:
                return True
            (dev / "brightness").write_text(str(target))
            self._saved = current
            return True
        except (OSError, ValueError):
            return False

    def restore(self) -> None:
        if self._saved is None:
            return
        dev = self._device()
        saved, self._saved = self._saved, None
        if dev is not None:
            try:
                (dev / "brightness").write_text(str(saved))
            except OSError:
                log.debug("backlight restore failed", exc_info=True)


def _writable(path: Path) -> bool:
    import os

    return os.access(path, os.W_OK)


class RestPolicy:
    """When BMO rests by himself, and which lines it says (occasionally)."""

    def __init__(
        self,
        prefs_dir: Path,
        *,
        default_after_min: int = 10,
        clock: Callable[[], float] = time.monotonic,
        rng: random.Random | None = None,
        enter_chance: float = 0.25,
        wake_chance: float = 0.3,
        line_gap_s: float = 2 * 3600,
    ) -> None:
        self.path = prefs_dir / PREFS_FILE
        self.default_after_min = default_after_min
        self._clock = clock
        self._rng = rng or random.Random()
        self.enter_chance = enter_chance
        self.wake_chance = wake_chance
        self.line_gap_s = line_gap_s
        self.last_activity = clock()
        self._last_line = -float("inf")

    # --- the setting ----------------------------------------------------------------------

    def _prefs(self) -> dict[str, Any]:
        try:
            data = json.loads(self.path.read_text("utf-8"))
        except (OSError, ValueError):
            return {}
        return data if isinstance(data, dict) else {}

    @property
    def after_min(self) -> int:
        value = self._prefs().get("restAfterMin", self.default_after_min)
        return value if value in REST_OPTIONS else self.default_after_min

    def set_after_min(self, minutes: int) -> None:
        if minutes not in REST_OPTIONS:
            raise ValueError("not an option")
        prefs = self._prefs()
        prefs["restAfterMin"] = minutes
        atomic_write(self.path, json.dumps(prefs))
        self.activity()

    # --- the timer ------------------------------------------------------------------------

    def activity(self) -> None:
        self.last_activity = self._clock()

    def due(self, blocked: str | None) -> bool:
        """Time to rest by himself? Anything under way (``blocked``) restarts the wait."""
        if blocked is not None:
            self.activity()
            return False
        minutes = self.after_min
        return minutes > 0 and self._clock() - self.last_activity >= minutes * 60

    # --- the lines ------------------------------------------------------------------------

    def enter_line(self, auto: bool) -> str | None:
        """Asked to rest: always the first line. By himself: only sometimes."""
        if not auto:
            self._last_line = self._clock()
            return ENTER_LINES[0]
        return self._maybe(ENTER_LINES, self.enter_chance)

    def wake_face(self) -> Expression:
        """The face for waking up: one of WAKE_FACES at random, the serene one most often."""
        faces, weights = zip(*WAKE_FACES, strict=True)
        return self._rng.choices(faces, weights=weights)[0]

    def wake_line(self) -> str | None:
        return self._maybe(WAKE_LINES, self.wake_chance)

    def _maybe(self, lines: tuple[str, ...], chance: float) -> str | None:
        now = self._clock()
        if now - self._last_line < self.line_gap_s or self._rng.random() >= chance:
            return None
        self._last_line = now
        return self._rng.choice(lines)
