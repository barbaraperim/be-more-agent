"""Wires the long-lived objects together. One instance per running app."""

import asyncio
import logging
from dataclasses import dataclass, field
from typing import Any

from pydantic import BaseModel

from app.assistant.alarms import AlarmCallbacks, AlarmService
from app.assistant.camera import CameraBroker
from app.assistant.context import ContextBuilder, ConversationHistory
from app.assistant.db import open_db
from app.assistant.memory import MemoryStore
from app.assistant.orchestrator import ConversationOrchestrator, OrchestratorConfig, ToolServices
from app.assistant.personality import load_personality
from app.assistant.providers import FaultInjectingProvider, LLMProvider, create_provider
from app.assistant.simulation import Simulation
from app.assistant.speech import SpeechToTextProvider, create_stt
from app.assistant.tools import ToolRegistry, default_tools
from app.assistant.usage import AIUsageManager
from app.core.config import Settings
from app.core.hub import ConnectionHub
from app.device.controller import DeviceController
from app.hardware import Hardware, MockHardware, create_hardware
from app.protocol import (
    AlarmRingingEvent,
    AlarmStoppedEvent,
    AssistantStateEvent,
    ButtonAction,
    ButtonName,
    HardwareButtonEvent,
)
from app.saves import SaveFileStore

log = logging.getLogger(__name__)


class RuntimeDevice:
    """The device as the assistant sees it (DeviceBridge). Backend-side knowledge only:
    browser microphone/camera are reported by the screen itself."""

    def __init__(self, runtime: "Runtime") -> None:
        self._rt = runtime

    async def set_expression(self, value: str) -> None:
        await self._rt.controller.set_expression(value)  # type: ignore[arg-type]

    def game_open(self) -> bool:
        return self._rt.controller.state.game_id is not None

    def capabilities(self) -> set[str]:
        sim = self._rt.simulation
        caps = {"screen", "buttons", "alarms", "game"}
        if self._rt.memory is not None:
            caps.add("memory")
        # The screen's camera (Browser Mode). A missing or refused camera is found out when
        # BMO tries, and explained in its own words.
        if self._rt.settings.camera_enabled and self._rt.hub.client_count > 0:
            caps.add("camera")
        if not sim.internet_loss:
            caps.add("internet")
        if not isinstance(self._rt.hardware, MockHardware) and not sim.gpio_unavailable:
            caps.add("gpio")
        return caps

    def device_status(self) -> dict[str, Any]:
        sim = self._rt.simulation
        settings = self._rt.settings
        battery: dict[str, Any] = {"available": False}
        if sim.low_battery:
            battery = {"available": True, "percent": 8, "simulated": True}
        return {
            "mode": settings.device_mode,
            "hardware": settings.hardware,
            "gpio": "gpio" in self.capabilities(),
            "connectivity": "offline" if sim.internet_loss else "online",
            "battery": battery,
            "camera": "camera" in self.capabilities(),
            "gameOpen": self.game_open(),
            "appMode": self._rt.controller.mode,
        }


class RuntimeGame:
    """The game for the assistant's tools: open it, and metadata only (never save content)."""

    def __init__(self, runtime: "Runtime") -> None:
        self._rt = runtime

    def status(self) -> dict[str, Any]:
        slots = self._rt.saves.list_slots()
        saved = [s["savedAt"] for s in slots if s.get("savedAt")]
        return {
            "open": self._rt.controller.state.game_id is not None,
            "title": "Be More Affection",
            "hasSave": bool(saved),
            "lastSavedAt": max(saved) if saved else None,
        }

    async def open(self, resume: bool) -> None:
        if self._rt.controller.state.game_id is None:
            await self._rt.controller.open_game(resume=resume)


