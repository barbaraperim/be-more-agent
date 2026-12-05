"""BMO's physical buttons and how they become game buttons.

The printed body has a yellow D-pad, a big red button, a green circle and a blue triangle.
Games and the protocol keep the semantic buttons (A, B, START, SELECT); a GPIO adapter
reports physical presses here. Same rule as the screen (frontend/src/services/input.ts):

- red = A, green = B, the D-pad = the directions;
- a short tap on the triangle = SELECT (press + release on release);
- holding the triangle for ``TRIANGLE_HOLD_S`` = START (press at the threshold, release
  when let go).
"""

from __future__ import annotations

import threading
from collections.abc import Callable
from typing import Literal

from app.protocol import ButtonAction, ButtonName

PhysicalButton = Literal["up", "down", "left", "right", "red", "green", "triangle"]

TRIANGLE_HOLD_S = 0.6

DIRECT: dict[str, ButtonName] = {
    "up": "up",
    "down": "down",
    "left": "left",
    "right": "right",
    "red": "a",
    "green": "b",
}

Emit = Callable[[ButtonName, ButtonAction], None]
# Starts a timer and returns a cancel function (injectable for tests).
StartTimer = Callable[[float, Callable[[], None]], Callable[[], None]]


def _thread_timer(seconds: float, fn: Callable[[], None]) -> Callable[[], None]:
    timer = threading.Timer(seconds, fn)
    timer.daemon = True
    timer.start()
    return timer.cancel


class PhysicalButtons:
    """Thread-safe: gpiozero calls back from its own threads."""

    def __init__(self, emit: Emit, start_timer: StartTimer = _thread_timer) -> None:
        self._emit = emit
        self._start_timer = start_timer
        self._lock = threading.Lock()
        self._cancel: Callable[[], None] | None = None
        self._down = False
        self._held = False

    def handle(self, button: PhysicalButton, action: ButtonAction) -> None:
        if button != "triangle":
            self._emit(DIRECT[button], action)
            return
        if action == "press":
            with self._lock:
                if self._down:
                    return
                self._down, self._held = True, False
                self._cancel = self._start_timer(TRIANGLE_HOLD_S, self._on_hold)
            return
        with self._lock:
            if not self._down:
                return
            self._down = False
            held = self._held
            cancel, self._cancel = self._cancel, None
        if held:
            self._emit("start", "release")
        else:
            if cancel:
                cancel()
            self._emit("select", "press")
            self._emit("select", "release")

    def _on_hold(self) -> None:
        with self._lock:
            if not self._down:
                return
            self._held = True
        self._emit("start", "press")
