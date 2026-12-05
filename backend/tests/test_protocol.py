"""Contract tests: the backend models must agree with contracts/examples.json."""

import json
from pathlib import Path

import pytest
from pydantic import ValidationError

from app.protocol import (
    ExpressionEvent,
    OpenGameEvent,
    StateEvent,
    client_event_adapter,
    dump_event,
    server_event_adapter,
)

EXAMPLES = json.loads(
    (Path(__file__).resolve().parents[2] / "contracts" / "examples.json").read_text()
)


@pytest.mark.parametrize("raw", EXAMPLES["serverToClient"]["valid"])
def test_valid_server_events_parse_and_round_trip(raw: dict) -> None:
    event = server_event_adapter.validate_python(raw)
    assert json.loads(dump_event(event)) == raw


@pytest.mark.parametrize("raw", EXAMPLES["serverToClient"]["invalid"])
def test_invalid_server_events_are_rejected(raw: dict) -> None:
    with pytest.raises(ValidationError):
        server_event_adapter.validate_python(raw)


@pytest.mark.parametrize("raw", EXAMPLES["clientToServer"]["valid"])
def test_valid_client_events_parse(raw: dict) -> None:
    event = client_event_adapter.validate_json(json.dumps(raw))
    assert event.type == raw["type"]


@pytest.mark.parametrize("raw", EXAMPLES["clientToServer"]["invalid"])
def test_invalid_client_events_are_rejected(raw: dict) -> None:
    with pytest.raises(ValidationError):
        client_event_adapter.validate_json(json.dumps(raw))


def test_wire_format_is_camel_case() -> None:
    assert json.loads(dump_event(OpenGameEvent(game_id="demo"))) == {
        "type": "open_game",
        "gameId": "demo",
        "resume": False,
    }
    assert json.loads(dump_event(StateEvent(expression="happy")))["protocolVersion"] == 1


def test_type_field_is_fixed() -> None:
    assert ExpressionEvent(value="sad").type == "expression"
