"""Music: Spotify OAuth (PKCE), the Web API client, music tools and local commands.

No network: a fake Spotify answers through an httpx MockTransport.
"""

from __future__ import annotations

import json
import time
from pathlib import Path
from typing import Any
from urllib.parse import parse_qs, urlparse

import httpx
import pytest

from app.assistant.orchestrator import ToolServices
from app.assistant.providers.commands import match_command
from app.assistant.providers.mock import MockLLMProvider
from app.assistant.spotify import SpotifyError, SpotifyService
from app.assistant.tools import ToolContext, ToolRegistry, default_tools
from tests.assistant_helpers import finish_speech, make_orchestrator, run_to_completion
from tests.test_api import make_client

pytestmark = pytest.mark.anyio
CAPS = {"music", "internet"}
WEB_PLAYER_SCOPES = (
    "user-read-playback-state user-modify-playback-state "
    "streaming user-read-email user-read-private"
)
OLD_SCOPES = "user-read-playback-state user-modify-playback-state user-read-currently-playing"


class FakeSpotify:
    def __init__(self) -> None:
        self.devices: list[dict[str, Any]] = [
            {"id": "phone", "name": "Pixel", "is_active": True},
            {"id": "bmo", "name": "BMO", "is_active": False},
        ]
        self.calls: list[tuple[str, str, dict[str, Any], Any]] = []
        self.premium = True
        self.refresh_ok = True
        # What a login grants (None: Spotify leaves "scope" out, as a refresh may).
        self.granted: str | None = WEB_PLAYER_SCOPES

    def __call__(self, request: httpx.Request) -> httpx.Response:
        path = request.url.path
        params = dict(request.url.params)
        body = (
            json.loads(request.content)
            if request.content and "json" in str(request.headers.get("content-type"))
            else None
        )
        self.calls.append((request.method, path, params, body))
        if path == "/api/token":
            form = parse_qs(request.content.decode())
            if form["grant_type"] == ["refresh_token"] and not self.refresh_ok:
                return httpx.Response(400, json={"error": "invalid_grant"})
            assert form["client_id"] == ["cid"]
            token = {"access_token": "at-new", "expires_in": 3600, "refresh_token": "rt"}
            if self.granted is not None:
                token["scope"] = self.granted
            return httpx.Response(200, json=token)
        assert request.headers["authorization"].startswith("Bearer ")
        if path == "/v1/me/player/devices":
            return httpx.Response(200, json={"devices": self.devices})
        if path == "/v1/search":
            if "nada" in params["q"]:
                return httpx.Response(200, json={"tracks": {"items": []}})
            kind = params["type"]
            item: dict[str, Any] = {"uri": f"spotify:{kind}:1", "name": params["q"].title()}
            if kind in ("track", "album"):
                item["artists"] = [{"name": "Os Mutantes"}]
            if kind == "playlist":
                item["owner"] = {"display_name": "Spotify"}
            return httpx.Response(200, json={f"{kind}s": {"items": [None, item]}})
        if path == "/v1/me/player/play" and not self.premium:
            return httpx.Response(
                403, json={"error": {"status": 403, "reason": "PREMIUM_REQUIRED"}}
            )
        if path == "/v1/me/player":
            return httpx.Response(
                200,
                json={
                    "is_playing": True,
                    "device": {"volume_percent": 40},
                    "item": {"name": "Ando Meio Desligado", "artists": [{"name": "Os Mutantes"}]},
                },
            )
        return httpx.Response(204)


def service(
    tmp_path: Path, fake: FakeSpotify, *, connected: bool = True, scope: str = WEB_PLAYER_SCOPES
) -> SpotifyService:
    tokens = tmp_path / "spotify.json"
    if connected:
        tokens.write_text(
            json.dumps(
                {
                    "access_token": "at",
                    "refresh_token": "rt",
                    "expires_at": time.time() + 999,
                    "scope": scope,
                }
            )
        )
    return SpotifyService(
        client_id="cid",
        redirect_uri="http://127.0.0.1:8000/api/spotify/callback",
        token_file=tokens,
        transport=httpx.MockTransport(fake),
    )


