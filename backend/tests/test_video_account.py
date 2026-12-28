"""Her YouTube account in the video mode (docs/video-mode.md "Her account"): Google's login for
TVs, the saved login, her lists, and what never leaves the backend."""

from __future__ import annotations

import asyncio
import json
import logging
import stat
from pathlib import Path
from types import SimpleNamespace
from typing import Any
from urllib.parse import parse_qs

import httpx
import pytest

from app.video.account import DEVICE_GRANT, SCOPE, YouTubeAccount
from app.video.youtube import VideoError
from tests.test_api import make_client
from tests.test_pi_device import diag

pytestmark = pytest.mark.anyio

CID, SECRET = "client-123.apps.googleusercontent.com", "fake-secret"
CHANNEL = "UC" + "a" * 22


class Clock:
    def __init__(self) -> None:
        self.t = 1000.0

    def __call__(self) -> float:
        return self.t


class FakeGoogle:
    """Google's OAuth endpoints and the Data API, as far as BMO uses them."""

    def __init__(self) -> None:
        self.requests: list[httpx.Request] = []
        self.device: tuple[int, Any] = (
            200,
            {
                "device_code": "dev-1",
                "user_code": "ABCD-EFGH",
                "verification_url": "https://www.google.com/device",
                "expires_in": 1800,
                "interval": 5,
            },
        )
        # Answers to the device-code polls, in order (the last one repeats).
        self.polls: list[tuple[int, Any]] = [
            (428, {"error": "authorization_pending"}),
            (200, {"access_token": "at-1", "expires_in": 3600, "refresh_token": "rt-1"}),
        ]
        self.refresh: tuple[int, Any] = (200, {"access_token": "at-2", "expires_in": 3600})
        self.api: dict[str, tuple[int, Any]] = {}

    def forms(self, path: str) -> list[dict[str, str]]:
        return [
            {k: v[0] for k, v in parse_qs(r.content.decode()).items()}
            for r in self.requests
            if r.url.path == path and r.method == "POST"
        ]

    def gets(self, path: str) -> list[httpx.Request]:
        return [r for r in self.requests if r.url.path == f"/youtube/v3/{path}"]

    def transport(self) -> httpx.MockTransport:
        def handle(request: httpx.Request) -> httpx.Response:
            self.requests.append(request)
            path = request.url.path
            if path == "/device/code":
                return httpx.Response(self.device[0], json=self.device[1])
            if path == "/token":
                form = parse_qs(request.content.decode())
                if form["grant_type"][0] == DEVICE_GRANT:
                    status, body = self.polls.pop(0) if len(self.polls) > 1 else self.polls[0]
                else:
                    status, body = self.refresh
                return httpx.Response(status, json=body)
            if path == "/revoke":
                return httpx.Response(200, json={})
            name = path.removeprefix("/youtube/v3/")
            status, body = self.api.get(name, (200, {"items": []}))
            return httpx.Response(status, json=body)

        return httpx.MockTransport(handle)


def account(
    tmp_path: Path, google: FakeGoogle, clock: Clock | None = None, *, configured: bool = True
) -> tuple[YouTubeAccount, Clock, list[float]]:
    clock = clock or Clock()
    sleeps: list[float] = []

    async def sleep(s: float) -> None:
        sleeps.append(s)
        clock.t += s
        await asyncio.sleep(0)

    acc = YouTubeAccount(
        CID if configured else None,
        SECRET if configured else None,
        tmp_path / "youtube.json",
        transport=google.transport(),
        clock=clock,
        sleep=sleep,
    )
    return acc, clock, sleeps


async def settled(acc: YouTubeAccount) -> None:
    for _ in range(200):
        if acc.status != "waiting":
            return
        await asyncio.sleep(0)
    raise AssertionError("the login never ended")


async def connected(tmp_path: Path, google: FakeGoogle) -> YouTubeAccount:
    acc, _, _ = account(tmp_path, google)
    await acc.start_login()
    await settled(acc)
    assert acc.connected
    return acc


