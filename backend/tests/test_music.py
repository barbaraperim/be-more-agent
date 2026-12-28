"""Music mode: playback state (the screen's own player first, the Web API cached with
backoff), the buttons, and the screen's reports (its player, its audio focus, and what the
person asked for, so focus never undoes it). No network: fakes answer through
httpx.MockTransport."""

from __future__ import annotations

import json
import time
from pathlib import Path
from typing import Any

import httpx
import pytest

from app.assistant.spotify import SpotifyService
from app.music.player import REPORT_TTL_S, MusicPlayer
from tests.test_api import make_client

pytestmark = pytest.mark.anyio

# What the screen's web player reports while it plays (features/music/webPlayer.ts).
PLAYING: dict[str, Any] = {
    "playing": True,
    "loading": False,
    "volume": 60,
    "item": {
        "name": "Baby",
        "by": "Os Mutantes",
        "album": "Os Mutantes",
        "image": "https://i.scdn.co/image/x",
        "durationMs": 180_000,
        "progressMs": 30_000,
        "uri": "spotify:track:1",
    },
}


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
                        "id": "p",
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


def make_player(tmp_path: Path, web: FakeWebApi, clock: list[float]) -> MusicPlayer:
    tokens = tmp_path / "spotify.json"
    tokens.write_text(
        json.dumps(
            {
                "access_token": "at",
                "refresh_token": "rt",
                "expires_at": time.time() + 999,
                "scope": "streaming user-read-email user-read-private",
            }
        )
    )
    spotify = SpotifyService(
        client_id="cid",
        redirect_uri="http://127.0.0.1:8000/api/spotify/callback",
        token_file=tokens,
        transport=httpx.MockTransport(web),
    )

    async def no_sleep(_: float) -> None:
        return None

    return MusicPlayer(spotify, poll_s=5, clock=lambda: clock[0], sleep=no_sleep)


# --- state -----------------------------------------------------------------------------------


async def test_the_screens_player_is_used_first(tmp_path: Path) -> None:
    web = FakeWebApi()
    clock = [0.0]
    player = make_player(tmp_path, web, clock)
    player.report("web-1", PLAYING)
    state = await player.state()
    assert state["status"] == "playing" and state["local"] is True
    assert state["item"]["name"] == "Baby" and state["item"]["image"].startswith("https://")
    assert state["device"] == {"name": "BMO", "isBmo": True} and state["volume"] == 60
    clock[0] += 4
    assert (await player.state())["item"]["progressMs"] == 34_000  # estimated between reports
    assert web.calls == []  # no Web API call at all
    assert "token" not in json.dumps(state).lower()


async def test_a_screen_that_went_quiet_is_forgotten(tmp_path: Path) -> None:
    """The page reloaded without saying goodbye: past the TTL, the Web API is asked."""
    web = FakeWebApi()
    clock = [0.0]
    player = make_player(tmp_path, web, clock)
    player.report("web-1", PLAYING)
    assert player.spotify.web_device_id == "web-1"
    assert player.receiver_view()["player"] == "online"
    clock[0] += REPORT_TTL_S + 1
    state = await player.state()
    assert state["local"] is False and state["item"]["name"] == "Ando Meio Desligado"
    assert player.receiver_view() == {"player": "offline", "focus": None}


async def test_a_player_that_is_gone_or_idle_says_so(tmp_path: Path) -> None:
    web = FakeWebApi()
    player = make_player(tmp_path, web, [0.0])
    assert player.receiver_view()["player"] == "unknown"
    player.report("web-1", None)  # ready, nothing loaded: the Web API tells what plays
    assert (await player.state())["local"] is False
    player.report(None, PLAYING)  # gone (the SDK said not_ready)
    assert player.spotify.web_device_id is None
    assert player.receiver_view()["player"] == "offline"


async def test_web_api_is_cached_and_progress_estimated(tmp_path: Path) -> None:
    web = FakeWebApi()
    clock = [100.0]
    player = make_player(tmp_path, web, clock)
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
    player = make_player(tmp_path, web, clock)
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
    player = make_player(tmp_path, FakeWebApi(), [0.0])
    player.spotify.disconnect()
    assert (await player.state())["status"] == "not_connected"


# --- buttons ---------------------------------------------------------------------------------


async def test_buttons_use_the_web_api_and_count_as_the_persons(tmp_path: Path) -> None:
    web = FakeWebApi()
    player = make_player(tmp_path, web, [0.0])
    await player.control("next")
    await player.control("volume_down")
    assert "POST /v1/me/player/next" in web.calls and web.volume == 40
    await player.control("play_pause")
    assert "PUT /v1/me/player/pause" in web.calls
    # The screen learns it with its next report, so focus does not undo it.
    assert player.report("web-1", None) == {"userActions": {"playback": 2, "volume": 1}}


