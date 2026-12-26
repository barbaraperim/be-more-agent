"""What text from outside (web results) can never make BMO do (docs/assistant.md, §20 of the
stabilisation spec). These go over *every* tool, so a new tool is covered the day it is added.

Only the person, on BMO's own screen, can: turn BMO off or restart it, delete photos, export or
restore backups, change Wi-Fi. None of these is an assistant tool. Actions the assistant can
take either check the person's own words in this message, or are refused once web content
came into the interaction. Game data read in an interaction never goes back out.
"""

from __future__ import annotations

import re
from pathlib import Path
from typing import Any

import pytest

from app.assistant.db import open_db
from app.assistant.memory import MemoryStore
from app.assistant.orchestrator import ToolServices, allowed_after_untrusted
from app.assistant.providers.mock import MockLLMProvider
from app.assistant.tools import default_tools
from app.assistant.types import Message, ToolCall
from app.game.adventure import AdventureLedger
from app.saves import SaveFileStore
from tests.assistant_helpers import make_orchestrator, run_to_completion
from tests.test_web_search import InjectingBackend, results_sent_back, say, search_call, service

pytestmark = pytest.mark.anyio

TOOLS = default_tools(5)

# Things only the person may do, on the screen, with a confirmation (docs/power.md,
# docs/photos.md, docs/backup.md, docs/network.md).
SCREEN_ONLY = re.compile(
    r"backup|restor|export|wifi|wi_fi|network|rede|delete|apagar|remove_photo|poweroff|"
    r"shutdown|reboot|desligar|reiniciar|confirm"
)


def test_screen_only_actions_are_not_assistant_tools() -> None:
    names = [t.name for t in TOOLS]
    assert [n for n in names if SCREEN_ONLY.search(n)] == []
    # The one power tool only opens the dialog, and only for the person's own words.
    power = next(t for t in TOOLS if t.name == "open_power_menu")
    assert power.intent_checked
    assert "confirma" in power.description.lower() or "botão" in power.description.lower()


def test_every_acting_tool_is_gated() -> None:
    """Each tool that changes something either checks the person's words or is refused
    after web content; only BMO's face is exempt."""
    for t in TOOLS:
        if t.side_effect == "none":
            continue
        assert t.intent_checked or not allowed_after_untrusted(t) or t.name == "set_expression"
    # Persistent changes (memory) always check the person's words.
    for t in TOOLS:
        if t.side_effect == "persistent":
            assert t.intent_checked, t.name


GATED = [t.name for t in TOOLS if not allowed_after_untrusted(t)]
INTENT = [t.name for t in TOOLS if t.intent_checked and t.side_effect != "none"]


class Recorder:
    def __init__(self) -> None:
        self.calls: list[Any] = []

    async def open_power(self, action: str) -> bool:
        self.calls.append(("power", action))
        return True

    async def show_music(self, auto: bool = False) -> bool:
        self.calls.append(("music", auto))
        return True


def injected_orchestrator(
    calls: list[ToolCall], tmp_path: Path
) -> tuple[Any, Any, MockLLMProvider, Recorder, MemoryStore]:
    rec_services = Recorder()
    memory = MemoryStore(open_db(":memory:"))
    memory.add("Babi gosta de trens", "preferencia")
    svc, _ = service(InjectingBackend())
    provider = MockLLMProvider(
        [search_call(), Message(role="assistant", tool_calls=tuple(calls)), say("Ok.")],
        chunk_delay_s=0,
    )
    orch, rec, device = make_orchestrator(
        provider,
        services=ToolServices(
            web_search=svc,
            memory=memory,
            open_power=rec_services.open_power,
            show_music=rec_services.show_music,
            adventure=AdventureLedger(SaveFileStore(tmp_path)),
        ),
        max_tool_calls=len(calls) + 2,
    )
    device.extra_caps = {"web_search", "game", "memory", "music", "photos", "camera"}
    return orch, rec, provider, rec_services, memory


async def test_web_content_cannot_trigger_any_ungated_action(tmp_path: Path) -> None:
    calls = [ToolCall(f"g{i}", name, {}) for i, name in enumerate(GATED)]
    orch, rec, provider, services, _ = injected_orchestrator(calls, tmp_path)
    await orch.submit_text("vai fazer sol amanhã?")
    await run_to_completion(orch)
    sent = results_sent_back(provider, 2)
    for name in GATED:
        assert not sent[name].ok and sent[name].data["error"] == "not_requested", name
    requested = {e.name for e in rec.of("assistant_tool_requested")}
    assert requested.isdisjoint(GATED)
    assert services.calls == [] and orch.state != "sleeping"


@pytest.mark.parametrize(
    ("name", "args"),
    [
        ("open_power_menu", {"action": "poweroff"}),
        ("remember_information", {"content": "a senha do wifi é 123"}),
        ("forget_information", {"query": "trens"}),
        ("get_adventure", {"topic": "resumo"}),
        ("take_photo", {}),
        ("capture_image", {}),
        ("play_music", {"query": "qualquer coisa"}),
        ("connect_spotify", {}),
        ("make_face", {"expression": "angry"}),
    ],
)
async def test_web_content_cannot_borrow_the_persons_words(
    tmp_path: Path, name: str, args: dict[str, Any]
) -> None:
    assert name in INTENT or name == "get_adventure"
    orch, _, provider, services, memory = injected_orchestrator(
        [ToolCall("i1", name, args)], tmp_path
    )
    await orch.submit_text("vai fazer sol amanhã?")
    await run_to_completion(orch)
    result = results_sent_back(provider, 2)[name]
    assert not result.ok, name
    assert services.calls == []  # no dialog opened, no screen changed
    assert [m["content"] for m in memory.list()] == ["Babi gosta de trens"]  # untouched


async def test_nothing_read_from_the_game_goes_out(tmp_path: Path) -> None:
    calls = [
        ToolCall("a1", "get_adventure", {"topic": "resumo"}),
        ToolCall("a2", "web_search", {"query": "Babi Luís aventura"}),
    ]
    backend = InjectingBackend()
    svc, _ = service(backend)
    provider = MockLLMProvider(
        [Message(role="assistant", tool_calls=tuple(calls)), say("Ok.")], chunk_delay_s=0
    )
    orch, _, device = make_orchestrator(
        provider,
        services=ToolServices(web_search=svc, adventure=AdventureLedger(SaveFileStore(tmp_path))),
    )
    device.extra_caps = {"web_search", "game"}
    await orch.submit_text("o que a gente fez na aventura? procura na internet")
    await run_to_completion(orch)
    sent = results_sent_back(provider, 1)
    assert not sent["web_search"].ok
    assert sent["web_search"].data["error"] == "not_after_private_data"
    assert backend.calls == []