def video(vid: str, title: str = "T", channel: str = "C", **status: Any) -> dict[str, Any]:
    return {
        "id": vid,
        "snippet": {"title": title, "channelTitle": channel},
        "status": {"embeddable": True, "privacyStatus": "public", **status},
    }


def entry(vid: str) -> dict[str, Any]:
    return {"snippet": {"resourceId": {"kind": "youtube#video", "videoId": vid}}}


# --- the login --------------------------------------------------------------------------------


async def test_the_login_shows_a_code_and_waits_until_she_allows_it(tmp_path: Path) -> None:
    google = FakeGoogle()
    google.polls.insert(1, (403, {"error": "slow_down"}))
    acc, _, sleeps = account(tmp_path, google)
    assert acc.view() == {
        "configured": True,
        "connected": False,
        "status": "idle",
        "lost": False,
        "login": None,
    }
    view = await acc.start_login()
    assert view["status"] == "waiting"
    assert view["login"] == {
        "code": "ABCD-EFGH",
        "url": "https://www.google.com/device",
        "seconds": 1800,
    }
    assert google.forms("/device/code") == [{"client_id": CID, "scope": SCOPE}]
    await settled(acc)
    assert acc.status == "connected" and acc.connected and acc.view()["login"] is None
    assert sleeps == [5, 5, 10]  # Google asked to slow down: 5 s more
    poll = google.forms("/token")[0]
    assert poll == {
        "client_id": CID,
        "client_secret": SECRET,
        "device_code": "dev-1",
        "grant_type": DEVICE_GRANT,
    }
    saved = tmp_path / "youtube.json"
    assert stat.S_IMODE(saved.stat().st_mode) == 0o600
    assert json.loads(saved.read_text()) == {"refresh_token": "rt-1", "scope": SCOPE}
    assert "rt-1" not in json.dumps(acc.view()) and "at-1" not in json.dumps(acc.view())
    # BMO starting again remembers it.
    again, _, _ = account(tmp_path, google)
    assert again.connected and again.status == "connected"


@pytest.mark.parametrize(
    ("answer", "status"),
    [
        ((403, {"error": "access_denied"}), "denied"),
        ((400, {"error": "expired_token"}), "expired"),
        ((401, {"error": "invalid_client"}), "failed"),
    ],
)
async def test_a_login_she_refuses_or_lets_expire_ends(
    tmp_path: Path, answer: tuple[int, Any], status: str
) -> None:
    google = FakeGoogle()
    google.polls = [answer]
    acc, _, _ = account(tmp_path, google)
    await acc.start_login()
    await settled(acc)
    assert acc.status == status and not acc.connected
    assert not (tmp_path / "youtube.json").exists()


async def test_the_code_runs_out_after_its_time(tmp_path: Path) -> None:
    google = FakeGoogle()
    google.device[1]["expires_in"] = 12
    google.polls = [(428, {"error": "authorization_pending"})]
    acc, _, _ = account(tmp_path, google)
    await acc.start_login()
    await settled(acc)
    assert acc.status == "expired"
    assert len(google.forms("/token")) == 2  # at 5 s and 10 s; at 15 s the code is gone


async def test_a_network_blip_does_not_end_it_and_cancelling_stops_asking(
    tmp_path: Path,
) -> None:
    google = FakeGoogle()
    acc, _, _ = account(tmp_path, google)
    real = google.transport()
    calls = {"n": 0}

    def flaky(request: httpx.Request) -> httpx.Response:
        if request.url.path == "/token":
            calls["n"] += 1
            if calls["n"] == 1:
                raise httpx.ConnectError("blip")
            google.requests.append(request)
            return httpx.Response(428, json={"error": "authorization_pending"})
        return real.handle_request(request)

    acc._transport = httpx.MockTransport(flaky)
    await acc.start_login()
    for _ in range(20):
        await asyncio.sleep(0)
    assert acc.status == "waiting" and calls["n"] > 1  # asked again after the blip
    await acc.cancel_login()
    asked = calls["n"]
    for _ in range(20):
        await asyncio.sleep(0)
    assert calls["n"] == asked
    assert acc.status == "idle" and acc.view()["login"] is None


