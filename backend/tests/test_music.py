"""Music mode: playback state (local receiver first, Web API cached with backoff), the
buttons, and audio focus applied only to BMO's own receiver. No network: fakes answer
through httpx.MockTransport."""

from __future__ import annotations

import json
import time
from pathlib import Path
from typing import Any

import httpx
import pytest

from app.assistant.spotify import SpotifyService
from app.music.librespot import LibrespotClient, parse_status
from app.music.player import MusicPlayer
from tests.test_api import make_client

pytestmark = pytest.mark.anyio


class FakeReceiver:
    """go-librespot's local API."""

    def __init__(self, *, up: bool = True, session: bool = True) -> None:
        self.up = up
        self.paused = False
        self.volume = 60  # of 100 steps
        self.session = session
        self.calls: list[tuple[str, Any]] = []

    def __call__(self, request: httpx.Request) -> httpx.Response:
        if not self.up:
            raise httpx.ConnectError("refused")
        body = json.loads(request.content) if request.content else None
        path = request.url.path
        if path != "/status":
            self.calls.append((path, body))
        if path == "/status":
            return httpx.Response(
                200,
                json={
                    "username": "luis" if self.session else "",
                    "device_name": "BMO",
                    "stopped": False,
                    "paused": self.paused,
                    "buffering": False,
                    "volume": self.volume,
                    "volume_steps": 100,
                    "track": {
                        "uri": "spotify:track:1",
                        "name": "Baby",
                        "artist_names": ["Os Mutantes"],
                        "album_name": "Os Mutantes",
                        "album_cover_url": "https://i.scdn.co/image/x",
                        "position": 30_000,
                        "duration": 180_000,
                    },
                },
            )
        if path == "/player/pause":
            self.paused = True
        elif path == "/player/resume":
            self.paused = False
        elif path == "/player/volume":
            self.volume = body["volume"]
        return httpx.Response(200)


class FakeWebApi:
    def __init__(self) -> None:
        self.calls: list[str] = []
        self.fail: httpx.Response | None = None
        self.playing = True
        self.volume = 50

    def __call__(self, request: httpx.Request) -> httpx.Response:
        path = request.url.path
        self.calls.append(f"{request.method} {path}")
        if self.fail is not None:
            return self.fail
        if path == "/v1/me/player":
            return httpx.Response(
                200,
                json={
                    "is_playing": self.playing,
                    "progress_ms": 10_000,
                    "device": {
                        "name": "Pixel",
                        "type": "Smartphone",
                        "volume_percent": self.volume,
                    },
                    "item": {
                        "name": "Ando Meio Desligado",
                        "uri": "spotify:track:2",
                        "duration_ms": 200_000,
                        "artists": [{"name": "Os Mutantes"}],
                        "album": {
                            "name": "A Divina Comédia",
                            "images": [
                                {"url": "big", "width": 640},
                                {"url": "mid", "width": 300},
                                {"url": "small", "width": 64},
                            ],
                        },
                    },
                },
            )
        if path == "/v1/me/player/devices":
            return httpx.Response(200, json={"devices": [{"id": "p", "name": "Pixel"}]})
        if path == "/v1/me/player/volume":
            self.volume = int(request.url.params["volume_percent"])
        return httpx.Response(204)


def make_player(
    tmp_path: Path, receiver: FakeReceiver | None, web: FakeWebApi, clock: list[float]
) -> MusicPlayer:
    tokens = tmp_path / "spotify.json"
    tokens.write_text(
        json.dumps({"access_token": "at", "refresh_token": "rt", "expires_at": time.time() + 999})
    )
    spotify = SpotifyService(
        client_id="cid",
        redirect_uri="http://127.0.0.1:8000/api/spotify/callback",
        token_file=tokens,
        transport=httpx.MockTransport(web),
    )
    local = (
        LibrespotClient("http://127.0.0.1:3678", transport=httpx.MockTransport(receiver))
        if receiver is not None
        else None
    )

    async def no_sleep(_: float) -> None:
        return None

    return MusicPlayer(spotify, local, poll_s=5, clock=lambda: clock[0], sleep=no_sleep)


# --- state -----------------------------------------------------------------------------------


async def test_local_receiver_is_asked_first(tmp_path: Path) -> None:
    web = FakeWebApi()
    player = make_player(tmp_path, FakeReceiver(), web, [0.0])
    state = await player.state()
    assert state["status"] == "playing" and state["local"] is True
    assert state["item"]["name"] == "Baby" and state["item"]["image"].startswith("https://")
    assert state["device"]["isBmo"] is True and state["volume"] == 60
    assert web.calls == []  # no Web API call at all
    assert "token" not in json.dumps(state).lower()


