"""Device behavior: BMO's state and its predefined (offline) reactions.

The controller is the single place that decides what BMO does in response to inputs.
It does not know about WebSockets or GPIO, only about protocol events and an
``emit`` function. The AI agent will later plug in here as another input source.
"""

import asyncio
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
    Overlay,
    OverlayClosedEvent,
    PhotosClosedEvent,
    PushToTalkEvent,
    ScreenMetricsEvent,
    ShowMessageEvent,
    SpeechEvent,
    StateEvent,
    TouchEvent,
    VideoStateEvent,
)

log = logging.getLogger(__name__)

Emit = Callable[[BaseModel], Awaitable[None]]

START_GAME_ID = "overworld"  # what the START button opens

# A face passes (docs/faces.md): after a while BMO settles back to his usual face. The
# strong ones pass sooner. Neutral is where he rests; the START button's sleepy face stays.
EXPRESSION_HOLD_S = 20.0
STRONG_HOLD_S = 8.0
STRONG_FACES: frozenset[str] = frozenset({"angry", "grumpy", "crying", "gloom", "shocked"})


class AssistantInputs(Protocol):
    """The part of the assistant the controller forwards inputs to."""

    async def handle_button(self, button: str) -> bool: ...

    async def speech_event(self, request_id: str, status: str) -> None: ...

    async def set_listening(self, active: bool) -> None: ...

    async def push_to_talk(self, action: str) -> None: ...

    async def wake(self) -> bool: ...

    @property
    def state(self) -> str: ...


@dataclass
class DeviceState:
    expression: Expression = "neutral"
    game_id: str | None = None
    # One screen over BMO's face at a time (gallery, music mode, video mode, settings); the
    # screen owns the buttons while it is open. A single value, never a set of independent flags.
    overlay: Overlay | None = None
    # Shutting down or restarting: nothing else may take the screen (docs/power.md).
    shutting_down: bool = False

    @property
    def photos_open(self) -> bool:
        return self.overlay == "photos"


def app_mode(
    *,
    game_open: bool,
    sleeping: bool,
    overlay: Overlay | None = None,
    shutting_down: bool = False,
) -> AppMode:
    """The application mode (docs/assistant.md §4c, docs/music-mode.md "Modes"). Shutting
    down wins over everything, then the game. Sleep is the assistant's ``sleeping`` state;
    the gallery, the music mode, the video mode and the settings show over BMO's face,
    never over the game."""
    if shutting_down:
        return "shutdown"
    if game_open:
        return "game"
    if sleeping:
        return "sleep"
    return overlay or "companion"