def ctx(text: str, music: SpotifyService | None, after: list[Any] | None = None) -> ToolContext:
    async def noop(_: str) -> None:
        return None

    return ToolContext(
        set_expression=noop,
        device_status=dict,
        timezone="America/Sao_Paulo",
        user_text=text,
        music=music,
        after_speech=after.append if after is not None else None,
    )


async def test_login_with_pkce_stores_tokens_privately(tmp_path: Path) -> None:
    fake = FakeSpotify()
    sp = service(tmp_path, fake, connected=False)
    assert not sp.connected
    url = urlparse(sp.login_url())
    q = parse_qs(url.query)
    assert url.netloc == "accounts.spotify.com" and q["code_challenge_method"] == ["S256"]
    assert "client_secret" not in q and "user-modify-playback-state" in q["scope"][0]
    with pytest.raises(SpotifyError):
        await sp.finish_login("code", "forged-state")
    await sp.finish_login("code", q["state"][0])
    assert sp.connected
    token_file = tmp_path / "spotify.json"
    assert token_file.stat().st_mode & 0o777 == 0o600
    assert not (tmp_path / "spotify.tmp").exists()
    # A state works once.
    with pytest.raises(SpotifyError):
        await sp.finish_login("code", q["state"][0])


async def test_expired_token_is_refreshed_and_revocation_disconnects(tmp_path: Path) -> None:
    fake = FakeSpotify()
    sp = service(tmp_path, fake)
    sp._tokens["expires_at"] = 0
    await sp.pause()
    assert [c[1] for c in fake.calls] == ["/api/token", "/v1/me/player/pause"]
    sp._tokens["expires_at"] = 0
    fake.refresh_ok = False
    reg = ToolRegistry(default_tools())
    out = await reg.execute("pause_music", {}, ctx("pausa", sp), capabilities=CAPS)
    assert out.data["error"] == "music_not_connected"
    assert not sp.connected and not (tmp_path / "spotify.json").exists()


# --- the web player on BMO's screen ------------------------------------------------------


async def test_login_asks_for_what_the_web_player_needs(tmp_path: Path) -> None:
    fake = FakeSpotify()
    sp = service(tmp_path, fake, connected=False)
    q = parse_qs(urlparse(sp.login_url()).query)
    assert {"streaming", "user-read-email", "user-read-private"} <= set(q["scope"][0].split())
    await sp.finish_login("code", q["state"][0])
    assert sp.can_stream and sp.status()["canStream"] is True
    # The person unticked a permission: still connected, but it cannot play on BMO.
    fake.granted = OLD_SCOPES
    q = parse_qs(urlparse(sp.login_url()).query)
    await sp.finish_login("code", q["state"][0])
    assert sp.connected and not sp.can_stream


async def test_a_refresh_keeps_what_the_login_allowed(tmp_path: Path) -> None:
    fake = FakeSpotify()
    fake.granted = None  # Spotify may leave "scope" out of a refresh
    sp = service(tmp_path, fake)
    sp._tokens["expires_at"] = 0
    await sp.pause()
    assert sp._tokens["access_token"] == "at-new" and sp.can_stream
    assert json.loads((tmp_path / "spotify.json").read_text())["scope"] == WEB_PLAYER_SCOPES


async def test_the_screen_gets_only_the_access_token(tmp_path: Path) -> None:
    fake = FakeSpotify()
    sp = service(tmp_path, fake)
    sp._tokens["expires_at"] = 0  # expired: refreshed first
    token = await sp.player_token()
    assert set(token) == {"token", "expiresAt"} and token["token"] == "at-new"
    assert token["expiresAt"] > time.time() * 1000
    (tmp_path / "old").mkdir()
    old = service(tmp_path / "old", FakeSpotify(), scope=OLD_SCOPES)
    with pytest.raises(SpotifyError) as err:
        await old.player_token()
    assert err.value.code == "needs_reconnect"


