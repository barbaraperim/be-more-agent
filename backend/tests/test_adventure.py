"""BMO outside the game and the adventure (docs/adventure.md): the projection kept next to
the save and used only while it matches it, the read-only tool and its local answers, what it
never does (change a save, reveal what is locked, follow a web page, go back out to the
internet), and the small lines on the way back from the game."""

from __future__ import annotations

import copy
import json
from pathlib import Path
from typing import Any

import pytest

from app.assistant.orchestrator import ToolServices
from app.assistant.providers.commands import match_command
from app.assistant.providers.mock import MockLLMProvider
from app.assistant.types import Message, ToolCall
from app.game.adventure import (
    ACK_LINES,
    Acknowledger,
    AdventureLedger,
    acknowledgement,
    adventure_line,
    sanitize_summary,
)
from app.saves import SaveFileStore
from tests.assistant_helpers import make_orchestrator, run_to_completion
from tests.test_api import make_client, skip_snapshot

pytestmark = pytest.mark.anyio


def summary(**over: Any) -> dict[str, Any]:
    base: dict[str, Any] = {
        "version": 1,
        "campaign": "in_progress",
        "chapter": {"label": "Capítulo II", "title": "Receita para dois"},
        "chaptersCompleted": ["Uma cartografia incompleta"],
        "sideQuestsCompleted": [],
        "places": ["Apartamento do Luís", "Bar do Ubá"],
        "cats": [{"name": "Sirius", "known": ["Agitado e serelepe: quer brincar sempre."]}],
        "recipes": ["Ceviche Peruano"],
        "records": [],
        "titles": {
            "worn": "Guerreiro de Moral Duvidosa",
            "earned": ["Guerreiro de Moral Duvidosa"],
        },
        "transit": {"unlocked": True, "lines": 3, "trains": 1, "trips": 4, "km": 12.5},
        "cartography": {"active": True, "stage": 2},
        "theatre": {"known": False, "endings": 0},
        "impostor": {"played": 0},
    }
    base.update(over)
    return base


def save(save_id: str = "s1", revision: int = 1) -> dict[str, Any]:
    return {"version": 30, "meta": {"saveId": save_id, "revision": revision}, "player": {}}


def ledger(tmp_path: Path) -> tuple[AdventureLedger, SaveFileStore]:
    store = SaveFileStore(tmp_path / "game")
    return AdventureLedger(store), store


def put(store: SaveFileStore, led: AdventureLedger, slot: str, data: dict, summ: Any) -> None:
    store.write(slot, data, force=True)
    led.store(slot, data, summ)


# --- the projection ----------------------------------------------------------------------------


def test_only_known_fields_bounded_lengths() -> None:
    raw = summary(places=["x" * 500] * 500, extra="nope")
    raw["cats"].append({"name": 7})
    clean = sanitize_summary(raw)
    assert clean is not None and "extra" not in clean
    assert len(clean["places"]) == 60 and len(clean["places"][0]) == 120
    assert [c["name"] for c in clean["cats"]] == ["Sirius"]
    assert sanitize_summary({"version": 2}) is None
    assert sanitize_summary(summary(campaign="hacked")) is None
    assert sanitize_summary("x") is None


def test_used_only_while_it_matches_the_save(tmp_path: Path) -> None:
    led, store = ledger(tmp_path)
    assert led.current() == {"state": "no_save"}  # works with no save at all
    put(store, led, "main", save("s1", 1), summary())
    cur = led.current()
    assert cur["state"] == "ok" and cur["summary"]["transit"]["lines"] == 3
    # Restored backup (older revision) or a new adventure: nothing stale is reported.
    store.write("main", save("s1", 2), force=True)
    assert led.current() == {"state": "unknown"}
    put(store, led, "main", save("s2", 1), None)  # an old game without projections
    assert led.current() == {"state": "unknown"}
    assert not (tmp_path / "game/slots/main/summary.json").exists()
    # A deleted save: no achievements that are not there.
    put(store, led, "main", save("s3", 1), summary())
    (tmp_path / "game/slots/main/save.json").unlink()
    assert led.current() == {"state": "no_save"}


def test_switching_slots_never_mixes_adventures(tmp_path: Path) -> None:
    led, store = ledger(tmp_path)
    put(store, led, "main", save("a", 1), summary())
    put(store, led, "aventura2", save("b", 1), summary(recipes=[], cats=[]))
    cur = led.current()
    assert cur["slot"] == "aventura2" and cur["summary"]["cats"] == []
    put(store, led, "main", save("a", 2), summary())
    assert led.current()["summary"]["cats"][0]["name"] == "Sirius"
    # survives a restart (files only)
    assert AdventureLedger(SaveFileStore(tmp_path / "game")).current()["slot"] == "main"


