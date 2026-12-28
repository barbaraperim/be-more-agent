"""WebSocket event protocol between backend and frontend.

This module is the Python half of the contract documented in ``contracts/README.md``.
The TypeScript half lives in ``frontend/src/protocol/events.ts``. Both are tested
against the shared examples in ``contracts/examples.json`` so they cannot drift apart
silently. Keep the three in sync when adding an event.
"""

from typing import Annotated, Literal

from pydantic import BaseModel, ConfigDict, Field, JsonValue, TypeAdapter
from pydantic.alias_generators import to_camel

PROTOCOL_VERSION = 1

# BMO's faces (docs/faces.md). The model may only pick some of them (``ToolExpression``
# in app/assistant/tools.py); the rest are for fixed moments or an explicit request.
Expression = Literal[
    "neutral",
    "happy",
    "sad",
    "surprised",
    "sleepy",
    "confused",
    "laughing",
    "shy",
    "worried",
    "skeptical",
    "teary",
    "crying",
    "amazed",
    "hungry",
    "calm",
    "shocked",
    "mischievous",
    "loving",
    "starry",
    "hearts",
    "gloom",
    "sparkly",
    "dizzy",
    "angry",
    "grumpy",
    # only on waking up from rest (device/rest.py WAKE_FACES), never chosen by the model
    "morning",
    "groggy",
    "twinkly",
    "excited",
    "stretching",
    "blushing",
]
ButtonName = Literal["up", "down", "left", "right", "a", "b", "start", "select"]
ButtonAction = Literal["press", "release"]

# Shared constraints, mirrored in the TS schemas.
GameId = Annotated[str, Field(min_length=1, max_length=64, pattern=r"^[a-z0-9_-]+$")]
ShortText = Annotated[str, Field(min_length=1, max_length=500)]
RequestId = Annotated[str, Field(min_length=1, max_length=40, pattern=r"^[a-z0-9-]+$")]
ToolName = Annotated[str, Field(min_length=1, max_length=64)]
AssistantStateName = Literal[
    "idle",
    "sleeping",
    "listening",
    "transcribing",
    "thinking",
    "executing_tool",
    "speaking",
    "interrupted",
    "offline",
    "error",
]
AssistantErrorKind = Literal[
    "offline",
    "timeout",
    "rate_limit",
    "auth",
    "not_found",
    "unavailable",
    "invalid_request",
    "not_configured",
    "budget",
    "tool_limit",
    "no_speech",
    "invalid_audio",
    "local_unavailable",
    "unknown",
]
ToolStatus = Literal["invalid_arguments", "unavailable", "failed", "timeout"]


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
    # Skip the title screen and continue the saved adventure (asked by voice: "continua").
    resume: bool = False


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


# --- Assistant (server -> client), docs/assistant.md ---------------------------------


class AssistantStateEvent(_Event):
    """The assistant state machine moved (also sent once on connect)."""

    type: Literal["assistant_state"] = "assistant_state"
    state: AssistantStateName
    request_id: RequestId | None = None


class AssistantUserMessageEvent(_Event):
    """What the user said or typed, as accepted for a request."""

    type: Literal["assistant_user_message"] = "assistant_user_message"
    request_id: RequestId
    text: Annotated[str, Field(min_length=1, max_length=2000)]
    source: Literal["text", "voice"]


class AssistantResponseStartedEvent(_Event):
    type: Literal["assistant_response_started"] = "assistant_response_started"
    request_id: RequestId


class AssistantResponseChunkEvent(_Event):
    type: Literal["assistant_response_chunk"] = "assistant_response_chunk"
    request_id: RequestId
    text: Annotated[str, Field(min_length=1, max_length=2000)]


class AssistantResponseCompletedEvent(_Event):
    """The whole answer. ``fallback``: an in-character line the app wrote (error, budget)."""

    type: Literal["assistant_response_completed"] = "assistant_response_completed"
    request_id: RequestId
    text: Annotated[str, Field(max_length=4000)]
    fallback: bool = False


class AssistantResponseCancelledEvent(_Event):
    type: Literal["assistant_response_cancelled"] = "assistant_response_cancelled"
    request_id: RequestId


class AssistantToolRequestedEvent(_Event):
    type: Literal["assistant_tool_requested"] = "assistant_tool_requested"
    request_id: RequestId
    call_id: Annotated[str, Field(min_length=1, max_length=64)]
    name: ToolName
    arguments: dict[str, JsonValue]


class AssistantToolCompletedEvent(_Event):
    type: Literal["assistant_tool_completed"] = "assistant_tool_completed"
    request_id: RequestId
    call_id: Annotated[str, Field(min_length=1, max_length=64)]
    name: ToolName
    arguments: dict[str, JsonValue]
    duration_ms: Annotated[int, Field(ge=0)]
    result: dict[str, JsonValue]