async def test_play_music_prefers_the_screens_player(tmp_path: Path) -> None:
    fake = FakeSpotify()
    fake.devices.append({"id": "web-1", "name": "BMO", "is_active": False})
    sp = service(tmp_path, fake)
    sp.web_device_id = "web-1"  # reported by the screen (two devices are called BMO)
    assert await sp.device_id() == "web-1"
    sp.web_device_id = "gone"  # a stale id is not on Spotify's list: the name decides
    assert await sp.device_id() == "bmo"


async def test_an_old_login_with_no_device_asks_to_connect_again(tmp_path: Path) -> None:
    fake = FakeSpotify()
    fake.devices = []
    reg = ToolRegistry(default_tools())
    old = service(tmp_path, fake, scope=OLD_SCOPES)
    out = await reg.execute("play_music", {"query": "oi"}, ctx("toca oi", old), capabilities=CAPS)
    assert out.data["error"] == "music_needs_reconnect"
    # A phone still playing is used even so: the old login controls other devices.
    fake.devices = [{"id": "pc", "name": "Desktop", "is_active": True}]
    out = await reg.execute("play_music", {"query": "oi"}, ctx("toca oi", old), capabilities=CAPS)
    assert out.ok


def test_player_token_endpoint_is_screen_only() -> None:
    with make_client(spotify_client_id="cid") as client:
        assert client.get("/api/spotify/player-token").status_code == 403
        headers = {"X-BMO-Local": "1"}
        r = client.get("/api/spotify/player-token", headers=headers)
        assert r.status_code == 409 and r.json()["detail"] == "not_connected"
        rt = client.app.state.runtime  # type: ignore[attr-defined]
        rt.spotify._tokens = {
            "access_token": "at",
            "refresh_token": "rt",
            "expires_at": time.time() + 999,
            "scope": OLD_SCOPES,
        }
        r = client.get("/api/spotify/player-token", headers=headers)
        assert r.status_code == 409 and r.json()["detail"] == "needs_reconnect"
        rt.spotify._tokens["scope"] = WEB_PLAYER_SCOPES
        r = client.get("/api/spotify/player-token", headers=headers)
        assert r.status_code == 200 and r.json()["token"] == "at" and "rt" not in r.text
        evil = {**headers, "Origin": "https://evil.example"}
        assert client.get("/api/spotify/player-token", headers=evil).status_code == 403


async def test_play_music_prefers_bmo_and_waits_for_speech(tmp_path: Path) -> None:
    fake = FakeSpotify()
    sp = service(tmp_path, fake)
    reg = ToolRegistry(default_tools())
    later: list[Any] = []
    out = await reg.execute(
        "play_music",
        {"query": "ando meio desligado"},
        ctx("toca ando meio desligado", sp, later),
        capabilities=CAPS,
    )
    assert out.ok and out.data["name"] == "Ando Meio Desligado"
    assert out.data["by"] == "Os Mutantes" and out.data["when"] == "after_this_answer"
    assert not any(c[1] == "/v1/me/player/play" for c in fake.calls)
    await later[0]()
    method, path, params, body = fake.calls[-1]
    assert (method, path, params, body) == (
        "PUT",
        "/v1/me/player/play",
        {"device_id": "bmo"},
        {"uris": ["spotify:track:1"]},
    )
    # An artist or playlist plays as a context.
    out = await reg.execute(
        "play_music",
        {"query": "caetano", "kind": "artist"},
        ctx("toca caetano", sp),
        capabilities=CAPS,
    )
    assert out.ok and fake.calls[-1][3] == {"context_uri": "spotify:artist:1"}


