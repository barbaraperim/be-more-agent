"""The assistant state machine (docs/assistant.md §4).

Every allowed transition is listed in ``TRANSITIONS``. Transitions that belong to a request
carry its id; once a newer request has started (or the request was cancelled), the old id is
stale and its transitions are ignored, so a late answer never changes BMO's state.
"""

from __future__ import annotations

import logging
from dataclasses import dataclass
from typing import Literal, get_args

log = logging.getLogger(__name__)

AssistantState = Literal[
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
ASSISTANT_STATES: tuple[AssistantState, ...] = get_args(AssistantState)

MicrophonePolicy = Literal["wake_word", "push_to_talk", "open", "closed", "suspended"]


@dataclass(frozen=True)
class StatePolicy:
    microphone: MicrophonePolicy
    cancellable: bool
    accepts_input: bool  # a new message may start from here (interrupting if busy)


POLICIES: dict[AssistantState, StatePolicy] = {
    "idle": StatePolicy("wake_word", cancellable=False, accepts_input=True),
    "sleeping": StatePolicy("push_to_talk", cancellable=False, accepts_input=True),
    "listening": StatePolicy("open", cancellable=True, accepts_input=True),
    "transcribing": StatePolicy("closed", cancellable=True, accepts_input=True),
    "thinking": StatePolicy("closed", cancellable=True, accepts_input=True),
    "executing_tool": StatePolicy("closed", cancellable=True, accepts_input=True),
    # Wake word suspended while BMO talks, so its own voice is not taken as a command.
    "speaking": StatePolicy("suspended", cancellable=True, accepts_input=True),
    "interrupted": StatePolicy("closed", cancellable=False, accepts_input=True),
    "offline": StatePolicy("push_to_talk", cancellable=False, accepts_input=True),
    "error": StatePolicy("closed", cancellable=False, accepts_input=True),
}

_START = {"listening", "transcribing", "thinking"}
TRANSITIONS: dict[AssistantState, frozenset[AssistantState]] = {
    "idle": frozenset({*_START, "sleeping", "offline"}),
    "sleeping": frozenset({*_START, "idle", "offline"}),
    "listening": frozenset({"transcribing", "thinking", "idle", "interrupted"}),
    # transcribing -> speaking/offline: "BMO didn't hear anything" or the transcriber is down.
    "transcribing": frozenset(
        {"thinking", "idle", "error", "offline", "speaking", "interrupted", "listening"}
    ),
    "thinking": frozenset(
        {"speaking", "executing_tool", "error", "offline", "interrupted", "idle"}
    ),
    "executing_tool": frozenset({"thinking", "speaking", "error", "offline", "interrupted"}),
    # Speaking → executing_tool: the model may say "deixa eu ver" and then call a tool.
    "speaking": frozenset(
        {"idle", "interrupted", "listening", "thinking", "executing_tool", "error", "offline"}
    ),
    "interrupted": frozenset({*_START, "idle"}),
    # Offline (the last answer could not reach a model) BMO may still rest (docs/rest-mode.md).
    "offline": frozenset({*_START, "idle", "sleeping"}),
    "error": frozenset({*_START, "idle", "offline"}),
}


class InvalidTransition(RuntimeError):
    pass


class AssistantStateMachine:
    def __init__(self) -> None:
        self.state: AssistantState = "idle"
        self.request_id: str | None = None

    def is_current(self, request_id: str | None) -> bool:
        return request_id is not None and request_id == self.request_id

    def can(self, to: AssistantState) -> bool:
        return to == self.state or to in TRANSITIONS[self.state]

    def begin(self, request_id: str, to: AssistantState = "thinking") -> None:
        """Start a new request (the previous one, if any, must already be interrupted)."""
        self._move(to)
        self.request_id = request_id

    def transition(self, to: AssistantState, request_id: str | None) -> bool:
        """Move for a request. Returns False (and does nothing) if the request is stale."""
        if not self.is_current(request_id):
            log.debug("ignoring stale transition to %s (%s)", to, request_id)
            return False
        self._move(to)
        return True

    def finish(self, request_id: str | None, to: AssistantState = "idle") -> bool:
        """End a request: move to a resting state and forget the id."""
        if not self.transition(to, request_id):
            return False
        self.request_id = None
        return True

    def force(self, to: AssistantState) -> None:
        """Move without a request (listening from the UI, interruption, waking up)."""
        self._move(to)

    def _move(self, to: AssistantState) -> None:
        if not self.can(to):
            raise InvalidTransition(f"{self.state} -> {to}")
        self.state = to