class AssistantToolFailedEvent(_Event):
    type: Literal["assistant_tool_failed"] = "assistant_tool_failed"
    request_id: RequestId
    call_id: Annotated[str, Field(min_length=1, max_length=64)]
    name: ToolName
    arguments: dict[str, JsonValue]
    duration_ms: Annotated[int, Field(ge=0)]
    status: ToolStatus
    result: dict[str, JsonValue]


class AssistantErrorEvent(_Event):
    """``message`` is BMO's line; ``detail`` is technical, for the dev dashboard only."""

    type: Literal["assistant_error"] = "assistant_error"
    request_id: RequestId | None = None
    kind: AssistantErrorKind
    message: ShortText
    detail: Annotated[str, Field(max_length=500)] | None = None


# --- Application modes, memory (assistant milestone 3) -----------------------------

AppMode = Literal["companion", "game", "sleep", "photos", "music", "video", "settings", "shutdown"]
# Screens shown over BMO's face (one at a time); the screen owns the buttons there.
Overlay = Literal["photos", "music", "video", "settings"]


class AppModeEvent(_Event):
    """What the device is doing (also sent once on connect)."""

    type: Literal["app_mode"] = "app_mode"
    mode: AppMode


class MemoryChangedEvent(_Event):
    """The assistant memory changed (by BMO or the dashboard). Content is not included."""

    type: Literal["memory_changed"] = "memory_changed"
    action: Literal["created", "updated", "deleted", "cleared"]
    memory_id: Annotated[str, Field(min_length=1, max_length=20)] | None = None


class PhotosChangedEvent(_Event):
    """The photo album changed (a photo taken or deleted). The gallery reloads its list."""

    type: Literal["photos_changed"] = "photos_changed"
    action: Literal["added", "deleted"]
    photo_id: Annotated[str, Field(pattern=r"^\d{8}-\d{6}-[0-9a-f]{4}$")]
    count: Annotated[int, Field(ge=0)]


# --- Camera (assistant milestone 4) --------------------------------------------------

CaptureId = Annotated[str, Field(min_length=1, max_length=32, pattern=r"^[0-9a-f]+$")]


class CameraCaptureEvent(_Event):
    """BMO needs one photo: the screen opens the camera with a visible preview, counts down,
    uploads one resized frame to ``/api/camera/frames/{captureId}`` and closes the camera."""

    type: Literal["camera_capture"] = "camera_capture"
    capture_id: CaptureId
    max_size: Annotated[int, Field(ge=64, le=4096)]
    countdown_ms: Annotated[int, Field(ge=0, le=10000)] = 0
    # look: BMO looks at it now (never stored). keep: a photo for the album ("tira uma foto").
    purpose: Literal["look", "keep"] = "look"
    # keep only: also upload a JPEG this size to /api/camera/frames/{captureId}/thumb first.
    thumb_size: Annotated[int, Field(ge=32, le=512)] | None = None
    # "device": the backend reads the Pi's camera module itself; the screen only shows the
    # countdown and the "camera on" light (no webcam, no upload).
    source: Literal["screen", "device"] = "screen"


class CameraCaptureEndedEvent(_Event):
    """The capture is over (whatever happened): the screen must close the camera now."""

    type: Literal["camera_capture_ended"] = "camera_capture_ended"
    capture_id: CaptureId
    reason: Literal["done", "timeout", "cancelled", "failed"]


# --- Music ------------------------------------------------------------------------------


class PowerConfirmEvent(_Event):
    """Voice asked to turn BMO off or restart: the settings show the confirmation dialog.
    Only a button on the screen confirms (docs/power.md)."""

    type: Literal["power_confirm"] = "power_confirm"
    action: Literal["poweroff", "reboot"]


class SpotifyPairingEvent(_Event):
    """Connecting Spotify from a phone: while ``waiting``, the screen shows ``url`` as a QR
    code (expires in ``expires_in_s``). Any other status hides it."""

    type: Literal["spotify_pairing"] = "spotify_pairing"
    status: Literal["waiting", "connected", "expired", "failed", "cancelled"]
    url: Annotated[str, Field(min_length=1, max_length=2048)] | None = None
    expires_in_s: Annotated[int, Field(ge=0, le=3600)] | None = None


# --- Video mode (docs/video-mode.md) -----------------------------------------------------

VideoId = Annotated[str, Field(pattern=r"^[A-Za-z0-9_-]{11}$")]


class VideoItem(_Event):
    id: VideoId
    title: Annotated[str, Field(min_length=1, max_length=200)]
    channel: Annotated[str, Field(max_length=100)]


class VideoQueueEvent(_Event):
    """The videos found for a request, played in YouTube's embedded player from ``index``.
    A new ``seq`` is a new list (even with the same videos): the screen starts it over."""

    type: Literal["video_queue"] = "video_queue"
    seq: Annotated[int, Field(ge=1)]
    items: Annotated[list[VideoItem], Field(min_length=1, max_length=50)]
    index: Annotated[int, Field(ge=0, le=49)] = 0


