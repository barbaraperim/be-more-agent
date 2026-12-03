"""Wires the long-lived objects together. One instance per running app."""

import asyncio
import logging
from dataclasses import dataclass, field
from typing import Any

from app.assistant.context import ContextBuilder, ConversationHistory
from app.assistant.orchestrator import ConversationOrchestrator, OrchestratorConfig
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
from app.protocol import ButtonAction, ButtonName, HardwareButtonEvent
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
        caps = {"screen", "buttons"}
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
            "gameOpen": self.game_open(),
        }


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
    _loop: asyncio.AbstractEventLoop | None = field(default=None, init=False)

    def __post_init__(self) -> None:
        s = self.settings
        self.controller = DeviceController(emit=self.hub.broadcast)
        self.hardware = create_hardware(s)
        self.saves = SaveFileStore(s.save_dir)
        self.device = RuntimeDevice(self)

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
            emit=self.hub.broadcast,
            simulation=lambda: self.simulation,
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

    def start(self) -> None:
        self._loop = asyncio.get_running_loop()
        self.hardware.start(self._on_hardware_button)

    async def stop(self) -> None:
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
