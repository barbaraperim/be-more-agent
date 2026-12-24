"""Device behavior: BMO's state and its predefined (offline) reactions.

The controller is the single place that decides what BMO does in response to inputs.
It does not know about WebSockets or GPIO, only about protocol events and an
``emit`` function. The AI agent will later plug in here as another input source.
"""

import logging
from collections.abc import Awaitable, Callable
from dataclasses import dataclass
from typing import Protocol

from pydantic import BaseModel

from app.protocol import (
    AppMode,
    AppModeEvent,
    AssistantListeningEvent,
    ButtonAction,
    ButtonInputEvent,
    ButtonName,
    ClientEvent,
    CloseGameEvent,
    Expression,
    ExpressionEvent,
    GameEndedEvent,
    GameStartedEvent,
    OpenGameEvent,
    PhotosClosedEvent,
    PushToTalkEvent,
    ScreenMetricsEvent,
    ShowMessageEvent,
    SpeechEvent,
    StateEvent,
    TouchEvent,
)

log = logging.getLogger(__name__)

Emit = Callable[[BaseModel], Awaitable[None]]

START_GAME_ID = "overworld"  # what the START button opens


class AssistantInputs(Protocol):
    """The part of the assistant the controller forwards inputs to."""

    async def handle_button(self, button: str) -> bool: ...

    async def speech_event(self, request_id: str, status: str) -> None: ...

    async def set_listening(self, active: bool) -> None: ...

    async def push_to_talk(self, action: str) -> None: ...

    async def wake(self) -> bool: ...

    @property
    def state(self) -> str: ...


class AlarmControl(Protocol):
    def ringing(self) -> list[dict[str, object]]: ...

    async def stop_ringing(self, alarm_id: str | None = None) -> int: ...


@dataclass
class DeviceState:
    expression: Expression = "neutral"
    game_id: str | None = None
    # The photo gallery is on the screen (docs/photos.md); the screen owns the buttons.
    photos_open: bool = False


def app_mode(
    *, game_open: bool, ringing: bool, sleeping: bool, photos_open: bool = False
) -> AppMode:
    """The application mode (docs/assistant.md §4c). A ringing alarm shows over anything;
    the game keeps running underneath. Sleep is the assistant's ``sleeping`` state; the
    photo gallery shows over BMO's face."""
    if ringing:
        return "alarm"
    if game_open:
        return "game"
    if sleeping:
        return "sleep"
    return "photos" if photos_open else "companion"


class DeviceController:
    def __init__(self, emit: Emit) -> None:
        self._emit = emit
        self.state = DeviceState()
        self.assistant: AssistantInputs | None = None  # set by the runtime
        self.alarms: AlarmControl | None = None  # set by the runtime
        self.on_fps: Callable[[float], None] | None = None  # resource monitor (runtime)
        self._mode: AppMode = "companion"

    @property
    def mode(self) -> AppMode:
        return app_mode(
            game_open=self.state.game_id is not None,
            ringing=bool(self.alarms and self.alarms.ringing()),
            sleeping=self.assistant is not None and self.assistant.state == "sleeping",
            photos_open=self.state.photos_open,
        )

    def mode_event(self) -> AppModeEvent:
        return AppModeEvent(mode=self.mode)

    async def sync_mode(self) -> None:
        """Announce the mode if it changed (after game, alarm or assistant changes)."""
        mode = self.mode
        if mode != self._mode:
            self._mode = mode
            log.info("mode: %s", mode)
            await self._emit(AppModeEvent(mode=mode))

    async def open_game(self, game_id: str = START_GAME_ID, *, resume: bool = False) -> None:
        self.state.game_id = game_id
        self.state.photos_open = False
        await self._emit(OpenGameEvent(game_id=game_id, resume=resume))
        await self.sync_mode()

    async def open_photos(self) -> None:
        """Show the photo gallery over BMO's face (the screen follows ``app_mode``)."""
        if self.state.game_id is None:
            self.state.photos_open = True
            await self.sync_mode()

    async def close_photos(self) -> None:
        self.state.photos_open = False
        await self.sync_mode()

    def snapshot(self) -> StateEvent:
        return StateEvent(expression=self.state.expression, game_id=self.state.game_id)

    # --- outputs ---------------------------------------------------------------------

    async def set_expression(self, value: Expression) -> None:
        self.state.expression = value
        await self._emit(ExpressionEvent(value=value))

    async def publish(self, event: BaseModel) -> None:
        """Send an arbitrary server event, keeping state in sync (used by dev tools)."""
        if isinstance(event, ExpressionEvent):
            self.state.expression = event.value
        elif isinstance(event, OpenGameEvent):
            self.state.game_id = event.game_id
        elif isinstance(event, CloseGameEvent):
            self.state.game_id = None
        await self._emit(event)
        await self.sync_mode()

    # --- inputs ----------------------------------------------------------------------

    async def handle_client_event(self, event: ClientEvent) -> None:
        if isinstance(event, ScreenMetricsEvent):
            if self.on_fps is not None:
                self.on_fps(event.fps)
        elif isinstance(event, ButtonInputEvent):
            await self.handle_button(event.button, event.action)
        elif isinstance(event, GameStartedEvent):
            self.state.game_id = event.game_id
            self.state.photos_open = False
            await self.sync_mode()
        elif isinstance(event, GameEndedEvent):
            self.state.game_id = None
            await self.sync_mode()
            if event.reason == "completed":
                await self.set_expression("happy")
                await self._emit(ShowMessageEvent(text="Essa foi divertida!"))
        elif isinstance(event, PhotosClosedEvent):
            await self.close_photos()
        elif isinstance(event, TouchEvent):
            # A tap stops a ringing alarm, or wakes BMO up, before anything else.
            if self.alarms and self.alarms.ringing():
                await self.alarms.stop_ringing()
            elif self.assistant is not None and await self.assistant.wake():
                pass
            else:
                await self.set_expression("surprised")
        elif self.assistant is None:
            return  # assistant events below need the assistant
        elif isinstance(event, SpeechEvent):
            await self.assistant.speech_event(event.request_id, event.status)
        elif isinstance(event, AssistantListeningEvent):
            await self.assistant.set_listening(event.active)
        elif isinstance(event, PushToTalkEvent):
            await self.assistant.push_to_talk(event.action)

    async def handle_button(self, button: ButtonName, action: ButtonAction) -> None:
        """Same entry point for keyboard-simulated and physical buttons."""
        if action != "press" or self.state.game_id is not None:
            return  # while a game runs, the game owns the buttons (handled on the screen)
        if self.alarms and self.alarms.ringing():
            await self.alarms.stop_ringing()  # any button silences the alarm
            return
        # Asleep: any button wakes BMO up (A also starts listening, on the screen).
        if self.assistant is not None and await self.assistant.wake():
            return
        if self.assistant is not None and await self.assistant.handle_button(button):
            return  # e.g. B interrupted BMO
        if self.state.photos_open:
            return  # the gallery owns the buttons (handled on the screen)

        # A is push-to-talk on the face. It is handled where the microphone is: the screen in
        # Browser Mode (it sends push_to_talk), the backend in Device Mode (milestone 6).
        # The blue triangle: a tap (SELECT) opens the adventure, holding it (START) puts BMO
        # to sleep or wakes him (services/input.ts, docs/assistant.md "Buttons").
        if button == "select":
            await self.open_game(START_GAME_ID)
        elif button == "down":
            await self.open_photos()  # ▼ on the face: BMO's photos
        elif button == "start":
            sleepy = self.state.expression == "sleepy"
            await self.set_expression("neutral" if sleepy else "sleepy")