class DeviceController:
    def __init__(
        self,
        emit: Emit,
        *,
        expression_hold_s: float = EXPRESSION_HOLD_S,
        strong_hold_s: float = STRONG_HOLD_S,
    ) -> None:
        self._emit = emit
        self.state = DeviceState()
        self.expression_hold_s = expression_hold_s
        self.strong_hold_s = strong_hold_s
        self._settle: asyncio.Task[None] | None = None
        self.assistant: AssistantInputs | None = None  # set by the runtime
        self.on_fps: Callable[[float], None] | None = None  # resource monitor (runtime)
        # The game opened (True) or closed (False): the adventure's acknowledgements (runtime).
        self.on_game: Callable[[bool], Awaitable[None]] | None = None
        # Someone did something (a button, a tap, the screen): the rest timer (runtime).
        self.on_activity: Callable[[], None] | None = None
        # The video mode's player changed state (runtime: app/video/session.py).
        self.on_video_state: Callable[[VideoStateEvent], None] | None = None
        # ◀ on the face: the video mode's menu (runtime: app/video/session.py).
        self.on_video_menu: Callable[[], Awaitable[object]] | None = None
        self._mode: AppMode = "companion"

    @property
    def mode(self) -> AppMode:
        return app_mode(
            game_open=self.state.game_id is not None,
            sleeping=self.assistant is not None and self.assistant.state == "sleeping",
            overlay=self.state.overlay,
            shutting_down=self.state.shutting_down,
        )

    def mode_event(self) -> AppModeEvent:
        return AppModeEvent(mode=self.mode)

    async def sync_mode(self) -> None:
        """Announce the mode if it changed (after game, overlay or assistant changes)."""
        mode = self.mode
        if mode != self._mode:
            self._mode = mode
            log.info("mode: %s", mode)
            await self._emit(AppModeEvent(mode=mode))

    async def open_game(self, game_id: str = START_GAME_ID, *, resume: bool = False) -> None:
        if self.state.shutting_down:
            return
        self.state.game_id = game_id
        self.state.overlay = None
        await self._emit(OpenGameEvent(game_id=game_id, resume=resume))
        await self.sync_mode()

    async def open_overlay(self, overlay: Overlay) -> bool:
        """Show a screen over BMO's face. Never over the game (the RPG is not interrupted)
        nor while shutting down. Returns whether it is open now."""
        if self.state.game_id is not None or self.state.shutting_down:
            return False
        self.state.overlay = overlay
        await self.sync_mode()
        return True

    async def close_overlay(self, overlay: Overlay | None = None) -> None:
        """Back to the face (only if ``overlay`` is the one open, when given)."""
        if overlay is None or self.state.overlay == overlay:
            self.state.overlay = None
            await self.sync_mode()

    async def open_photos(self) -> None:
        """Show the photo gallery over BMO's face (the screen follows ``app_mode``)."""
        await self.open_overlay("photos")

    async def close_photos(self) -> None:
        await self.close_overlay("photos")

    async def open_music(self) -> bool:
        return await self.open_overlay("music")

    async def set_shutting_down(self, value: bool) -> None:
        self.state.shutting_down = value
        if value:
            self.state.overlay = None
        await self.sync_mode()

    def snapshot(self) -> StateEvent:
        return StateEvent(expression=self.state.expression, game_id=self.state.game_id)

    # --- outputs ---------------------------------------------------------------------

    async def set_expression(
        self, value: Expression, *, hold_s: float | None = None, stay: bool = False
    ) -> None:
        """Show a face. It passes after ``hold_s`` (default: a while, shorter for the strong
        ones) unless it is neutral or ``stay``; a newer face replaces the wait."""
        self.cancel_settle()
        self.state.expression = value
        await self._emit(ExpressionEvent(value=value))
        if value == "neutral" or stay:
            return
        if hold_s is None:
            hold_s = self.strong_hold_s if value in STRONG_FACES else self.expression_hold_s
        self._settle = asyncio.create_task(self._settle_later(value, hold_s))

    async def _settle_later(self, value: Expression, delay_s: float) -> None:
        await asyncio.sleep(delay_s)
        if self.state.expression == value:
            self._settle = None
            self.state.expression = "neutral"
            await self._emit(ExpressionEvent(value="neutral"))

    def cancel_settle(self) -> None:
        if self._settle is not None:
            self._settle.cancel()
            self._settle = None

    async def publish(self, event: BaseModel) -> None:
        """Send an arbitrary server event, keeping state in sync (used by dev tools)."""
        if isinstance(event, ExpressionEvent):
            await self.set_expression(event.value)
            await self.sync_mode()
            return
        if isinstance(event, OpenGameEvent):
            self.state.game_id = event.game_id
        elif isinstance(event, CloseGameEvent):
            self.state.game_id = None
        await self._emit(event)
        await self.sync_mode()

    # --- inputs ----------------------------------------------------------------------

    async def handle_client_event(self, event: ClientEvent) -> None:
        # The screen's own reports are not someone doing something.
        reports = (ScreenMetricsEvent, VideoStateEvent)
        if not isinstance(event, reports) and self.on_activity is not None:
            self.on_activity()
        if isinstance(event, ScreenMetricsEvent):
            if self.on_fps is not None:
                self.on_fps(event.fps)
        elif isinstance(event, VideoStateEvent):
            if self.on_video_state is not None:
                self.on_video_state(event)
        elif isinstance(event, ButtonInputEvent):
            await self.handle_button(event.button, event.action)
        elif isinstance(event, GameStartedEvent):
            self.state.game_id = event.game_id
            self.state.overlay = None
            await self.sync_mode()
            if self.on_game is not None:
                await self.on_game(True)
        elif isinstance(event, GameEndedEvent):
            self.state.game_id = None
            await self.sync_mode()
            if self.on_game is not None:
                await self.on_game(False)
            if event.reason == "completed":
                await self.set_expression("happy")
                await self._emit(ShowMessageEvent(text="Essa foi divertida!"))
        elif isinstance(event, PhotosClosedEvent):
            await self.close_photos()
        elif isinstance(event, OverlayClosedEvent):
            await self.close_overlay(event.overlay)
        elif isinstance(event, TouchEvent):
            # A tap wakes BMO up; awake, the screen itself reacts (he dodges the finger,
            # embarrassed: frontend face/flee.ts), so his expression stays as it was.
            if self.assistant is not None:
                await self.assistant.wake()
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
        if self.on_activity is not None:
            self.on_activity()
        if action != "press" or self.state.game_id is not None or self.state.shutting_down:
            return  # while a game runs, the game owns the buttons (handled on the screen)
        # Resting: the first button only wakes BMO up, whatever it is (it never reaches the
        # screen that was open before, nor push-to-talk; docs/rest-mode.md).
        if self.assistant is not None and await self.assistant.wake():
            return
        if self.assistant is not None and await self.assistant.handle_button(button):
            return  # e.g. B interrupted BMO
        if self.state.overlay is not None:
            return  # the gallery, music, video or settings own the buttons (on the screen)

        # A is push-to-talk on the face. It is handled where the microphone is: the screen
        # (it records and sends push_to_talk), for a GPIO press too, which reaches the screen
        # as a button event. The blue triangle: a tap (SELECT) opens the adventure, holding it
        # (START) turns BMO's sleepy face on or off; rest mode is separate (docs/rest-mode.md).
        if button == "select":
            await self.open_game(START_GAME_ID)
        elif button == "down":
            await self.open_photos()  # down on the face: BMO's photos
        elif button == "up":
            await self.open_music()  # up on the face: the music mode
        elif button == "right":
            await self.open_overlay("settings")  # ▶ on the face: settings (Wi-Fi, power)
        elif button == "left" and self.on_video_menu is not None:
            await self.on_video_menu()  # ◀ on the face: the videos (search, keyboard)
        elif button == "start":
            sleepy = self.state.expression == "sleepy"
            await self.set_expression("neutral" if sleepy else "sleepy", stay=True)