async def test_play_music_failures_are_honest(tmp_path: Path) -> None:
    fake = FakeSpotify()
    sp = service(tmp_path, fake)
    reg = ToolRegistry(default_tools())
    run = lambda args, text="toca isso": reg.execute(  # noqa: E731
        "play_music", args, ctx(text, sp), capabilities=CAPS
    )
    # The model cannot start music nobody asked for.
    assert (await run({"query": "x"}, "que horas são?")).data["error"] == "not_requested"
    assert (await run({"query": "nada aqui"})).data["error"] == "not_found"
    fake.premium = False
    assert (await run({"query": "oi"})).data["error"] == "music_premium_required"
    fake.devices = []
    assert (await run({"query": "oi"})).data["error"] == "music_no_device"
    # Without BMO online, the device that is playing is used.
    fake.premium = True
    fake.devices = [{"id": "pc", "name": "Desktop", "is_active": True}]
    assert (await run({"query": "oi"})).ok and fake.calls[-1][2] == {"device_id": "pc"}


async def test_music_tools_need_spotify_and_internet(tmp_path: Path) -> None:
    reg = ToolRegistry(default_tools())
    assert "play_music" not in {t.name for t in reg.available({"internet"})}
    assert "play_music" not in {t.name for t in reg.available({"music"})}  # offline
    out = await reg.execute(
        "get_now_playing", {}, ctx("", service(tmp_path, FakeSpotify())), capabilities=CAPS
    )
    assert out.data == {
        "volume": 40,
        "playing": True,
        "name": "Ando Meio Desligado",
        "by": "Os Mutantes",
        "album": None,
    }


@pytest.mark.parametrize(
    ("text", "expected"),
    [
        ("BMO, toca Os Mutantes!", ("play_music", {"query": "os mutantes", "kind": "track"})),
        ("toca a playlist de estudo", ("play_music", {"query": "estudo", "kind": "playlist"})),
        (
            "bota pra tocar o álbum Tropicália",
            ("play_music", {"query": "tropicalia", "kind": "album"}),
        ),
        ("toca algo do Caetano", ("play_music", {"query": "caetano", "kind": "artist"})),
        ("toca a música Baby", ("play_music", {"query": "baby", "kind": "track"})),
        ("pausa a música", ("pause_music", {})),
        ("para a musica por favor", ("pause_music", {})),
        ("continua a música", ("resume_music", {})),
        ("próxima música", ("next_track", {})),
        ("que música é essa?", ("get_now_playing", {})),
        # Vague or personal: a model (with memory) decides.
        ("toca alguma coisa", None),
        ("toca a nossa música", None),
        ("toca uma música calma", None),
        ("toca música", None),
    ],
)
def test_local_music_commands(text: str, expected: Any) -> None:
    call = match_command(text)
    assert (call and (call.name, call.arguments)) == expected or (call is None and expected is None)


def test_music_commands_need_the_tools() -> None:
    assert match_command("toca Beatles", {"get_current_time"}) is None
    assert match_command("continua o jogo") is not None  # not the music


async def test_by_voice_through_the_orchestrator(tmp_path: Path) -> None:
    fake = FakeSpotify()
    sp = service(tmp_path, fake)
    orch, rec, device = make_orchestrator(
        MockLLMProvider(chunk_delay_s=0), services=ToolServices(music=sp)
    )
    device.extra_caps = {"music"}
    rid = await orch.submit_text("BMO, toca a playlist de estudo")
    await run_to_completion(orch)
    done = rec.of("assistant_tool_completed")[-1]
    assert done.name == "play_music" and done.result["kind"] == "playlist"
    assert not any(c[1] == "/v1/me/player/play" for c in fake.calls)
    await finish_speech(orch, rid)
    assert fake.calls[-1][3] == {"context_uri": "spotify:playlist:1"}


def test_api_status_login_disconnect() -> None:
    with make_client() as client:
        assert client.get("/api/spotify/status").json()["configured"] is False
        assert client.get("/api/spotify/login", follow_redirects=False).status_code == 409
    with make_client(spotify_client_id="cid") as client:
        status = client.get("/api/spotify/status").json()
        assert status == {
            "configured": True,
            "connected": False,
            "canStream": False,
            "deviceName": "BMO",
            "redirectUri": "http://127.0.0.1:8000/api/spotify/callback",
            "pairing": False,
        }
        assert client.post("/api/spotify/pair").status_code == 409
        r = client.get("/api/spotify/login", follow_redirects=False)
        assert r.status_code == 307 and "accounts.spotify.com" in r.headers["location"]
        page = client.get("/api/spotify/callback?code=x&state=bad")
        assert "Não conectou" in page.text
        assert client.post("/api/spotify/disconnect").status_code == 204