async def test_web_api_is_cached_and_progress_estimated(tmp_path: Path) -> None:
    web = FakeWebApi()
    clock = [100.0]
    player = make_player(tmp_path, FakeReceiver(up=False), web, clock)
    first = await player.state()
    assert first["status"] == "playing" and first["device"] == {
        "name": "Pixel",
        "type": "Smartphone",
        "isBmo": False,  # never assumed to be BMO
    }
    assert first["item"]["image"] == "mid"  # sharp enough, not the biggest
    clock[0] += 3
    second = await player.state()
    assert web.calls.count("GET /v1/me/player") == 1
    assert second["item"]["progressMs"] == first["item"]["progressMs"] + 3000
    clock[0] += 3  # past poll_s
    await player.state()
    assert web.calls.count("GET /v1/me/player") == 2


async def test_rate_limit_and_errors_back_off(tmp_path: Path) -> None:
    web = FakeWebApi()
    clock = [0.0]
    player = make_player(tmp_path, None, web, clock)
    web.fail = httpx.Response(429, headers={"Retry-After": "20"})
    state = await player.state()
    assert state["status"] == "offline" and state["error"] == "rate_limited"
    clock[0] += 10
    await player.state()
    assert len(web.calls) == 1  # still waiting what Spotify asked
    web.fail = None
    clock[0] += 11
    assert (await player.state())["status"] == "playing"
    # A network failure keeps the last state visible, marked stale.
    web.fail = httpx.Response(503)
    clock[0] += 6
    stale = await player.state()
    assert stale["stale"] is True and stale["item"]["name"] == "Ando Meio Desligado"


async def test_not_connected(tmp_path: Path) -> None:
    player = make_player(tmp_path, None, FakeWebApi(), [0.0])
    player.spotify.disconnect()
    assert (await player.state())["status"] == "not_connected"


def test_status_without_a_session_is_none() -> None:
    assert parse_status({"username": "", "track": None}) is None


# --- buttons ---------------------------------------------------------------------------------


async def test_buttons_use_the_local_receiver(tmp_path: Path) -> None:
    receiver, web = FakeReceiver(), FakeWebApi()
    player = make_player(tmp_path, receiver, web, [0.0])
    state = await player.control("play_pause")
    assert receiver.paused and state["status"] == "paused"
    await player.control("volume_up")
    assert receiver.volume == 70
    await player.control("previous")
    assert ("/player/prev", None) in receiver.calls
    assert web.calls == []


async def test_buttons_on_another_device_use_the_web_api(tmp_path: Path) -> None:
    web = FakeWebApi()
    player = make_player(tmp_path, FakeReceiver(up=False), web, [0.0])
    await player.control("next")
    await player.control("volume_down")
    assert "POST /v1/me/player/next" in web.calls and web.volume == 40
    await player.control("play_pause")
    assert "PUT /v1/me/player/pause" in web.calls


async def test_no_device(tmp_path: Path) -> None:
    web = FakeWebApi()
    player = make_player(tmp_path, None, web, [0.0])
    web.fail = httpx.Response(404, json={"error": {"reason": "NO_ACTIVE_DEVICE"}})
    state = await player.control("play")
    assert state["status"] in ("no_device", "offline")


# --- audio focus -----------------------------------------------------------------------------


async def test_ducks_under_speech_and_restores(tmp_path: Path) -> None:
    receiver = FakeReceiver()
    player = make_player(tmp_path, receiver, FakeWebApi(), [0.0])
    await player.set_focus("ducked")
    assert receiver.volume == 18  # 30 % of 60
    await player.set_focus("active")
    assert receiver.volume == 60 and not receiver.paused


async def test_a_receiver_hiccup_never_leaves_the_music_quiet(tmp_path: Path) -> None:
    """go-librespot drops out just as BMO stops talking: the volume (and a pause BMO made)
    are still owed, and come back as soon as the receiver answers again."""
    receiver = FakeReceiver()
    player = make_player(tmp_path, receiver, FakeWebApi(), [0.0])
    await player.set_focus("suspended")
    assert receiver.paused and receiver.volume == 18
    receiver.up = False
    await player.set_focus("active")  # lost: nothing could be restored
    assert player.focus_view()["ducked"] and player.focus_view()["pausedByFocus"]
    receiver.up = True
    await player.state()  # the music mode's next poll (or the next focus change)
    assert receiver.volume == 60 and not receiver.paused
    assert not player.focus_view()["ducked"] and player.focus_view()["state"] == "active"


async def test_speech_then_rhythm_then_both_end(tmp_path: Path) -> None:
    receiver = FakeReceiver()
    player = make_player(tmp_path, receiver, FakeWebApi(), [0.0])
    await player.set_focus("ducked")  # BMO talks
    await player.set_focus("suspended")  # a rhythm song starts
    assert receiver.paused and receiver.volume == 18
    await player.set_focus("ducked")  # the song ends, BMO still talks
    assert not receiver.paused and receiver.volume == 18
    await player.set_focus("active")  # BMO is done
    assert receiver.volume == 60 and not receiver.paused


