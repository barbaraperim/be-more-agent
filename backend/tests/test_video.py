"""The video mode (docs/video-mode.md): YouTube search, the list on the screen, voice
commands, and how it lives with resting, reconnecting screens and the diagnostics."""

from __future__ import annotations

import json
import logging
from pathlib import Path
from typing import Any

import httpx
import pytest

from app.assistant.providers.commands import match_command
from app.assistant.tools import ToolContext, ToolRegistry, video_tools
from app.device.controller import DeviceController
from app.protocol import (
    GameEndedEvent,
    OverlayClosedEvent,
    VideoControlEvent,
    VideoQueueEvent,
    VideoStateEvent,
)
from app.video.session import VideoSession
from app.video.youtube import SEARCH_URL, Video, VideoError, YouTubeSearch, short_title
from tests.test_api import make_client
from tests.test_pi_device import diag

pytestmark = pytest.mark.anyio

KEY = "test-key-123"


def item(vid: str, title: str = "Título", channel: str = "Canal", **snippet: Any) -> dict:
    return {
        "id": {"kind": "youtube#video", "videoId": vid},
        "snippet": {"title": title, "channelTitle": channel, **snippet},
    }


class FakeYouTube:
    """The Data API's search endpoint: records each request, answers what it is told."""

    def __init__(self, status: int = 200, body: Any = None) -> None:
        self.status = status
        self.body = body if body is not None else {"items": [item("aaaaaaaaaaa")]}
        self.requests: list[httpx.Request] = []
        self.error: Exception | None = None

    def transport(self) -> httpx.MockTransport:
        def handle(request: httpx.Request) -> httpx.Response:
            self.requests.append(request)
            if self.error is not None:
                raise self.error
            return httpx.Response(self.status, json=self.body)

        return httpx.MockTransport(handle)


class Clock:
    def __init__(self) -> None:
        self.t = 1000.0

    def __call__(self) -> float:
        return self.t


def search(api: FakeYouTube, clock: Clock | None = None, key: str | None = KEY) -> YouTubeSearch:
    return YouTubeSearch(key, transport=api.transport(), clock=clock or Clock())


# --- the search -----------------------------------------------------------------------------


async def test_searches_only_embeddable_videos_with_the_key_in_a_header() -> None:
    api = FakeYouTube()
    videos = await search(api).search("Os Mutantes")
    assert videos == (Video("aaaaaaaaaaa", "Título", "Canal"),)
    (req,) = api.requests
    assert str(req.url).startswith(SEARCH_URL)
    params = dict(req.url.params)
    assert params == {
        "part": "snippet",
        "type": "video",
        "q": "Os Mutantes",
        "maxResults": "5",
        "videoEmbeddable": "true",
        "videoSyndicated": "true",
        "regionCode": "BR",
        "relevanceLanguage": "pt",
        "safeSearch": "none",  # her choice: no SafeSearch filtering
    }
    assert req.headers["X-Goog-Api-Key"] == KEY
    assert KEY not in str(req.url)  # URLs end up in logs; the key never does


async def test_titles_are_unescaped_and_unplayable_results_dropped() -> None:
    api = FakeYouTube(
        body={
            "items": [
                item("aaaaaaaaaaa", "Rock &amp; Roll &#39;69&quot;", "Banda &amp; Cia"),
                item("bbbbbbbbbbb", "Estreia", liveBroadcastContent="upcoming"),
                item("not-an-id"),
                {"id": {"kind": "youtube#channel", "channelId": "UCxxxx"}, "snippet": {}},
                item("aaaaaaaaaaa", "repetido"),
                item("ccccccccccc", "", ""),
                "junk",
            ]
        }
    )
    videos = await search(api).search("rock")
    assert [v.view() for v in videos] == [
        {"id": "aaaaaaaaaaa", "title": "Rock & Roll '69\"", "channel": "Banda & Cia"},
        {"id": "ccccccccccc", "title": "Vídeo", "channel": ""},
    ]


async def test_repeated_searches_come_from_a_day_long_cache() -> None:
    api, clock = FakeYouTube(), Clock()
    yt = search(api, clock)
    await yt.search("Anitta Envolver")
    await yt.search("  anitta   ENVOLVER ")  # same words, other spacing and case
    assert len(api.requests) == 1 and yt.searches == 1
    clock.t += 24 * 3600 + 1
    await yt.search("Anitta Envolver")
    assert len(api.requests) == 2