# --- phone pairing (QR code) -------------------------------------------------------------


def free_port() -> int:
    import socket

    with socket.socket() as s:
        s.bind(("127.0.0.1", 0))
        return int(s.getsockname()[1])


async def http_get(port: int, path: str) -> str:
    import asyncio

    reader, writer = await asyncio.open_connection("127.0.0.1", port)
    writer.write(f"GET {path} HTTP/1.1\r\nHost: x\r\n\r\n".encode())
    await writer.drain()
    data = await reader.read()
    writer.close()
    return data.decode()


def pairing(tmp_path: Path, fake: FakeSpotify, **kw: Any) -> tuple[Any, list[Any]]:
    from app.assistant.spotify_pairing import SpotifyPairing

    seen: list[Any] = []

    async def on_status(status: str, data: dict[str, Any]) -> None:
        seen.append((status, data))

    p = SpotifyPairing(
        service(tmp_path, fake, connected=False),
        relay_uri="https://example.github.io/bmo/spotify-callback.html",
        port=free_port(),
        host="127.0.0.1",
        on_status=on_status,
        **kw,
    )
    return p, seen


async def test_pairing_relays_the_code_once_and_closes(tmp_path: Path) -> None:
    import base64

    fake = FakeSpotify()
    p, seen = pairing(tmp_path, fake)
    view = await p.start()
    q = parse_qs(urlparse(view["url"]).query)
    assert q["redirect_uri"] == ["https://example.github.io/bmo/spotify-callback.html"]
    assert q["show_dialog"] == ["true"]
    state = q["state"][0]
    nonce, b64 = state.split(".")
    origin = base64.urlsafe_b64decode(b64 + "=" * (-len(b64) % 4)).decode()
    assert origin == f"http://127.0.0.1:{p.port}"
    assert seen[0][0] == "waiting" and seen[0][1]["url"] == view["url"]

    assert "404" in (await http_get(p.port, "/api/assistant/status")).split("\r\n")[0]
    bad = await http_get(p.port, "/spotify/callback?code=x&state=forged")
    assert "400" in bad.split("\r\n")[0] and p.active  # still waiting
    ok = await http_get(p.port, f"/spotify/callback?code=abc&state={state}")
    assert "Pronto" in ok
    assert p.spotify.connected and not p.active
    assert seen[-1][0] == "connected"
    token = next(c for c in fake.calls if c[1] == "/api/token")
    assert token[0] == "POST"
    # The listener is gone.
    with pytest.raises(OSError):
        await http_get(p.port, f"/spotify/callback?code=abc&state={state}")


async def test_pairing_denied_expired_cancelled(tmp_path: Path) -> None:
    import asyncio

    p, seen = pairing(tmp_path, FakeSpotify(), ttl_s=0.2)
    view = await p.start()
    state = parse_qs(urlparse(view["url"]).query)["state"][0]
    page = await http_get(p.port, f"/spotify/callback?error=access_denied&state={state}")
    assert "cancelado" in page and seen[-1][0] == "failed" and not p.spotify.connected
    await p.start()
    await asyncio.sleep(0.4)
    assert seen[-1][0] == "expired" and not p.active
    await p.start()
    await p.cancel()
    assert seen[-1][0] == "cancelled" and not p.active


class GatedSpotify(FakeSpotify):
    """The token endpoint waits for ``gate``: a login caught mid-exchange."""

    def __init__(self) -> None:
        super().__init__()
        import asyncio

        self.gate = asyncio.Event()
        self.token_calls = 0

    async def handle(self, request: httpx.Request) -> httpx.Response:
        if request.url.path == "/api/token":
            self.token_calls += 1
            await self.gate.wait()
        return self(request)