async def test_without_a_client_there_is_no_login(tmp_path: Path) -> None:
    google = FakeGoogle()
    acc, _, _ = account(tmp_path, google, configured=False)
    assert acc.view()["configured"] is False
    with pytest.raises(VideoError) as exc:
        await acc.start_login()
    assert exc.value.code == "not_configured"
    with pytest.raises(VideoError) as exc:
        await acc.playlists()
    assert exc.value.code == "not_connected"
    assert google.requests == []


async def test_a_client_google_does_not_know_is_said_plainly(tmp_path: Path) -> None:
    google = FakeGoogle()
    google.device = (401, {"error": "invalid_client"})
    acc, _, _ = account(tmp_path, google)
    with pytest.raises(VideoError) as exc:
        await acc.start_login()
    assert exc.value.code == "client_rejected" and acc.status == "idle"


async def test_disconnecting_forgets_the_login_and_revokes_it(tmp_path: Path) -> None:
    google = FakeGoogle()
    acc = await connected(tmp_path, google)
    await acc.disconnect()
    assert not acc.connected and acc.status == "idle"
    assert not (tmp_path / "youtube.json").exists()
    assert google.forms("/revoke") == [{"token": "rt-1"}]


# --- her lists --------------------------------------------------------------------------------


async def test_her_playlists_and_channels(tmp_path: Path) -> None:
    google = FakeGoogle()
    google.api["playlists"] = (
        200,
        {
            "items": [
                {
                    "id": "PLabc",
                    "snippet": {"title": "Para dançar"},
                    "contentDetails": {"itemCount": 12},
                },
                {"id": "bad id!", "snippet": {"title": "x"}},
            ]
        },
    )
    google.api["subscriptions"] = (
        200,
        {
            "items": [
                {"snippet": {"title": "Os Mutantes", "resourceId": {"channelId": CHANNEL}}},
                {"snippet": {"title": "?", "resourceId": {"channelId": "nope"}}},
            ]
        },
    )
    acc = await connected(tmp_path, google)
    playlists = await acc.playlists()
    assert [p.view() for p in playlists] == [{"id": "PLabc", "title": "Para dançar", "count": 12}]
    assert google.gets("playlists")[0].url.params["mine"] == "true"
    # The login's own access token, in a header (never in the URL).
    assert google.gets("playlists")[0].headers["Authorization"] == "Bearer at-1"
    assert "at-1" not in str(google.gets("playlists")[0].url)
    channels = await acc.subscriptions()
    assert [c.view() for c in channels] == [{"id": CHANNEL, "title": "Os Mutantes"}]


async def test_videos_that_cannot_play_here_are_left_out(tmp_path: Path) -> None:
    google = FakeGoogle()
    google.api["playlistItems"] = (
        200,
        {"items": [entry("bbbbbbbbbbb"), entry("aaaaaaaaaaa"), entry("ccccccccccc"), entry("bad")]},
    )
    google.api["videos"] = (
        200,
        {
            "items": [
                video("aaaaaaaaaaa", "Um"),
                video("bbbbbbbbbbb", "Dois"),
                video("ccccccccccc", "Três", embeddable=False),
                # deleted ones do not come back at all
            ]
        },
    )
    acc = await connected(tmp_path, google)
    found = await acc.playlist_videos("PLabc")
    assert [v.id for v in found] == ["bbbbbbbbbbb", "aaaaaaaaaaa"]  # the playlist's order
    assert google.gets("videos")[0].url.params["id"] == "bbbbbbbbbbb,aaaaaaaaaaa,ccccccccccc"
    await acc.channel_videos(CHANNEL)
    assert google.gets("playlistItems")[-1].url.params["playlistId"] == "UU" + "a" * 22
    with pytest.raises(VideoError) as exc:
        await acc.channel_videos("not a channel")
    assert exc.value.code == "not_found"


