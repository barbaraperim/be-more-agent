from collections.abc import Callable
from typing import Any, Protocol

from app.protocol import ButtonAction, ButtonName

# May be invoked from any thread (gpiozero fires callbacks on its own threads).
ButtonCallback = Callable[[ButtonName, ButtonAction], None]


class Hardware(Protocol):
    """What the device needs from the physical world. Keep this small."""

    def start(self, on_button: ButtonCallback) -> None: ...

    def stop(self) -> None: ...

    def describe(self) -> dict[str, Any]:
        """For the diagnostics: ``{"adapter": "gpio" | "mock", ...}``. Never personal data."""
        ...