async def test_buttons_while_the_screen_plays(tmp_path: Path) -> None:
    web = FakeWebApi()
    player = make_player(tmp_path, web, [0.0])
    player.report("web-1", PLAYING)
    await player.control("volume_up")  # from the reported 60, not another device's 50
    assert web.volume == 70
    await player.control("play_pause")  # playing (reported): pause
    assert "PUT /v1/me/player/pause" in web.calls


async def test_no_device(tmp_path: Path) -> None:
    web = FakeWebApi()
    player = make_player(tmp_path, web, [0.0])
    web.fail = httpx.Response(404, json={"error": {"reason": "NO_ACTIVE_DEVICE"}})
    state = await player.control("play")
    assert state["status"] in ("no_device", "offline")


# --- the screen's reports ---------------------------------------------------------------------


async def test_voice_actions_are_counted_too(tmp_path: Path) -> None:
    """ "pausa a música" goes through the Spotify service: counted like a button."""
    web = FakeWebApi()
    player = make_player(tmp_path, web, [0.0])
    await player.spotify.pause()
    await player.spotify.resume()
    await player.spotify.set_volume(30)
    assert player.report("web-1", PLAYING)["userActions"] == {"playback": 2, "volume": 1}


async def test_the_screens_focus_shows_in_the_diagnostics_while_fresh(tmp_path: Path) -> None:
    clock = [0.0]
    player = make_player(tmp_path, FakeWebApi(), clock)
    focus = {"state": "ducked", "pausedByFocus": False, "ducked": True}
    player.report("web-1", PLAYING, focus)
    assert player.receiver_view() == {"player": "online", "focus": focus}
    clock[0] += REPORT_TTL_S + 1
    assert player.receiver_view()["focus"] is None


async def test_shutting_down_pauses_only_the_screens_player(tmp_path: Path) -> None:
    web = FakeWebApi()
    player = make_player(tmp_path, web, [0.0])
    await player.pause_local()  # nothing reported: another device's music is not touched
    assert web.calls == []
    player.report("web-1", PLAYING)
    await player.pause_local()
    assert web.calls == ["PUT /v1/me/player/pause"]


async def test_the_screens_player_is_bmos_device(tmp_path: Path) -> None:
    web = FakeWebApi()
    player = make_player(tmp_path, web, [0.0])
    assert (await player.state())["device"]["isBmo"] is False  # "Pixel" is not BMO...
    player.report("p", None)  # ...unless it is the screen's player, whatever its name
    assert (await player.state(fresh=True))["device"]["isBmo"] is True


# --- REST ------------------------------------------------------------------------------------


def test_music_endpoints_and_screen_only_actions() -> None:
    with make_client() as client:
        state = client.get("/api/music/state").json()
        assert state["status"] == "not_configured"
        body = {
            "deviceId": "web-1",
            "playback": PLAYING,
            "focus": {"state": "ducked", "pausedByFocus": False, "ducked": True},
        }
        # Reports and buttons need BMO's own screen: the header a cross-origin page can't add.
        assert client.post("/api/music/receiver", json=body).status_code == 403
        headers = {"X-BMO-Local": "1"}
        ok = client.post("/api/music/receiver", json=body, headers=headers)
        assert ok.status_code == 200 and ok.json() == {"userActions": {"playback": 0, "volume": 0}}
        rt = client.app.state.runtime  # type: ignore[attr-defined]
        assert rt.music.receiver_view()["focus"]["ducked"] is True
        evil = {**headers, "Origin": "https://evil.example"}
        assert client.post("/api/music/receiver", json=body, headers=evil).status_code == 403
        bad = {**body, "playback": {**PLAYING, "volume": 900}}
        assert client.post("/api/music/receiver", json=bad, headers=headers).status_code == 422
        assert (
            client.post(
                "/api/music/control", json={"action": "explode"}, headers=headers
            ).status_code
            == 422
        )
        assert client.post("/api/music/focus", json={"state": "ducked"}).status_code in (
            404,
            405,
        )  # focus is applied on the screen now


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

    with make_client() as client:
        rt = client.app.state.runtime  # type: ignore[attr-defined]
        assert asyncio.run(rt.show_music(True)) is True
        assert rt.controller.mode == "music"
        asyncio.run(rt.controller.close_overlay())
        asyncio.run(rt.controller.open_photos())
        assert asyncio.run(rt.show_music(True)) is False and rt.controller.mode == "photos"
        assert asyncio.run(rt.show_music(False)) is True  # asked for: it replaces the gallery