async def test_no_results_is_not_found_and_no_key_never_calls_youtube() -> None:
    api = FakeYouTube(body={"items": []})
    with pytest.raises(VideoError) as exc:
        await search(api).search("xyzzy")
    assert exc.value.code == "not_found"
    unset = FakeYouTube()
    yt = search(unset, key="  ")
    assert not yt.configured
    with pytest.raises(VideoError) as exc:
        await yt.search("qualquer")
    assert exc.value.code == "not_configured" and unset.requests == []


@pytest.mark.parametrize(
    ("status", "body", "code"),
    [
        (403, {"error": {"code": 403, "errors": [{"reason": "quotaExceeded"}]}}, "quota_exceeded"),
        (429, {}, "quota_exceeded"),
        (
            400,
            {
                "error": {
                    "code": 400,
                    "message": "API key not valid. Please pass a valid API key.",
                    "errors": [{"reason": "badRequest"}],
                    "details": [{"reason": "API_KEY_INVALID"}],
                }
            },
            "key_rejected",
        ),
        (403, {"error": {"errors": [{"reason": "accessNotConfigured"}]}}, "key_rejected"),
        (500, {"error": {"code": 500}}, "unavailable"),
        (200, ["not", "an", "object"], "unavailable"),
    ],
)
async def test_youtube_errors_become_honest_codes(status: int, body: Any, code: str) -> None:
    yt = search(FakeYouTube(status, body))
    with pytest.raises(VideoError) as exc:
        await yt.search("algo")
    assert exc.value.code == code and yt.last_result == code


async def test_no_network_and_timeouts() -> None:
    api = FakeYouTube()
    api.error = httpx.ConnectError("no route")
    with pytest.raises(VideoError) as exc:
        await search(api).search("algo")
    assert exc.value.code == "no_network"
    api.error = httpx.ReadTimeout("slow")
    with pytest.raises(VideoError) as exc:
        await search(api).search("algo")
    assert exc.value.code == "unavailable"


async def test_after_the_quota_runs_out_it_waits_an_hour_before_asking_again() -> None:
    api, clock = FakeYouTube(403, {"error": {"errors": [{"reason": "quotaExceeded"}]}}), Clock()
    yt = search(api, clock)
    for _ in range(3):
        with pytest.raises(VideoError) as exc:
            await yt.search("algo")
        assert exc.value.code == "quota_exceeded"
    assert len(api.requests) == 1  # the other two never reached YouTube
    clock.t += 3601
    api.status, api.body = 200, {"items": [item("aaaaaaaaaaa")]}
    assert await yt.search("algo")
    assert len(api.requests) == 2 and yt.last_result == "ok"


async def test_what_was_searched_never_reaches_the_logs(caplog: pytest.LogCaptureFixture) -> None:
    caplog.set_level(logging.DEBUG)
    api = FakeYouTube(500, {})
    yt = search(api)
    with pytest.raises(VideoError):
        await yt.search("segredo da festa surpresa")
    api.status, api.body = 200, {"items": [item("aaaaaaaaaaa")]}
    await yt.search("outro segredo")
    text = caplog.text
    assert "segredo" not in text and KEY not in text
    assert "youtube search failed: unavailable" in text


def test_short_titles_drop_the_bracketed_tails() -> None:
    assert short_title("Queen – Bohemian Rhapsody (Official Video Remastered)") == (
        "Queen – Bohemian Rhapsody"
    )
    assert short_title("Anitta - Meiga e Abusada [Official Music Video] | Vevo") == (
        "Anitta - Meiga e Abusada"
    )
    assert short_title("(Ao Vivo)") == "(Ao Vivo)"  # nothing left: keep it whole
    assert short_title("Garota (de Ipanema) ao vivo") == "Garota (de Ipanema) ao vivo"


# --- the session ----------------------------------------------------------------------------

V1, V2 = Video("aaaaaaaaaaa", "Um", "C1"), Video("bbbbbbbbbbb", "Dois", "C2")


def session(api: FakeYouTube | None = None) -> tuple[VideoSession, DeviceController, list[Any]]:
    sent: list[Any] = []

    async def emit(event: Any) -> None:
        sent.append(event)

    controller = DeviceController(emit=emit)
    video = VideoSession(search(api or FakeYouTube()), controller, emit)
    controller.on_video_state = video.report  # as the runtime wires it
    return video, controller, sent