class VideoControlEvent(_Event):
    """Asked by voice ("pausa o vídeo", "próximo vídeo"): the screen does it."""

    type: Literal["video_control"] = "video_control"
    action: Literal["pause", "resume", "next", "previous"]


# --- AI routing (which provider answers, and what leaves the device) ------------------

ProviderName = Annotated[str, Field(min_length=1, max_length=32, pattern=r"^[a-z_]+$")]


class AssistantRouteEvent(_Event):
    """A model call is starting: who answers, why, and whether data leaves the device
    (``cloud``; ``sends`` lists what goes: text, image). The screen shows a cloud badge."""

    type: Literal["assistant_route"] = "assistant_route"
    request_id: RequestId | None = None
    provider: ProviderName
    model: Annotated[str, Field(max_length=100)] | None = None
    reason: Annotated[str, Field(max_length=200)]
    cloud: bool
    sends: list[Literal["text", "image", "audio"]]
    fallback_from: ProviderName | None = None


class AssistantModelCallEvent(_Event):
    """A model call ended (dashboard metrics)."""

    type: Literal["assistant_model_call"] = "assistant_model_call"
    request_id: RequestId | None = None
    provider: ProviderName
    model: Annotated[str, Field(max_length=100)] | None = None
    ok: bool
    error: AssistantErrorKind | None = None
    ttft_ms: Annotated[int, Field(ge=0)] | None = None
    total_ms: Annotated[int, Field(ge=0)]
    input_tokens: Annotated[int, Field(ge=0)] | None = None
    output_tokens: Annotated[int, Field(ge=0)] | None = None
    tokens_per_second: Annotated[float, Field(ge=0)] | None = None


ServerEvent = Annotated[
    StateEvent
    | ExpressionEvent
    | SpeakingEvent
    | OpenGameEvent
    | CloseGameEvent
    | AnimationEvent
    | ShowMessageEvent
    | HardwareButtonEvent
    | ErrorEvent
    | AssistantStateEvent
    | AssistantUserMessageEvent
    | AssistantResponseStartedEvent
    | AssistantResponseChunkEvent
    | AssistantResponseCompletedEvent
    | AssistantResponseCancelledEvent
    | AssistantToolRequestedEvent
    | AssistantToolCompletedEvent
    | AssistantToolFailedEvent
    | AssistantErrorEvent
    | AppModeEvent
    | PowerConfirmEvent
    | MemoryChangedEvent
    | PhotosChangedEvent
    | CameraCaptureEvent
    | CameraCaptureEndedEvent
    | SpotifyPairingEvent
    | VideoQueueEvent
    | VideoControlEvent
    | AssistantRouteEvent
    | AssistantModelCallEvent,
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


class PhotosClosedEvent(_Event):
    """The person left the photo gallery (B on the grid). BMO's face is back."""

    type: Literal["photos_closed"] = "photos_closed"


class OverlayClosedEvent(_Event):
    """The person left the music mode, the video mode or the settings (B). BMO's face is
    back; music keeps playing, a video stops."""

    type: Literal["overlay_closed"] = "overlay_closed"
    overlay: Literal["music", "video", "settings"]


class TouchEvent(_Event):
    type: Literal["touch"] = "touch"
    target: Literal["face"]


class SpeechEvent(_Event):
    """The screen presented BMO's answer: text shown (M1) or audio played (M2+)."""

    type: Literal["speech"] = "speech"
    request_id: RequestId
    status: Literal["started", "completed", "cancelled", "failed"]


class AssistantListeningEvent(_Event):
    """The user is composing input (typing now; push-to-talk held in M2)."""

    type: Literal["assistant_listening"] = "assistant_listening"
    active: bool


class PushToTalkEvent(_Event):
    """The push-to-talk button: ``start`` interrupts BMO and opens the microphone, ``end``
    closes it (the recording or transcript follows over HTTP), ``cancel`` discards it."""

    type: Literal["push_to_talk"] = "push_to_talk"
    action: Literal["start", "end", "cancel"]


class ScreenMetricsEvent(_Event):
    """The screen's frame rate while a game runs (resource policy: local inference must
    not slow the RPG down)."""

    type: Literal["screen_metrics"] = "screen_metrics"
    fps: Annotated[float, Field(ge=0, le=500)]


class VideoStateEvent(_Event):
    """What the video mode's player is doing, sent when it changes (``seq`` and ``index``
    say which list and which video). ``failed``: no video of the list can play here."""

    type: Literal["video_state"] = "video_state"
    seq: Annotated[int, Field(ge=1)]
    index: Annotated[int, Field(ge=0, le=49)]
    status: Literal["loading", "playing", "paused", "ended", "failed"]


ClientEvent = Annotated[
    ButtonInputEvent
    | GameStartedEvent
    | GameEndedEvent
    | PhotosClosedEvent
    | OverlayClosedEvent
    | TouchEvent
    | SpeechEvent
    | AssistantListeningEvent
    | PushToTalkEvent
    | ScreenMetricsEvent
    | VideoStateEvent,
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
