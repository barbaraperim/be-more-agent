"""WebSocket event protocol between backend and frontend.

This module is the Python half of the contract documented in ``contracts/README.md``.
The TypeScript half lives in ``frontend/src/protocol/events.ts``. Both are tested
against the shared examples in ``contracts/examples.json`` so they cannot drift apart
silently. Keep the three in sync when adding an event.
"""

from typing import Annotated, Literal

from pydantic import BaseModel, ConfigDict, Field, TypeAdapter
from pydantic.alias_generators import to_camel

PROTOCOL_VERSION = 1

Expression = Literal["neutral", "happy", "sad", "surprised", "sleepy"]
ButtonName = Literal["up", "down", "left", "right", "a", "b", "start", "select"]
ButtonAction = Literal["press", "release"]

# Shared constraints, mirrored in the TS schemas.
GameId = Annotated[str, Field(min_length=1, max_length=64, pattern=r"^[a-z0-9_-]+$")]
ShortText = Annotated[str, Field(min_length=1, max_length=500)]


class _Event(BaseModel):
    # Wire format is camelCase (``gameId``); Python code uses snake_case (``game_id``).
    model_config = ConfigDict(
        extra="forbid",
        frozen=True,
        strict=True,
        alias_generator=to_camel,
        populate_by_name=True,
    )


# --- Server -> client -----------------------------------------------------------------


class StateEvent(_Event):
    """Full snapshot, sent once on connect so a (re)connected screen can catch up."""

    type: Literal["state"] = "state"
    protocol_version: int = PROTOCOL_VERSION
    expression: Expression
    game_id: GameId | None = None


class ExpressionEvent(_Event):
    type: Literal["expression"] = "expression"
    value: Expression


class SpeakingEvent(_Event):
    type: Literal["speaking"] = "speaking"
    active: bool


class OpenGameEvent(_Event):
    type: Literal["open_game"] = "open_game"
    game_id: GameId


class CloseGameEvent(_Event):
    type: Literal["close_game"] = "close_game"


class AnimationEvent(_Event):
    type: Literal["animation"] = "animation"
    name: Annotated[str, Field(min_length=1, max_length=64)]


class ShowMessageEvent(_Event):
    type: Literal["show_message"] = "show_message"
    text: ShortText


class HardwareButtonEvent(_Event):
    """A physical button changed state (GPIO, or the mock adapter)."""

    type: Literal["button"] = "button"
    button: ButtonName
    action: ButtonAction


class ErrorEvent(_Event):
    type: Literal["error"] = "error"
    message: ShortText


ServerEvent = Annotated[
    StateEvent
    | ExpressionEvent
    | SpeakingEvent
    | OpenGameEvent
    | CloseGameEvent
    | AnimationEvent
    | ShowMessageEvent
    | HardwareButtonEvent
    | ErrorEvent,
    Field(discriminator="type"),
]


# --- Client -> server -----------------------------------------------------------------


class ButtonInputEvent(_Event):
    """A button press coming from the screen side (keyboard simulation in development)."""

    type: Literal["button"] = "button"
    button: ButtonName
    action: ButtonAction


class GameStartedEvent(_Event):
    type: Literal["game_started"] = "game_started"
    game_id: GameId


class GameEndedEvent(_Event):
    type: Literal["game_ended"] = "game_ended"
    game_id: GameId
    reason: Literal["completed", "exited"]
    score: Annotated[int | None, Field(ge=0)] = None


class TouchEvent(_Event):
    type: Literal["touch"] = "touch"
    target: Literal["face"]


ClientEvent = Annotated[
    ButtonInputEvent | GameStartedEvent | GameEndedEvent | TouchEvent,
    Field(discriminator="type"),
]

server_event_adapter: TypeAdapter[ServerEvent] = TypeAdapter(ServerEvent)
client_event_adapter: TypeAdapter[ClientEvent] = TypeAdapter(ClientEvent)


def parse_client_event(raw: str | bytes) -> ClientEvent:
    """Validate a raw JSON message from the frontend. Raises ``pydantic.ValidationError``."""
    return client_event_adapter.validate_json(raw)


def dump_event(event: BaseModel) -> str:
    """Serialize an event to the wire format (camelCase field names)."""
    return event.model_dump_json(by_alias=True)