async def test_showing_sends_the_list_then_opens_the_mode() -> None:
    video, controller, sent = session()
    assert await video.show((V1, V2))
    queue, mode = sent[-2], sent[-1]
    assert isinstance(queue, VideoQueueEvent) and queue.seq == 1 and queue.index == 0
    assert [i.id for i in queue.items] == [V1.id, V2.id]
    assert mode.type == "app_mode" and mode.mode == "video"
    assert video.open and controller.mode == "video" and video.status == "loading"
    assert await video.show((V2,))  # a new list while open: no new mode, a new seq
    assert sent[-1] == video.queue_event() and sent[-1].seq == 2
    assert [i.id for i in sent[-1].items] == [V2.id]


async def test_never_over_the_game_nor_while_shutting_down() -> None:
    video, controller, sent = session()
    await controller.open_game()
    assert not video.can_show() and not await video.show((V1,))
    assert not any(isinstance(e, VideoQueueEvent) for e in sent)
    await controller.handle_client_event(GameEndedEvent(game_id="overworld", reason="exited"))
    await controller.set_shutting_down(True)
    assert not await video.show((V1,))


async def test_player_reports_set_the_status_and_old_lists_are_ignored() -> None:
    video, controller, _ = session()
    await video.show((V1, V2))
    await controller.handle_client_event(VideoStateEvent(seq=1, index=1, status="playing"))
    assert video.playing and video.index == 1
    await controller.handle_client_event(VideoStateEvent(seq=1, index=1, status="paused"))
    assert not video.playing
    await video.show((V1,))  # a new list: seq 2
    await controller.handle_client_event(VideoStateEvent(seq=1, index=0, status="playing"))
    assert video.status == "loading"  # news about the old list
    await controller.handle_client_event(VideoStateEvent(seq=2, index=5, status="playing"))
    assert video.status == "loading"  # no such video in this list
    await controller.handle_client_event(VideoStateEvent(seq=2, index=0, status="playing"))
    assert video.playing
    await controller.handle_client_event(OverlayClosedEvent(overlay="video"))
    assert not video.open and not video.playing  # B: the face is back, the video stopped


async def test_reports_are_not_someone_doing_something() -> None:
    video, controller, _ = session()
    seen: list[bool] = []
    controller.on_activity = lambda: seen.append(True)
    await video.show((V1,))
    await controller.handle_client_event(VideoStateEvent(seq=1, index=0, status="playing"))
    assert seen == []


async def test_voice_controls_need_the_mode_open() -> None:
    video, _, sent = session()
    with pytest.raises(VideoError) as exc:
        await video.control("pause")
    assert exc.value.code == "not_open"
    await video.show((V1,))
    await video.control("next")
    assert sent[-1] == VideoControlEvent(action="next")


async def test_the_menu_opens_without_a_list_and_old_reports_are_ignored() -> None:
    video, controller, sent = session()
    await video.show((V1, V2))
    await controller.handle_client_event(VideoStateEvent(seq=1, index=0, status="playing"))
    video.back_to_menu()  # B on the player
    assert video.open and video.items == () and video.status == "idle" and not video.playing
    assert video.queue_event() is None  # a screen that reconnects gets the menu
    await controller.handle_client_event(VideoStateEvent(seq=1, index=0, status="playing"))
    assert not video.playing  # the destroyed player's last news
    await controller.close_overlay("video")
    assert await video.menu() and controller.mode == "video"
    assert not any(isinstance(e, VideoQueueEvent) for e in sent[-1:])
    await controller.open_game()
    await controller.close_overlay()
    assert not await video.menu()  # never over the game


async def test_a_typed_search_plays_from_the_video_picked() -> None:
    api = FakeYouTube(body={"items": [item(V1.id, "Um"), item(V2.id, "Dois")]})
    video, controller, sent = session(api)
    assert not await video.play_found(1, 0)  # nothing searched yet
    found = await video.search_typed("queen")
    assert [v.id for v in found] == [V1.id, V2.id]
    n = video.found_id
    assert not await video.play_found(n, 2)
    assert not await video.play_found(n + 1, 0)  # not the list on the screen
    assert await video.play_found(n, 1)
    queue = sent[-2]
    assert isinstance(queue, VideoQueueEvent) and queue.index == 1
    assert [i.id for i in queue.items] == [V1.id, V2.id]
    assert controller.mode == "video" and video.index == 1


async def test_left_on_the_face_opens_the_video_menu(tmp_path: Path) -> None:
    with client(tmp_path) as c:
        rt = c.app.state.runtime  # type: ignore[attr-defined]
        await rt.controller.handle_button("left", "press")
        assert rt.controller.mode == "video" and rt.video.items == ()
        await rt.controller.handle_button("left", "press")  # the menu owns the buttons now
        assert rt.controller.mode == "video"