@dataclass
class Runtime:
    settings: Settings
    hub: ConnectionHub = field(default_factory=ConnectionHub)
    hardware: Hardware = field(init=False)
    controller: DeviceController = field(init=False)
    saves: SaveFileStore = field(init=False)
    simulation: Simulation = field(default_factory=Simulation)
    provider: LLMProvider = field(init=False)
    usage: AIUsageManager = field(init=False)
    assistant: ConversationOrchestrator = field(init=False)
    stt: SpeechToTextProvider = field(init=False)
    device: RuntimeDevice = field(init=False)
    memory: MemoryStore | None = field(init=False)
    alarms: AlarmService = field(init=False)
    camera: CameraBroker = field(init=False)
    _loop: asyncio.AbstractEventLoop | None = field(default=None, init=False)

    def __post_init__(self) -> None:
        s = self.settings
        self.controller = DeviceController(emit=self.emit)
        self.hardware = create_hardware(s)
        self.saves = SaveFileStore(s.save_dir)
        self.device = RuntimeDevice(self)

        db = open_db(s.assistant_data_dir / "assistant.db")
        self.memory = MemoryStore(db) if s.assistant_memory_enabled else None
        self.alarms = AlarmService(
            db,
            timezone_name=s.timezone,
            ring_seconds=s.alarm_ring_seconds,
            callbacks=AlarmCallbacks(ringing=self._alarm_ringing, stopped=self._alarm_stopped),
        )
        self.controller.alarms = self.alarms
        self.camera = CameraBroker(
            self.emit,
            screens=lambda: self.hub.client_count,
            available=lambda: s.camera_enabled and not self.simulation.missing_camera,
            max_size=s.camera_max_size,
            countdown_ms=s.camera_countdown_ms,
        )

        self.provider = FaultInjectingProvider(create_provider(s), lambda: self.simulation)
        self.stt = create_stt(s)
        self.usage = AIUsageManager(
            s.assistant_data_dir / "usage.json",
            daily_limit=s.ai_daily_request_limit,
            min_interval_ms=s.ai_min_interval_ms,
            timezone=s.timezone,
        )
        self.assistant = ConversationOrchestrator(
            provider=self.provider,
            tools=ToolRegistry(default_tools()),
            context=ContextBuilder(
                load_personality(s.personality_file),
                timezone=s.timezone,
                token_budget=s.ai_context_token_budget,
                max_output_tokens=s.ai_max_output_tokens,
            ),
            history=ConversationHistory(s.ai_history_turns),
            usage=self.usage,
            device=self.device,
            emit=self.emit,
            simulation=lambda: self.simulation,
            services=ToolServices(
                memory=self.memory,
                alarms=self.alarms,
                game=RuntimeGame(self),
                camera=self.camera,
            ),
            stt=self.stt,
            config=OrchestratorConfig(
                timezone=s.timezone,
                timeout_s=s.ai_timeout_s,
                max_retries=s.ai_max_retries,
                retry_base_s=s.ai_retry_base_s,
                max_model_iterations=s.ai_max_model_iterations,
                max_tool_calls=s.ai_max_tool_calls,
                speech_safety_timeout_s=s.speech_safety_timeout_s,
                stt_language=s.stt_language,
                stt_max_seconds=s.stt_max_seconds,
            ),
        )
        self.controller.assistant = self.assistant
        caps = self.provider.capabilities()
        log.info(
            "assistant: provider=%s model=%s configured=%s", caps.name, caps.model, caps.configured
        )

    async def emit(self, event: BaseModel) -> None:
        """Everything sent to the screens goes through here; the application mode follows
        the assistant state (sleep)."""
        await self.hub.broadcast(event)
        if isinstance(event, AssistantStateEvent):
            await self.controller.sync_mode()

    async def _alarm_ringing(self, alarm: dict[str, Any]) -> None:
        await self.assistant.wake()  # an alarm wakes BMO up
        await self.emit(
            AlarmRingingEvent(
                alarm_id=alarm["id"], kind=alarm["kind"], label=alarm["label"], time=alarm["time"]
            )
        )
        await self.controller.sync_mode()

    async def _alarm_stopped(self, alarm: dict[str, Any], reason: str) -> None:
        await self.emit(AlarmStoppedEvent(alarm_id=alarm["id"], reason=reason))  # type: ignore[arg-type]
        await self.controller.sync_mode()

    def start(self) -> None:
        self._loop = asyncio.get_running_loop()
        self.hardware.start(self._on_hardware_button)
        self.alarms.start()

    async def stop(self) -> None:
        await self.alarms.stop()
        await self.assistant.shutdown()
        self.hardware.stop()

    def _on_hardware_button(self, button: ButtonName, action: ButtonAction) -> None:
        # Hardware callbacks can come from any thread; hop onto the event loop.
        assert self._loop is not None
        asyncio.run_coroutine_threadsafe(self._handle_hardware_button(button, action), self._loop)

    async def _handle_hardware_button(self, button: ButtonName, action: ButtonAction) -> None:
        # Forward to screens first so games get input with minimal latency.
        await self.hub.broadcast(HardwareButtonEvent(button=button, action=action))
        await self.controller.handle_button(button, action)
