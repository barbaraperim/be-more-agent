"""Device behavior: BMO's state and its predefined (offline) reactions.

The controller is the single place that decides what BMO does in response to inputs.
It does not know about WebSockets or GPIO, only about protocol events and an
``emit`` function. The AI agent will later plug in here as another input source.
"""

import logging
from collections.abc import Awaitable, Callable
from dataclasses import dataclass

from pydantic import BaseModel

from app.protocol import (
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
    ShowMessageEvent,
    StateEvent,
    TouchEvent,
)

log = logging.getLogger(__name__)

Emit = Callable[[BaseModel], Awaitable[None]]

START_GAME_ID = "overworld"  # what the START button opens


@dataclass
class DeviceState:
    expression: Expression = "neutral"
    game_id: str | None = None


class DeviceController:
    def __init__(self, emit: Emit) -> None:
        self._emit = emit
        self.state = DeviceState()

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

    # --- inputs ----------------------------------------------------------------------

    async def handle_client_event(self, event: ClientEvent) -> None:
        if isinstance(event, ButtonInputEvent):
            await self.handle_button(event.button, event.action)
        elif isinstance(event, GameStartedEvent):
            self.state.game_id = event.game_id
        elif isinstance(event, GameEndedEvent):
            self.state.game_id = None
            if event.reason == "completed":
                await self.set_expression("happy")
                await self._emit(ShowMessageEvent(text="Essa foi divertida!"))
        elif isinstance(event, TouchEvent):
            await self.set_expression("surprised")

    async def handle_button(self, button: ButtonName, action: ButtonAction) -> None:
        """Same entry point for keyboard-simulated and physical buttons."""
        if action != "press" or self.state.game_id is not None:
            return  # while a game runs, the game owns the buttons (handled on the screen)

        if button == "a":
            await self.set_expression("happy")
            await self._emit(ShowMessageEvent(text="Oi, amigo!"))
        elif button == "start":
            self.state.game_id = START_GAME_ID
            await self._emit(OpenGameEvent(game_id=START_GAME_ID))
        elif button == "select":
            sleepy = self.state.expression == "sleepy"
            await self.set_expression("neutral" if sleepy else "sleepy")