async def test_the_diagnostics_view_has_no_titles_nor_searches() -> None:
    video, _, _ = session()
    await video.find("Os Mutantes")
    await video.show((V1,))
    view = video.view()
    assert view == {
        "configured": True,
        "open": True,
        "status": "loading",
        "searches": 1,
        "lastSearch": "ok",
    }
    assert "Mutantes" not in json.dumps(view) and V1.title not in json.dumps(view)


# --- the tools ------------------------------------------------------------------------------


def ctx(text: str, video: VideoSession | None, after: list[Any] | None = None) -> ToolContext:
    async def noop(_: str) -> None:
        return None

    return ToolContext(
        set_expression=noop,
        device_status=dict,
        timezone="America/Sao_Paulo",
        user_text=text,
        video=video,
        after_speech=after.append if after is not None else None,
    )


CAPS = {"video", "screen", "internet"}


async def run(name: str, args: dict, c: ToolContext, caps: set[str] = CAPS) -> Any:
    return await ToolRegistry(video_tools()).execute(name, args, c, capabilities=caps)


async def test_play_video_finds_now_and_opens_after_bmo_speaks() -> None:
    api = FakeYouTube(body={"items": [item("aaaaaaaaaaa", "Queen – Bohemian Rhapsody (Official)")]})
    video, controller, sent = session(api)
    after: list[Any] = []
    out = await run(
        "play_video", {"query": "Bohemian Rhapsody"}, ctx("mostra o clipe", video, after)
    )
    assert out.ok and out.data == {
        "showing": True,
        "when": "after_this_answer",
        "title": "Queen – Bohemian Rhapsody",
        "channel": "Canal",
        "count": 1,
    }
    assert controller.mode == "companion" and sent == []  # nothing over BMO's voice
    (action,) = after
    await action()
    assert controller.mode == "video" and isinstance(sent[0], VideoQueueEvent)


async def test_play_video_only_when_a_video_was_asked_for() -> None:
    api = FakeYouTube()
    video, _, _ = session(api)
    out = await run("play_video", {"query": "x"}, ctx("me conta uma piada", video))
    assert not out.ok and out.data["error"] == "not_requested" and api.requests == []
    for text in ("põe um vídeo", "mostra o clipe", "toca no YouTube", "quero assistir"):
        assert (await run("play_video", {"query": "x"}, ctx(text, video))).ok, text


async def test_play_video_says_why_it_could_not() -> None:
    video, controller, _ = session(FakeYouTube(403, {"error": {"errors": [{"reason": "x"}]}}))
    out = await run("play_video", {"query": "x"}, ctx("vídeo", video))
    assert out.data["error"] == "video_unavailable" and "YouTube" in out.data["detail"]
    video, _, _ = session(FakeYouTube(body={"items": []}))
    out = await run("play_video", {"query": "x"}, ctx("vídeo", video))
    assert out.data["error"] == "not_found"
    video, controller, _ = session()
    await controller.open_game()
    out = await run("play_video", {"query": "x"}, ctx("vídeo", video))
    assert out.data == {"error": "video_busy", "say": "Dá para ver vídeos depois do jogo!"}
    # Without a key, or the internet, the tool is not offered at all.
    out = await run("play_video", {"query": "x"}, ctx("vídeo", video), {"video", "screen"})
    assert out.status == "unavailable"


async def test_voice_controls_and_closing() -> None:
    video, controller, sent = session()
    out = await run("pause_video", {}, ctx("pausa o vídeo", video), {"video", "screen"})
    assert out.data["error"] == "video_not_open"
    await video.show((V1, V2))
    for name, action in (
        ("pause_video", "pause"),
        ("resume_video", "resume"),
        ("next_video", "next"),
    ):
        out = await run(name, {}, ctx("", video), {"video", "screen"})  # offline is fine
        assert out.ok and sent[-1] == VideoControlEvent(action=action)
    after: list[Any] = []
    out = await run("close_video", {}, ctx("fecha o vídeo", video, after))
    assert out.data == {"closing": True, "when": "after_this_answer"} and video.open
    await after[0]()
    assert not video.open and controller.mode == "companion"