def gated_pairing(tmp_path: Path, **kw: Any) -> tuple[Any, list[Any], GatedSpotify]:
    fake = GatedSpotify()
    p, seen = pairing(tmp_path, fake, **kw)
    p.spotify._transport = httpx.MockTransport(fake.handle)
    return p, seen, fake


def state_of(view: dict[str, Any]) -> str:
    return parse_qs(urlparse(view["url"]).query)["state"][0]


async def port_is_free(port: int) -> bool:
    import socket

    with socket.socket() as s:
        # Like asyncio.start_server: connections in TIME_WAIT do not hold the port.
        s.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
        try:
            s.bind(("127.0.0.1", port))
        except OSError:
            return False
    return True


async def test_pairing_closes_the_listener_when_authorize_fails(tmp_path: Path) -> None:
    from app.assistant.spotify_pairing import SpotifyPairing

    broken = SpotifyService(
        client_id=None, redirect_uri="http://127.0.0.1/cb", token_file=tmp_path / "t.json"
    )
    p = SpotifyPairing(broken, relay_uri="https://x/cb", port=free_port(), host="127.0.0.1")
    with pytest.raises(SpotifyError, match="not_configured"):
        await p.start()
    assert not p.active and await port_is_free(p.port)


async def test_pairing_duplicate_callback_is_exchanged_once(tmp_path: Path) -> None:
    import asyncio

    p, seen, fake = gated_pairing(tmp_path)
    state = state_of(await p.start())
    first = asyncio.create_task(http_get(p.port, f"/spotify/callback?code=abc&state={state}"))
    await asyncio.sleep(0.05)
    second = await http_get(p.port, f"/spotify/callback?code=abc&state={state}")
    assert "409" in second.split("\r\n")[0] and p.active  # the first one still runs
    fake.gate.set()
    assert "Pronto" in await first
    assert fake.token_calls == 1 and p.spotify.connected
    assert [s for s, _ in seen] == ["waiting", "connected"]
    assert await port_is_free(p.port)


async def test_pairing_cancelled_mid_exchange_keeps_no_tokens(tmp_path: Path) -> None:
    import asyncio

    p, seen, fake = gated_pairing(tmp_path)
    state = state_of(await p.start())
    reply = asyncio.create_task(http_get(p.port, f"/spotify/callback?code=abc&state={state}"))
    await asyncio.sleep(0.05)
    await p.cancel()
    fake.gate.set()
    await asyncio.wait_for(reply, 3)
    assert not p.spotify.connected and not p.active
    assert [s for s, _ in seen] == ["waiting", "cancelled"]
    assert await port_is_free(p.port)


async def test_pairing_old_session_cannot_touch_the_new_one(tmp_path: Path) -> None:
    import asyncio

    p, seen, fake = gated_pairing(tmp_path)
    old_state = state_of(await p.start())
    reply = asyncio.create_task(http_get(p.port, f"/spotify/callback?code=abc&state={old_state}"))
    await asyncio.sleep(0.05)
    new_view = await p.start()  # a second QR code while the first login is exchanging
    fake.gate.set()
    await asyncio.wait_for(reply, 3)
    assert not p.spotify.connected  # the old login was dropped
    assert p.active and p.view()["url"] == new_view["url"]  # ...and did not close the new one
    assert [s for s, _ in seen] == ["waiting", "waiting"]
    # The old state means nothing to the new listener.
    stale = await http_get(p.port, f"/spotify/callback?code=abc&state={old_state}")
    assert "400" in stale.split("\r\n")[0] and p.active
    ok = asyncio.create_task(
        http_get(p.port, f"/spotify/callback?code=new&state={state_of(new_view)}")
    )
    assert "Pronto" in await asyncio.wait_for(ok, 3)
    assert p.spotify.connected and seen[-1][0] == "connected"