async def test_a_song_paused_by_the_person_stays_paused(tmp_path: Path) -> None:
    receiver = FakeReceiver()
    player = make_player(tmp_path, receiver, FakeWebApi(), [0.0])
    await player.set_focus("suspended")  # the rhythm minigame starts
    await player.control("play")  # the person presses play...
    await player.control("pause")  # ...and pauses again, on purpose
    await player.set_focus("active")
    assert receiver.paused  # not resumed behind their back


async def test_a_volume_the_person_chose_stays(tmp_path: Path) -> None:
    receiver = FakeReceiver()
    player = make_player(tmp_path, receiver, FakeWebApi(), [0.0])
    await player.set_focus("ducked")
    await player.control("volume_up")  # 18 -> 28
    await player.set_focus("active")
    assert receiver.volume == 28


async def test_a_track_change_during_an_interruption(tmp_path: Path) -> None:
    receiver = FakeReceiver()
    player = make_player(tmp_path, receiver, FakeWebApi(), [0.0])
    await player.set_focus("ducked")
    await player.control("next")  # the person skips while BMO talks
    await player.set_focus("active")
    assert receiver.volume == 60  # the volume comes back for the new song
    receiver.calls.clear()
    await player.set_focus("suspended")
    await player.control("next")  # skipping during a rhythm song is the person's choice
    await player.set_focus("active")
    assert "/player/resume" not in [c[0] for c in receiver.calls]  # not "resumed" twice


async def test_nothing_playing_before_suspension_is_not_resumed(tmp_path: Path) -> None:
    receiver = FakeReceiver()
    receiver.paused = True
    player = make_player(tmp_path, receiver, FakeWebApi(), [0.0])
    await player.set_focus("suspended")
    await player.set_focus("active")
    assert receiver.paused


async def test_another_device_is_never_touched(tmp_path: Path) -> None:
    web = FakeWebApi()
    player = make_player(tmp_path, FakeReceiver(up=False), web, [0.0])
    for state in ("ducked", "suspended", "active"):
        await player.set_focus(state)  # type: ignore[arg-type]
    assert web.calls == [] and web.volume == 50


# --- REST ------------------------------------------------------------------------------------


def test_music_endpoints_and_screen_only_actions() -> None:
    with make_client(librespot_url=None) as client:
        state = client.get("/api/music/state").json()
        assert state["status"] == "not_configured"
        # Focus and buttons need BMO's own screen: the header a cross-origin page can't add.
        assert client.post("/api/music/focus", json={"state": "ducked"}).status_code == 403
        headers = {"X-BMO-Local": "1"}
        ok = client.post("/api/music/focus", json={"state": "ducked"}, headers=headers)
        assert ok.status_code == 200 and ok.json()["state"] == "ducked"
        evil = {**headers, "Origin": "https://evil.example"}
        assert (
            client.post("/api/music/focus", json={"state": "active"}, headers=evil).status_code
            == 403
        )
        assert (
            client.post(
                "/api/music/control", json={"action": "explode"}, headers=headers
            ).status_code
            == 422
        )


# --- Opening the music mode ------------------------------------------------------------------


def test_modo_musica_is_a_local_command() -> None:
    from app.assistant.providers.commands import match_command

    for text in ("abre o modo música", "BMO, modo música", "mostra o modo musical"):
        call = match_command(text)
        assert call is not None and call.name == "open_music_mode", text
    assert match_command("toca a música Baby").name == "play_music"  # type: ignore[union-attr]


async def test_a_song_opens_the_music_mode_only_over_the_idle_face(tmp_path: Path) -> None:
    from app.assistant.tools import ToolContext, ToolRegistry, default_tools
    from tests.test_spotify import FakeSpotify, service

    opened: list[bool] = []
    face_idle = [True]

    async def show(auto: bool) -> bool:
        if auto and not face_idle[0]:
            return False
        opened.append(auto)
        return True

    async def noop(_: str) -> None:
        return None

    reg = ToolRegistry(default_tools())
    ctx = ToolContext(
        set_expression=noop,
        device_status=dict,
        timezone="America/Sao_Paulo",
        user_text="toca Os Mutantes",
        music=service(tmp_path, FakeSpotify()),
        show_music=show,
    )
    caps = {"music", "internet", "screen"}
    out = await reg.execute("play_music", {"query": "Os Mutantes"}, ctx, capabilities=caps)
    assert out.ok and opened == [True]
    face_idle[0] = False  # the gallery is open: a new song does not replace it
    out = await reg.execute("play_music", {"query": "Baby"}, ctx, capabilities=caps)
    assert out.ok and opened == [True]


def test_runtime_auto_open_respects_the_current_mode() -> None:
    import asyncio

    with make_client(librespot_url=None) as client:
        rt = client.app.state.runtime  # type: ignore[attr-defined]
        assert asyncio.run(rt.show_music(True)) is True
        assert rt.controller.mode == "music"
        asyncio.run(rt.controller.close_overlay())
        asyncio.run(rt.controller.open_photos())
        assert asyncio.run(rt.show_music(True)) is False and rt.controller.mode == "photos"
        assert asyncio.run(rt.show_music(False)) is True  # asked for: it replaces the gallery
