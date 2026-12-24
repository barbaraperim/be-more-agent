"""BMO's physical buttons on the Raspberry Pi, through gpiozero (``BMO_HARDWARE=gpio``).

Each button is wired between a GPIO pin and ground; the internal pull-up keeps the pin high,
so a press pulls it low. The pin map is configuration (``BMO_GPIO_PINS``, BCM numbers), the
default below is only a suggestion (docs/raspberry-pi.md has the wiring table).

gpiozero is imported lazily: the backend runs anywhere, and tests pass a fake ``Button``.
On Raspberry Pi OS it comes from apt (``python3-gpiozero``, with ``lgpio`` on the Pi 5).
"""

from __future__ import annotations

import logging
from collections.abc import Callable
from typing import Any, get_args

from app.hardware.base import ButtonCallback
from app.hardware.buttons import PhysicalButton, PhysicalButtons

log = logging.getLogger(__name__)

# BCM numbers. Free pins on a Pi 5 that avoid I2C, SPI, UART and I2S (audio HATs).
DEFAULT_PINS = "up=17,down=27,left=22,right=23,red=24,green=25,triangle=5"
PHYSICAL: tuple[PhysicalButton, ...] = get_args(PhysicalButton)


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

    def start(self, on_button: ButtonCallback) -> None:
        factory = self._factory or _gpiozero_button()
        physical = PhysicalButtons(on_button)
        self._physical = physical
        try:
            for name, pin in self.pins.items():
                button = factory(pin, pull_up=True, bounce_time=self._bounce)
                # gpiozero calls these from its own thread; PhysicalButtons is thread-safe
                # and the runtime hops onto the event loop.
                button.when_pressed = lambda _b=None, n=name: physical.handle(n, "press")
                button.when_released = lambda _b=None, n=name: physical.handle(n, "release")
                self._buttons[name] = button
        except Exception as exc:
            self.stop()
            raise GpioUnavailable(f"could not open the GPIO pins: {exc}") from exc
        log.info(
            "gpio hardware started: %s",
            ", ".join(f"{n}=GPIO{p}" for n, p in self.pins.items()),
        )

    def stop(self) -> None:
        for button in self._buttons.values():
            try:
                button.close()
            except Exception:  # pragma: no cover - best effort on shutdown
                log.debug("closing a GPIO button failed", exc_info=True)
        self._buttons.clear()
        self._physical = None

    def describe(self) -> dict[str, Any]:
        return {
            "adapter": "gpio",
            "pins": {n: p for n, p in self.pins.items()},
            "open": bool(self._buttons),
        }
