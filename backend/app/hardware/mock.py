import logging
from typing import Any

from app.hardware.base import ButtonCallback
from app.protocol import ButtonAction, ButtonName

log = logging.getLogger(__name__)


class MockHardware:
    """Stands in for GPIO on a regular computer. ``simulate_button`` acts like a real press."""

    def __init__(self) -> None:
        self._on_button: ButtonCallback | None = None

    def start(self, on_button: ButtonCallback) -> None:
        self._on_button = on_button
        log.info("mock hardware started (no GPIO)")

    def stop(self) -> None:
        self._on_button = None

    def describe(self) -> dict[str, Any]:
        return {"adapter": "mock", "open": self._on_button is not None}

    def simulate_button(self, button: ButtonName, action: ButtonAction = "press") -> None:
        if self._on_button is None:
            raise RuntimeError("hardware not started")
        log.debug("mock button %s %s", button, action)
        self._on_button(button, action)
