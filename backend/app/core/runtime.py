"""Wires the long-lived objects together. One instance per running app."""

import asyncio
import logging
from dataclasses import dataclass, field

from app.core.config import Settings
from app.core.hub import ConnectionHub
from app.device.controller import DeviceController
from app.hardware import Hardware, create_hardware
from app.protocol import ButtonAction, ButtonName, HardwareButtonEvent
from app.saves import SaveFileStore

log = logging.getLogger(__name__)


@dataclass
class Runtime:
    settings: Settings
    hub: ConnectionHub = field(default_factory=ConnectionHub)
    hardware: Hardware = field(init=False)
    controller: DeviceController = field(init=False)
    saves: SaveFileStore = field(init=False)
    _loop: asyncio.AbstractEventLoop | None = field(default=None, init=False)

    def __post_init__(self) -> None:
        self.controller = DeviceController(emit=self.hub.broadcast)
        self.hardware = create_hardware(self.settings)
        self.saves = SaveFileStore(self.settings.save_dir)

    def start(self) -> None:
        self._loop = asyncio.get_running_loop()
        self.hardware.start(self._on_hardware_button)

    def stop(self) -> None:
        self.hardware.stop()

    def _on_hardware_button(self, button: ButtonName, action: ButtonAction) -> None:
        # Hardware callbacks can come from any thread; hop onto the event loop.
        assert self._loop is not None
        asyncio.run_coroutine_threadsafe(self._handle_hardware_button(button, action), self._loop)

    async def _handle_hardware_button(self, button: ButtonName, action: ButtonAction) -> None:
        # Forward to screens first so games get input with minimal latency.
        await self.hub.broadcast(HardwareButtonEvent(button=button, action=action))
        await self.controller.handle_button(button, action)
