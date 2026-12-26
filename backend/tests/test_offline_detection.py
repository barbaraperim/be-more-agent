"""BMO knows there is no internet from the network itself, and his face shows it (BE-85).

Before: the router noticed only after a model call failed, and the face went back to "idle"
whenever Ollama or a local command answered, so it never showed the small cloud offline.
"""

from __future__ import annotations

import asyncio
from typing import Any

import pytest

from app.assistant.speech import MockSpeechToText, SpeechRouter
from app.assistant.speech.router import SpeechEntry
from app.network.manager import NetworkStatus
from app.network.service import internet_missing
from tests.assistant_helpers import finish_speech, make_orchestrator
from tests.test_ai_routing import Named, collect, make_router, req
from tests.test_api import make_client

pytestmark = pytest.mark.anyio


def status(internet: str, *, available: bool = True) -> NetworkStatus:
    return NetworkStatus(
        available=available,
        connected=internet != "none",
        adapter="nmcli",
        internet=internet,  # type: ignore[arg-type]
    )


def test_what_networkmanager_says_about_the_internet() -> None:
    assert internet_missing(status("none")) is True
    assert internet_missing(status("limited")) is True
    assert internet_missing(status("portal")) is True  # a login page is not the internet
    assert internet_missing(status("full")) is False
    assert internet_missing(status("unknown")) is None  # cannot tell: change nothing
    assert internet_missing(status("full", available=False)) is None  # no NetworkManager


async def test_the_router_goes_local_before_any_call_fails() -> None:
    groq, ollama = Named("groq"), Named("ollama")
    router, events = make_router(groq=groq, ollama=ollama)
    router.set_network_offline(True)
    assert router.offline() and router.network_offline
    text, _ = await collect(router, req("oi"))
    assert text == "resposta de ollama" and groq.calls == 0
    assert events[0][1]["reason"] == "sem internet: modelo local"
    # A failed call had also marked it offline for a while: internet back clears that too.
    router._offline_until = router._clock() + 100
    router.set_network_offline(False)
    assert not router.offline()


def test_speech_skips_the_cloud_when_the_network_is_down() -> None:
    offline = False
    stt = SpeechRouter(
        [
            SpeechEntry("groq", MockSpeechToText("nuvem"), True),
            SpeechEntry("whisper_cpp", MockSpeechToText("local"), False),
        ],
        offline=lambda: offline,
    )
    assert [e.name for e, _ in stt.usable()] == ["groq", "whisper_cpp"]
    offline = True
    assert [e.name for e, _ in stt.usable()] == ["whisper_cpp"]


async def test_an_answer_from_ollama_ends_on_the_offline_face() -> None:
    router, _ = make_router(ollama=Named("ollama"))
    router.set_network_offline(True)
    orch, rec, _ = make_orchestrator(router)
    await finish_speech(orch, await orch.submit_text("oi BMO"))
    assert rec.of("assistant_response_completed")[0].text == "resposta de ollama"
    assert rec.states()[-1] == "offline" and orch.state == "offline"


async def test_the_face_follows_the_network_while_bmo_waits() -> None:
    router, _ = make_router(groq=Named("groq"))
    orch, rec, _ = make_orchestrator(router)
    await orch.network_changed(online=False)
    assert orch.state == "offline" and rec.states() == ["offline"]
    await orch.network_changed(online=False)  # nothing new
    assert rec.states() == ["offline"]
    await orch.network_changed(online=True)
    assert orch.state == "idle" and rec.states() == ["offline", "idle"]
    # Waking up without internet: straight to the offline face.
    router.set_network_offline(True)
    await orch.sleep()
    assert await orch.wake()
    assert orch.state == "offline"
    # Asleep, BMO stays asleep: the network does not wake him.
    await orch.sleep()
    await orch.network_changed(online=True)
    assert orch.state == "sleeping"


async def test_an_answer_under_way_is_not_interrupted_by_the_network() -> None:
    router, _ = make_router(groq=Named("groq"))
    orch, _, _ = make_orchestrator(router)
    rid = await orch.submit_text("oi")
    assert orch.busy
    await orch.network_changed(online=False)
    assert orch.busy and orch.state != "offline"
    router.set_network_offline(True)
    await finish_speech(orch, rid)
    assert orch.state == "offline"  # it ends on the right face by itself


def test_the_device_notices_the_internet_from_the_network(tmp_path: Any) -> None:
    with make_client(save_dir=tmp_path / "game", assistant_data_dir=tmp_path / "a") as client:
        rt: Any = client.app.state.runtime  # type: ignore[attr-defined]
        asyncio.run(rt.network.status())
        assert not rt.provider.offline() and rt.assistant.state == "idle"
        rt.network.manager.internet = "none"
        asyncio.run(rt.network.status())
        assert rt.provider.network_offline and rt.provider.offline()
        assert rt.assistant.state == "offline"
        assert client.get("/api/dev/ai/status").json()["routing"]["offline"] is True
        rt.network.manager.internet = "full"
        asyncio.run(rt.network.status())
        assert not rt.provider.offline() and rt.assistant.state == "idle"