async def test_her_likes(tmp_path: Path) -> None:
    google = FakeGoogle()
    google.api["videos"] = (
        200,
        {
            "items": [
                video("aaaaaaaaaaa", "Curtido"),
                video("bbbbbbbbbbb", privacyStatus="private"),
                {
                    **video("ccccccccccc"),
                    "snippet": {"title": "Estreia", "liveBroadcastContent": "upcoming"},
                },
            ]
        },
    )
    acc = await connected(tmp_path, google)
    assert [v.title for v in await acc.liked()] == ["Curtido"]
    assert google.gets("videos")[0].url.params["myRating"] == "like"
    google.api["videos"] = (200, {"items": []})
    with pytest.raises(VideoError) as exc:
        await acc.liked()
    assert exc.value.code == "not_found"


async def test_the_access_token_is_renewed_when_it_runs_out(tmp_path: Path) -> None:
    google = FakeGoogle()
    clock = Clock()
    acc, _, _ = account(tmp_path, google, clock)
    await acc.start_login()
    await settled(acc)
    await acc.playlists()
    assert not any(f.get("grant_type") == "refresh_token" for f in google.forms("/token"))
    clock.t += 3600
    await acc.playlists()
    refresh = [f for f in google.forms("/token") if f.get("grant_type") == "refresh_token"]
    assert refresh == [
        {
            "client_id": CID,
            "client_secret": SECRET,
            "refresh_token": "rt-1",
            "grant_type": "refresh_token",
        }
    ]
    assert google.gets("playlists")[-1].headers["Authorization"] == "Bearer at-2"


async def test_a_token_google_no_longer_takes_is_renewed_once(tmp_path: Path) -> None:
    google = FakeGoogle()
    acc = await connected(tmp_path, google)
    answers = iter([(401, {}), (200, {"items": []})])

    def api(request: httpx.Request) -> httpx.Response:
        google.requests.append(request)
        if request.url.path == "/token":
            return httpx.Response(200, json={"access_token": "at-2", "expires_in": 3600})
        status, body = next(answers)
        return httpx.Response(status, json=body)

    acc._transport = httpx.MockTransport(api)
    assert await acc.playlists() == ()
    assert [r.headers["Authorization"] for r in google.gets("playlists")] == [
        "Bearer at-1",
        "Bearer at-2",
    ]


async def test_a_login_google_refused_asks_her_to_connect_again(tmp_path: Path) -> None:
    google = FakeGoogle()
    clock = Clock()
    acc, _, _ = account(tmp_path, google, clock)
    await acc.start_login()
    await settled(acc)
    clock.t += 3600
    google.refresh = (400, {"error": "invalid_grant"})
    with pytest.raises(VideoError) as exc:
        await acc.playlists()
    assert exc.value.code == "not_connected"
    assert acc.view()["lost"] is True and not acc.connected
    assert not (tmp_path / "youtube.json").exists()


async def test_quota_and_network_failures(tmp_path: Path) -> None:
    google = FakeGoogle()
    google.api["playlists"] = (403, {"error": {"errors": [{"reason": "quotaExceeded"}]}})
    acc = await connected(tmp_path, google)
    with pytest.raises(VideoError) as exc:
        await acc.playlists()
    assert exc.value.code == "quota_exceeded"

    def down(request: httpx.Request) -> httpx.Response:
        raise httpx.ConnectError("no route")

    acc._transport = httpx.MockTransport(down)
    with pytest.raises(VideoError) as exc:
        await acc.subscriptions()
    assert exc.value.code == "no_network"