# --- answers ------------------------------------------------------------------------------------


def test_lines_use_the_real_numbers_and_only_what_was_found() -> None:
    s = sanitize_summary(summary())
    assert "três linhas" in adventure_line(s, "transporte")
    assert "Sirius" in adventure_line(s, "gatos")
    assert "apoio moral" in adventure_line(s, "receitas")
    assert adventure_line(s, "titulos").startswith("Guerreiro de Moral Duvidosa!")
    # The theatre not found yet: Lestat is never confirmed.
    line = adventure_line(s, "teatro")
    assert "Lestat" not in line and "vampiro" not in line
    known = sanitize_summary(summary(theatre={"known": True, "endings": 1}))
    assert "vampiros" in adventure_line(known, "teatro")
    assert "compreender algumas conexões" in adventure_line(s, "projeto")
    after = sanitize_summary(summary(cartography={"active": True, "stage": 4}))
    assert "entre elas" in adventure_line(after, "projeto")
    ended = sanitize_summary(summary(campaign="ended"))
    assert "Lich foi derrotado" in adventure_line(ended, "campanha")
    assert "Capítulo II" in adventure_line(s, "campanha")
    off = sanitize_summary(summary(titles={"worn": None, "earned": ["Guardião"]}))
    assert "não está usando nenhum título" in adventure_line(off, "titulos")
    assert "Quer começar" in adventure_line(None, "gatos", "no_save")


@pytest.mark.parametrize(
    ("text", "topic"),
    [
        ("BMO, o que você achou da minha rede de metrô?", "transporte"),
        ("Quais gatos a gente já encontrou?", "gatos"),
        ("Qual é o meu título?", "titulos"),
        ("Você lembra do Lestat?", "teatro"),
        ("Acabou nossa aventura?", "campanha"),
        ("quais receitas a gente aprendeu", "receitas"),
    ],
)
def test_simple_questions_are_answered_locally(text: str, topic: str) -> None:
    call = match_command(text)
    assert call is not None and call.name == "get_adventure" and call.arguments == {"topic": topic}


def test_vaguer_questions_go_to_the_model() -> None:
    assert match_command("o que a gente poderia cozinhar hoje?") is None
    assert match_command("o que você achou da minha rede de afetos") is None


def test_over_http_the_save_carries_its_projection_and_the_tool_reads_it(tmp_path: Path) -> None:
    with make_client(save_dir=tmp_path) as client:
        rt = client.app.state.runtime  # type: ignore[attr-defined]
        body = {"save": save("x", 1), "force": True, "summary": summary()}
        assert client.put("/api/game/saves/main", json=body).status_code == 200
        before = (rt.saves.root / "slots/main/save.json").read_bytes()
        with client.websocket_connect("/ws") as ws:
            skip_snapshot(ws)
            out = client.post(
                "/api/assistant/message", json={"text": "quais gatos a gente já encontrou?"}
            )
            assert out.status_code == 202
            for _ in range(60):
                event = ws.receive_json()
                if event["type"] == "assistant_response_completed":
                    break
        assert "Sirius" in event["text"] and "registros felinos" in event["text"]
        assert (rt.saves.root / "slots/main/save.json").read_bytes() == before  # read-only


# --- the tool inside a conversation -------------------------------------------------------------


def adventure_orchestrator(provider: MockLLMProvider, led: AdventureLedger, **kw: Any) -> Any:
    orch, rec, device = make_orchestrator(
        provider, services=ToolServices(adventure=led, **kw), max_tool_calls=6
    )
    device.extra_caps = {"web_search", "game"}
    return orch, rec


async def test_the_tool_needs_the_persons_own_question_and_changes_nothing(
    tmp_path: Path,
) -> None:
    led, store = ledger(tmp_path)
    put(store, led, "main", save(), summary())
    snapshot = copy.deepcopy(led.current())
    call = Message(role="assistant", tool_calls=(ToolCall("a1", "get_adventure", {}),))
    provider = MockLLMProvider([call, Message(role="assistant", text="Ok")], chunk_delay_s=0)
    orch, rec = adventure_orchestrator(provider, led)
    await orch.submit_text("me conta uma piada")
    await run_to_completion(orch)
    result = provider.requests[1].messages[-1].tool_results[0]
    assert not result.ok and result.data["error"] == "not_requested"

    provider = MockLLMProvider([call, Message(role="assistant", text="Ok")], chunk_delay_s=0)
    orch, rec = adventure_orchestrator(provider, led)
    await orch.submit_text("como está a nossa aventura no jogo?")
    await run_to_completion(orch)
    result = provider.requests[1].messages[-1].tool_results[0]
    assert result.ok and "ficção" in result.data["note"]
    assert "Apartamento" not in json.dumps(result.data["facts"])  # resumo: counts only
    assert led.current() == snapshot