async def test_voice_controls_need_a_video_not_just_the_menu() -> None:
    """Only the menu on screen (◀ on the face, or B on the player): nothing to pause, so BMO
    must not say it paused. Same answer as with the mode closed."""
    video, controller, sent = session()
    assert await video.menu() and controller.mode == "video"
    for name in ("pause_video", "resume_video", "next_video"):
        out = await run(name, {}, ctx("pausa o vídeo", video), {"video", "screen"})
        assert out.data["error"] == "video_not_open"
        assert out.data["detail"] == "não tem nenhum vídeo aberto na tela"
    assert not [e for e in sent if isinstance(e, VideoControlEvent)]


# --- the local commands (no model) ----------------------------------------------------------


@pytest.mark.parametrize(
    ("text", "name", "args"),
    [
        ("BMO, mostra o clipe de Anitta", "play_video", {"query": "anitta"}),
        ("põe um vídeo de gatinhos", "play_video", {"query": "gatinhos"}),
        ("toca Bohemian Rhapsody no YouTube", "play_video", {"query": "bohemian rhapsody"}),
        ("quero ver o clipe de Velha Infância", "play_video", {"query": "velha infancia"}),
        ("mostra vídeos do Os Mutantes por favor", "play_video", {"query": "os mutantes"}),
        ("pausa o vídeo", "pause_video", {}),
        ("continua o vídeo", "resume_video", {}),
        ("próximo vídeo", "next_video", {}),
        ("pula esse vídeo", "next_video", {}),
        ("fecha o vídeo", "close_video", {}),
        ("sai do YouTube", "close_video", {}),
        # Music stays music.
        ("toca Os Mutantes", "play_music", {"query": "os mutantes", "kind": "track"}),
        ("pausa a música", "pause_music", {}),
    ],
)
def test_simple_video_commands_need_no_model(text: str, name: str, args: dict) -> None:
    call = match_command(text)
    assert call is not None and (call.name, call.arguments) == (name, args)


@pytest.mark.parametrize(
    "text",
    ["mostra um vídeo qualquer", "põe aquele clipe", "mostra o vídeo", "mostra um vídeo"],
)
def test_vague_video_requests_go_to_a_model(text: str) -> None:
    assert match_command(text) is None


def test_without_the_video_tools_a_video_is_never_searched_on_spotify() -> None:
    music_only = {"play_music", "pause_music"}
    assert match_command("toca o clipe de Anitta", music_only) is None
    assert match_command("toca Anitta no YouTube", music_only) is None
    assert match_command("toca Anitta", music_only) is not None


# --- the device -------------------------------------------------------------------------------


def client(tmp_path: Path, **kw: Any) -> Any:
    return make_client(
        save_dir=tmp_path / "game",
        assistant_data_dir=tmp_path / "assistant",
        backlight_dir=tmp_path / "backlight",
        **kw,
    )


async def test_bmo_does_not_rest_by_himself_while_a_video_plays(tmp_path: Path) -> None:
    with client(tmp_path) as c:
        rt = c.app.state.runtime  # type: ignore[attr-defined]
        await rt.video.show((V1,))
        assert rt.rest_blocked() is None  # still loading: nothing playing yet
        await rt.controller.handle_client_event(VideoStateEvent(seq=1, index=0, status="playing"))
        assert rt.rest_blocked() == "video"
        assert not await rt.start_rest(auto=True)
        await rt.controller.handle_client_event(VideoStateEvent(seq=1, index=0, status="paused"))
        assert rt.rest_blocked() is None  # a paused video does not hold him awake
        assert await rt.start_rest(auto=True)
        assert rt.controller.state.overlay is None  # and the video closed
        await rt.controller.handle_button("b", "press")  # wakes him up ...
        assert rt.controller.mode == "companion"  # ... on his face, not on the video


async def test_resting_however_it_starts_closes_the_video(tmp_path: Path) -> None:
    with client(tmp_path) as c:
        rt = c.app.state.runtime  # type: ignore[attr-defined]
        await rt.video.show((V1,))
        await rt.controller.handle_client_event(VideoStateEvent(seq=1, index=0, status="playing"))
        await rt.assistant.sleep()  # e.g. the triangle held: not through start_rest
        assert rt.controller.mode == "sleep" and rt.controller.state.overlay is None
        await rt.assistant.wake()
        assert rt.controller.mode == "companion"


