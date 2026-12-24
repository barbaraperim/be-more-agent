"""Hardware abstraction.

The rest of the backend only sees the ``Hardware`` protocol. Adapters:

- ``MockHardware`` (default): no GPIO; button presses are injected through the dev API.
- ``GpioHardware``: gpiozero ``Button`` objects, enabled with ``BMO_HARDWARE=gpio``.
"""

from app.core.config import Settings
from app.hardware.base import ButtonCallback, Hardware
from app.hardware.mock import MockHardware


def create_hardware(settings: Settings) -> Hardware:
    if settings.hardware == "mock":
        return MockHardware()
    if settings.hardware == "gpio":
        from app.hardware.gpio import GpioHardware, parse_pins

        return GpioHardware(parse_pins(settings.gpio_pins), bounce_s=settings.gpio_bounce_ms / 1000)
    raise ValueError(f"unknown hardware adapter: {settings.hardware}")


__all__ = ["ButtonCallback", "Hardware", "MockHardware", "create_hardware"]