async def test_nothing_goes_to_the_internet_after_game_data_was_read(tmp_path: Path) -> None:
    from tests.test_web_search import FakeBackend, service

    led, store = ledger(tmp_path)
    put(store, led, "main", save(), summary())
    backend = FakeBackend()
    svc, _ = service(backend)
    calls = Message(
        role="assistant",
        tool_calls=(
            ToolCall("a1", "get_adventure", {"topic": "gatos"}),
            ToolCall("w1", "web_search", {"query": "Sirius gato preto"}),
        ),
    )
    provider = MockLLMProvider([calls, Message(role="assistant", text="Ok")], chunk_delay_s=0)
    orch, _ = adventure_orchestrator(provider, led, web_search=svc)
    await orch.submit_text("quais gatos do jogo você lembra?")
    await run_to_completion(orch)
    sent = {r.name: r for r in provider.requests[1].messages[-1].tool_results}
    assert sent["get_adventure"].ok
    assert not sent["web_search"].ok and sent["web_search"].data["error"] == (
        "not_after_private_data"
    )
    assert backend.calls == []


async def test_a_web_page_cannot_make_bmo_read_the_adventure(tmp_path: Path) -> None:
    from tests.test_web_search import InjectingBackend, search_call, service

    led, store = ledger(tmp_path)
    put(store, led, "main", save(), summary())
    svc, _ = service(InjectingBackend())
    injected = Message(role="assistant", tool_calls=(ToolCall("a1", "get_adventure", {}),))
    provider = MockLLMProvider(
        [search_call(), injected, Message(role="assistant", text="Sol.")], chunk_delay_s=0
    )
    orch, _ = adventure_orchestrator(provider, led, web_search=svc)
    await orch.submit_text("vai fazer sol amanhã?")
    await run_to_completion(orch)
    result = provider.requests[2].messages[-1].tool_results[0]
    assert not result.ok and result.data["error"] == "not_requested"


# --- on the way back from the game --------------------------------------------------------------


def test_at_most_one_line_for_what_is_new_most_important_first() -> None:
    a = sanitize_summary(summary())
    assert acknowledgement(a, a) is None
    more = sanitize_summary(
        summary(
            sideQuestsCompleted=["Consumir com cautela"], transit={"lines": 4, "unlocked": True}
        )
    )
    assert acknowledgement(a, more) == ("quest:2", ACK_LINES["quest"])
    lines = sanitize_summary(summary(transit={"lines": 4, "unlocked": True}))
    assert acknowledgement(a, lines) == ("transit:4", ACK_LINES["transit"])
    lich = sanitize_summary(summary(campaign="lich_defeated", sideQuestsCompleted=["x"]))
    assert acknowledgement(a, lich) == ("lich", ACK_LINES["lich"])
    imp = sanitize_summary(summary(impostor={"played": 1}))
    assert acknowledgement(a, imp) == ("impostor", ACK_LINES["impostor"])
    assert acknowledgement(None, a) is None


def test_each_milestone_once_per_adventure_and_not_too_often(tmp_path: Path) -> None:
    now = [0.0]
    ack = Acknowledger(tmp_path, cooldown_s=1800, clock=lambda: now[0])
    found = ("transit:4", ACK_LINES["transit"])
    assert ack.take("s1", found) == ACK_LINES["transit"]
    now[0] = 10.0
    assert ack.take("s1", ("quest:2", ACK_LINES["quest"])) is None  # too soon
    now[0] = 4000.0
    assert ack.take("s1", found) is None  # never the same milestone twice
    assert ack.take("s2", found) == ACK_LINES["transit"]  # another adventure: its own
    # survives a restart
    again = Acknowledger(tmp_path, cooldown_s=0, clock=lambda: now[0])
    assert again.take("s1", found) is None


async def test_back_from_the_game_shows_one_line_only_on_the_face(tmp_path: Path) -> None:
    with make_client(save_dir=tmp_path) as client:
        rt = client.app.state.runtime  # type: ignore[attr-defined]
        rt.saves.write("main", save("z", 1), force=True)
        rt.adventure.store("main", save("z", 1), summary())
        before = rt.adventure.snapshot()
        rt.saves.write("main", save("z", 2), force=True)
        rt.adventure.store("main", save("z", 2), summary(transit={"lines": 5, "unlocked": True}))
        shown: list[str] = []

        async def emit(event: Any) -> None:
            if getattr(event, "type", "") == "show_message":
                shown.append(event.text)

        rt.emit = emit  # type: ignore[method-assign]
        await rt._acknowledge(before, wait_s=0)
        assert shown == [ACK_LINES["transit"]]
        await rt._acknowledge(before, wait_s=0)
        assert shown == [ACK_LINES["transit"]]  # once