def test_a_screen_that_reconnects_gets_the_list_before_the_mode(tmp_path: Path) -> None:
    with client(tmp_path) as c:
        rt = c.app.state.runtime  # type: ignore[attr-defined]
        c.portal.call(rt.video.show, (V1, V2))  # type: ignore[attr-defined]
        with c.websocket_connect("/ws") as ws:
            ws.receive_json()  # device snapshot
            ws.receive_json()  # assistant state
            queue = ws.receive_json()
            assert queue["type"] == "video_queue" and queue["seq"] == 1
            assert [i["id"] for i in queue["items"]] == [V1.id, V2.id]
            assert ws.receive_json() == {"type": "app_mode", "mode": "video"}
            ws.send_json({"type": "video_state", "seq": 1, "index": 1, "status": "playing"})
            ws.send_json({"type": "overlay_closed", "overlay": "video"})
            assert ws.receive_json() == {"type": "app_mode", "mode": "companion"}
        assert rt.video.index == 1 and not rt.video.open


LOCAL = {"X-BMO-Local": "1"}


def test_the_menu_routes_search_and_play_for_the_screen_only(tmp_path: Path) -> None:
    api = FakeYouTube(body={"items": [item(V1.id, "Um &amp; dois"), item(V2.id, "Três")]})
    with client(tmp_path, youtube_api_key=KEY) as c:
        rt = c.app.state.runtime  # type: ignore[attr-defined]
        rt.video.search = search(api)
        assert c.post("/api/video/search", json={"query": "queen"}).status_code == 403
        status = c.get("/api/video/status", headers=LOCAL).json()
        assert status["configured"] is True
        assert status["account"] == {
            "configured": False,
            "connected": False,
            "status": "idle",
            "lost": False,
            "login": None,
        }
        r = c.post("/api/video/search", json={"query": "  queen   live "}, headers=LOCAL)
        assert r.status_code == 200
        assert r.json()["items"][0] == {"id": V1.id, "title": "Um & dois", "channel": "Canal"}
        n = r.json()["list"]
        assert api.requests[-1].url.params["q"] == "queen live"
        assert c.post("/api/video/search", json={"query": "   "}, headers=LOCAL).status_code == 422
        play = {"list": n, "index": 5}
        assert c.post("/api/video/play", json=play, headers=LOCAL).status_code == 409
        play = {"list": n + 1, "index": 1}
        assert c.post("/api/video/play", json=play, headers=LOCAL).status_code == 409
        play = {"list": n, "index": 1}
        assert c.post("/api/video/play", json=play, headers=LOCAL).status_code == 204
        assert rt.controller.mode == "video" and rt.video.index == 1
        assert c.post("/api/video/menu", headers=LOCAL).status_code == 204
        assert rt.controller.mode == "video" and rt.video.items == ()


@pytest.mark.parametrize(
    ("status", "body", "code", "http"),
    [
        (200, {"items": []}, "not_found", 404),
        (403, {"error": {"errors": [{"reason": "quotaExceeded"}]}}, "quota_exceeded", 429),
        (500, {}, "unavailable", 503),
    ],
)
def test_a_typed_search_that_fails_says_why(
    tmp_path: Path, status: int, body: Any, code: str, http: int
) -> None:
    with client(tmp_path, youtube_api_key=KEY) as c:
        c.app.state.runtime.video.search = search(FakeYouTube(status, body))  # type: ignore[attr-defined]
        r = c.post("/api/video/search", json={"query": "queen"}, headers=LOCAL)
        assert (r.status_code, r.json()["detail"]) == (http, code)


def test_the_video_capability_needs_a_key(tmp_path: Path) -> None:
    with client(tmp_path) as c:
        assert "video" not in c.app.state.runtime.device.capabilities()  # type: ignore[attr-defined]
    with client(tmp_path, youtube_api_key=KEY) as c:
        assert "video" in c.app.state.runtime.device.capabilities()  # type: ignore[attr-defined]


# --- the diagnostics ------------------------------------------------------------------------


def test_diagnostics_say_whether_the_key_works_never_the_key() -> None:
    check = diag()["youtube"]
    assert check["status"] == "info" and "YOUTUBE_API_KEY" in check["detail"]

    class Video_:
        def __init__(self, last: str | None) -> None:
            self.last = last

        def view(self) -> dict[str, Any]:
            return {"lastSearch": self.last}

    class Rt:
        video: Any = None

    rt = Rt()
    for last, status, words in (
        (None, "ok", "nenhuma busca"),
        ("ok", "ok", "última busca ok"),
        ("key_rejected", "warn", "recusou"),
        ("quota_exceeded", "warn", "cota"),
        ("no_network", "info", "não chegou"),
    ):
        rt.video = Video_(last)
        check = diag(runtime=rt, youtube_api_key=KEY)["youtube"]
        assert check["status"] == status and words in check["detail"], last
        assert KEY not in json.dumps(check)