async def test_nothing_of_her_account_reaches_the_logs(
    tmp_path: Path, caplog: pytest.LogCaptureFixture
) -> None:
    caplog.set_level(logging.DEBUG)
    google = FakeGoogle()
    google.api["playlistItems"] = (200, {"items": [entry("aaaaaaaaaaa")]})
    google.api["videos"] = (200, {"items": [video("aaaaaaaaaaa", "Segredo")]})
    acc = await connected(tmp_path, google)
    await acc.channel_videos(CHANNEL)
    logging.getLogger("httpx").info(
        "HTTP Request: GET https://www.googleapis.com/youtube/v3/playlists?mine=true"
    )
    text = caplog.text
    for secret in ("googleapis", "rt-1", "at-1", "ABCD-EFGH", "Segredo", "a" * 22, SECRET):
        assert secret not in text


# --- the routes and the diagnostics -----------------------------------------------------------

LOCAL = {"X-BMO-Local": "1"}


def client(tmp_path: Path, **kw: Any) -> Any:
    return make_client(
        save_dir=tmp_path / "game",
        assistant_data_dir=tmp_path / "assistant",
        backlight_dir=tmp_path / "backlight",
        **kw,
    )


def test_the_account_routes_are_for_the_screen_only(tmp_path: Path) -> None:
    with client(tmp_path, youtube_api_key="k") as c:
        assert c.get("/api/video/account").status_code == 403
        r = c.post("/api/video/account/login", headers=LOCAL)
        assert (r.status_code, r.json()["detail"]) == (503, "not_configured")
        r = c.get("/api/video/playlists", headers=LOCAL)
        assert (r.status_code, r.json()["detail"]) == (409, "not_connected")


def test_a_list_from_her_account_plays_from_the_video_picked(tmp_path: Path) -> None:
    google = FakeGoogle()
    google.api["videos"] = (200, {"items": [video("aaaaaaaaaaa"), video("bbbbbbbbbbb")]})
    with client(tmp_path, youtube_api_key="k") as c:
        rt = c.app.state.runtime  # type: ignore[attr-defined]
        acc, _, _ = account(tmp_path / "assistant", google)
        rt.video.account = acc
        c.portal.call(acc.start_login)  # type: ignore[attr-defined]
        c.portal.call(settled, acc)  # type: ignore[attr-defined]
        assert c.get("/api/video/account", headers=LOCAL).json()["connected"] is True
        r = c.post("/api/video/list", json={"kind": "likes"}, headers=LOCAL)
        assert r.status_code == 200 and [i["id"] for i in r.json()["items"]] == [
            "aaaaaaaaaaa",
            "bbbbbbbbbbb",
        ]
        play = {"list": r.json()["list"], "index": 1}
        assert c.post("/api/video/play", json=play, headers=LOCAL).status_code == 204
        assert rt.controller.mode == "video" and rt.video.index == 1
        bad = c.post("/api/video/list", json={"kind": "channel", "id": "x"}, headers=LOCAL)
        assert (bad.status_code, bad.json()["detail"]) == (404, "not_found")
        assert c.post("/api/video/account/disconnect", headers=LOCAL).status_code == 204
        assert not acc.connected


def test_diagnostics_say_whether_her_account_is_connected() -> None:
    assert diag()["youtube_account"]["status"] == "info"
    client_set = {"youtube_client_id": CID, "youtube_client_secret": SECRET}

    def runtime(**view: Any) -> Any:
        base = {"connected": False, "lost": False}
        account = SimpleNamespace(view=lambda: {**base, **view})
        return SimpleNamespace(video=SimpleNamespace(account=account))

    check = diag(runtime=runtime(connected=True), **client_set)["youtube_account"]
    assert (check["status"], check["detail"]) == ("ok", "conectada")
    check = diag(runtime=runtime(lost=True), **client_set)["youtube_account"]
    assert check["status"] == "warn" and "Publicar app" in check["hint"]
    check = diag(runtime=runtime(), **client_set)["youtube_account"]
    assert check["status"] == "info" and SECRET not in json.dumps(check)