async def test_pairing_expiry_waits_for_a_login_in_progress(tmp_path: Path) -> None:
    import asyncio

    p, seen, fake = gated_pairing(tmp_path, ttl_s=0.15)
    state = state_of(await p.start())
    reply = asyncio.create_task(http_get(p.port, f"/spotify/callback?code=abc&state={state}"))
    await asyncio.sleep(0.3)  # past the deadline, still exchanging
    assert p.active
    fake.gate.set()
    assert "Pronto" in await asyncio.wait_for(reply, 3)
    await asyncio.sleep(0.2)
    assert p.spotify.connected and [s for s, _ in seen] == ["waiting", "connected"]


async def test_pairing_expired_session_does_not_notify_twice(tmp_path: Path) -> None:
    import asyncio

    p, seen = pairing(tmp_path, FakeSpotify(), ttl_s=0.1)
    await p.start()
    await asyncio.sleep(0.25)
    await p.cancel()  # nothing left to cancel
    assert [s for s, _ in seen] == ["waiting", "expired"]
    assert await port_is_free(p.port)


def test_a_screen_connecting_while_the_qr_code_is_up_gets_it_after_the_snapshot(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """The screen drops its QR code on every (re)connect, since a backend that restarted never
    cancels it (state.ts), and relies on this: one still up comes after the snapshot."""
    from tests.test_api import skip_snapshot

    url = "https://accounts.spotify.com/authorize?state=x"
    with make_client(env="development") as client:
        rt: Any = client.app.state.runtime  # type: ignore[attr-defined]
        monkeypatch.setattr(
            rt.spotify_pairing, "view", lambda: {"active": True, "url": url, "expiresInS": 321}
        )
        with client.websocket_connect("/ws") as ws:
            assert skip_snapshot(ws)["type"] == "state"
            assert ws.receive_json() == {
                "type": "spotify_pairing",
                "status": "waiting",
                "url": url,
                "expiresInS": 321,
            }


async def test_connect_spotify_tool_and_command(tmp_path: Path) -> None:
    p, seen = pairing(tmp_path, FakeSpotify())
    reg = ToolRegistry(default_tools())
    c = ToolContext(
        set_expression=lambda _: None,  # type: ignore[arg-type,return-value]
        device_status=dict,
        timezone="America/Sao_Paulo",
        user_text="BMO, conecta o meu Spotify",
        music=p.spotify,
        music_pairing=p,
    )
    caps = {"music", "music_pairing", "internet"}
    out = await reg.execute("connect_spotify", {}, c, capabilities=caps)
    assert out.ok and out.data["showing_qr_code"] and p.active
    await p.cancel()
    assert "connect_spotify" not in {t.name for t in reg.available({"music", "internet"})}
    for text in (
        "conecta o spotify",
        "BMO, conecta minha conta do Spotify",
        "troca a conta do spotify",
    ):
        call = match_command(text)
        assert call is not None and call.name == "connect_spotify", text


async def test_not_connected_suggests_the_qr_code(tmp_path: Path) -> None:
    from app.assistant.providers.mock import tool_reply
    from app.assistant.types import ToolResult

    sp = service(tmp_path, FakeSpotify(), connected=False)
    reg = ToolRegistry(default_tools())
    out = await reg.execute("play_music", {"query": "x"}, ctx("toca x", sp), capabilities=CAPS)
    assert out.data["error"] == "music_not_connected"
    line = tool_reply(ToolResult(call_id="c", name="play_music", ok=False, data=out.data))
    assert "conecta o Spotify" in line


def test_the_login_is_on_disk_before_it_counts(tmp_path: Path, monkeypatch: Any) -> None:
    """A portable BMO can lose power right after a login: the token file and the rename are
    flushed (fsync of the file, then of the folder), like the game saves."""
    import os

    synced: list[int] = []
    real = os.fsync

    def fsync(fd: int) -> None:
        synced.append(fd)
        real(fd)

    sp = service(tmp_path, FakeSpotify(), connected=True)
    monkeypatch.setattr(os, "fsync", fsync)
    sp._tokens = {**sp._tokens, "access_token": "new"}
    sp._save()
    assert len(synced) == 2  # the file, then its folder
    assert json.loads((tmp_path / "spotify.json").read_text())["access_token"] == "new"
