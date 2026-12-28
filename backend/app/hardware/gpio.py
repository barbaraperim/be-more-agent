"""BMO's physical buttons on the Raspberry Pi, through gpiozero (``BMO_HARDWARE=gpio``).

Each button is wired between a GPIO pin and ground; the internal pull-up keeps the pin high,
so a press pulls it low. The pin map is configuration (``BMO_GPIO_PINS``, BCM numbers), the
default below is only a suggestion (docs/raspberry-pi.md has the wiring table).

gpiozero is imported lazily: the backend runs anywhere, and tests pass a fake ``Button``.
On Raspberry Pi OS it comes from apt (``python3-gpiozero``, with ``lgpio`` on the Pi 5).
"""

from __future__ import annotations

import logging
import threading
import time
from collections import deque
from collections.abc import Callable
from typing import Any, get_args

from app.hardware.base import ButtonCallback
from app.hardware.buttons import TRIANGLE_HOLD_S, PhysicalButton, PhysicalButtons
from app.protocol import ButtonAction, ButtonName

log = logging.getLogger(__name__)

# BCM numbers. Free pins on a Pi 5 that avoid I2C, SPI, UART and I2S (audio HATs).
DEFAULT_PINS = "up=17,down=27,left=22,right=23,red=24,green=25,triangle=5"
PHYSICAL: tuple[PhysicalButton, ...] = get_args(PhysicalButton)
# The last presses, for GET /api/device/buttons and `bmo.sh buttons` (wiring checks).
RECENT_MAX = 64


class GpioUnavailable(RuntimeError):
    pass


def parse_pins(spec: str) -> dict[PhysicalButton, int]:
    """``"up=17,down=27,..."`` → ``{"up": 17, ...}``. Every button once, every pin once."""
    pins: dict[PhysicalButton, int] = {}
    for item in spec.split(","):
        if not item.strip():
            continue
        name, sep, value = item.partition("=")
        name = name.strip().lower()
        if not sep or name not in PHYSICAL:
            raise ValueError(f"unknown button in BMO_GPIO_PINS: {item.strip()!r}")
        try:
            pin = int(value)
        except ValueError:
            raise ValueError(f"not a pin number in BMO_GPIO_PINS: {item.strip()!r}") from None
        if not 2 <= pin <= 27:
            raise ValueError(f"BCM pin out of range (2-27): {item.strip()!r}")
        if name in pins:
            raise ValueError(f"BMO_GPIO_PINS declares {name!r} twice")
        if pin in pins.values():
            other = next(b for b, p in pins.items() if p == pin)
            raise ValueError(f"BMO_GPIO_PINS uses GPIO{pin} for both {other!r} and {name!r}")
        pins[name] = pin  # type: ignore[index]
    missing = [b for b in PHYSICAL if b not in pins]
    if missing:
        raise ValueError(f"BMO_GPIO_PINS is missing: {', '.join(missing)}")
    return pins


def _gpiozero_button() -> Callable[..., Any]:
    try:
        from gpiozero import Button  # type: ignore[import-not-found]
    except ImportError as exc:  # pragma: no cover - depends on the machine
        raise GpioUnavailable(
            "gpiozero is not installed (on the Pi: sudo apt install python3-gpiozero, and "
            "create the venv with --system-site-packages)"
        ) from exc
    return Button  # type: ignore[no-any-return]


class GpioHardware:
    def __init__(
        self,
        pins: dict[PhysicalButton, int],
        *,
        bounce_s: float = 0.03,
        button_factory: Callable[..., Any] | None = None,
    ) -> None:
        self.pins = pins
        self._bounce = bounce_s
        self._factory = button_factory
        self._buttons: dict[PhysicalButton, Any] = {}
        self._physical: PhysicalButtons | None = None
        # What the pins did ("edge": a physical button) and what BMO got ("event": a, b,
        # select, start...), newest last. Button names and times only.
        self._recent: deque[dict[str, Any]] = deque(maxlen=RECENT_MAX)
        self._recent_lock = threading.Lock()
        self._seq = 0

    def _record(self, kind: str, button: str, action: str) -> None:
        with self._recent_lock:
            self._seq += 1
            self._recent.append(
                {
                    "seq": self._seq,
                    "t": time.time(),
                    "kind": kind,
                    "button": button,
                    "action": action,
                }
            )

    def start(self, on_button: ButtonCallback) -> None:
        factory = self._factory or _gpiozero_button()

        def emit(button: ButtonName, action: ButtonAction) -> None:
            self._record("event", button, action)
            on_button(button, action)

        physical = PhysicalButtons(emit)
        self._physical = physical

        def edge(name: PhysicalButton, action: ButtonAction) -> None:
            self._record("edge", name, action)
            physical.handle(name, action)

        try:
            for name, pin in self.pins.items():
                button = factory(pin, pull_up=True, bounce_time=self._bounce)
                # gpiozero calls these from its own thread; PhysicalButtons is thread-safe
                # and the runtime hops onto the event loop.
                button.when_pressed = lambda _b=None, n=name: edge(n, "press")
                button.when_released = lambda _b=None, n=name: edge(n, "release")
                self._buttons[name] = button
        except Exception as exc:
            self.stop()
            raise GpioUnavailable(f"could not open the GPIO pins: {exc}") from exc
        log.info(
            "gpio hardware started (%s): %s",
            self._pin_factory() or "?",
            ", ".join(f"{n}=GPIO{p}" for n, p in self.pins.items()),
        )

    def stop(self) -> None:
        # The triangle's hold timer first: no START may fire once the adapter is gone.
        if self._physical is not None:
            self._physical.close()
        for button in self._buttons.values():
            try:
                button.close()
            except Exception:  # pragma: no cover - best effort on shutdown
                log.debug("closing a GPIO button failed", exc_info=True)
        self._buttons.clear()
        self._physical = None

    def _pin_factory(self) -> str | None:
        """gpiozero's pin library in use (``LGPIOFactory`` on a Pi 5), if it says."""
        for button in self._buttons.values():
            factory = getattr(button, "pin_factory", None)
            if factory is not None:
                return type(factory).__name__
        return None

    def describe(self) -> dict[str, Any]:
        pressed: dict[str, bool | None] = {}
        for name, button in self._buttons.items():
            try:
                value = getattr(button, "is_pressed", None)
                pressed[name] = None if value is None else bool(value)
            except Exception:  # a closed or failing pin: unknown, never fatal
                pressed[name] = None
        with self._recent_lock:
            recent = list(self._recent)
        return {
            "adapter": "gpio",
            "pinFactory": self._pin_factory(),
            "pins": {n: p for n, p in self.pins.items()},
            "open": bool(self._buttons),
            "bounceMs": round(self._bounce * 1000),
            "holdMs": round(TRIANGLE_HOLD_S * 1000),
            "pressed": pressed,
            "recent": recent,
        }
