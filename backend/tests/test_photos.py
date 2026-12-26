"""The photo album: "BMO, tira uma foto" keeps a photo on the device (docs/photos.md)."""

from __future__ import annotations

import asyncio
import json
import os
import struct
from pathlib import Path
from typing import Any

import pytest
from pydantic import BaseModel

from app.assistant.camera import CameraBroker
from app.assistant.orchestrator import ToolServices
from app.assistant.providers.commands import match_command
from app.assistant.providers.mock import MockLLMProvider
from app.assistant.types import Message, ToolCall
from app.photos import PhotoAlbum, PhotoError, PhotoStore
from app.photos.store import image_size
from app.protocol import CameraCaptureEndedEvent, CameraCaptureEvent, PhotosChangedEvent
from tests.assistant_helpers import finish_speech, make_orchestrator, run_to_completion
from tests.test_api import make_client, skip_snapshot

pytestmark = pytest.mark.anyio


def jpeg(width: int = 640, height: int = 480) -> bytes:
    """The smallest thing our header parser accepts as a JPEG of that size."""
    sof = b"\xff\xc0" + struct.pack(">HBHHB", 11, 8, height, width, 1) + b"\x01\x11\x00"
    return b"\xff\xd8" + b"\xff\xe0" + struct.pack(">H", 4) + b"\x00\x00" + sof + b"\xff\xd9"


def png(width: int = 32, height: int = 16) -> bytes:
    return b"\x89PNG\r\n\x1a\n" + b"\x00\x00\x00\x0dIHDR" + struct.pack(">II", width, height)


class Clock:
    def __init__(self) -> None:
        self.t = 1_798_000_000.0

    def __call__(self) -> float:
        self.t += 1
        return self.t


def make_store(tmp_path: Path, **kw: Any) -> PhotoStore:
    kw.setdefault("min_free_mb", 0)
    return PhotoStore(tmp_path / "photos", clock=Clock(), **kw)


# --- store -------------------------------------------------------------------------------


def test_image_size_reads_jpeg_and_png_headers() -> None:
    assert image_size(jpeg(1280, 960)) == (1280, 960)
    assert image_size(png(32, 16)) == (32, 16)
    assert image_size(b"GIF89a") is None
    assert image_size(b"\xff\xd8\xff\xe0\x00\x10" + b"\x00" * 20) is None  # no frame header


def test_add_list_get_delete(tmp_path: Path) -> None:
    store = make_store(tmp_path)
    a = store.add(jpeg(640, 480), "image/jpeg", thumb=jpeg(192, 144))
    b = store.add(png(), "image/png")
    assert (a.width, a.height, a.thumb, a.mime) == (640, 480, True, "image/jpeg")
    assert a.created_at.endswith("Z") and b.thumb is False
    assert [p.id for p in store.list()] == [b.id, a.id]  # newest first

    path, mime = store.path(a.id, thumb=True)
    assert path.name == f"{a.id}.thumb.jpg" and mime == "image/jpeg"
    path, mime = store.path(b.id, thumb=True)  # no thumbnail: the photo itself
    assert path.name == f"{b.id}.png" and mime == "image/png"

    store.delete(a.id)
    assert [p.id for p in store.list()] == [b.id]
    assert not (store.root / f"{a.id}.jpg").exists()
    assert not (store.root / f"{a.id}.thumb.jpg").exists()
    with pytest.raises(PhotoError) as exc:
        store.delete(a.id)
    assert exc.value.code == "not_found"


def test_survives_a_restart(tmp_path: Path) -> None:
    first = make_store(tmp_path)
    photo = first.add(jpeg(), "image/jpeg")
    again = PhotoStore(first.root)
    assert again.list() == [photo]


def test_refuses_what_is_not_a_photo(tmp_path: Path) -> None:
    store = make_store(tmp_path)
    bad = [(b"hello", "image/jpeg"), (jpeg(), "image/gif"), (jpeg(9000, 10), "image/jpeg")]
    for data, mime in bad:
        with pytest.raises(PhotoError) as exc:
            store.add(data, mime)
        assert exc.value.code == "invalid"
    # A broken thumbnail is dropped, the photo kept.
    assert store.add(jpeg(), "image/jpeg", thumb=b"junk").thumb is False


def test_album_full_and_disk_full(tmp_path: Path) -> None:
    store = make_store(tmp_path, max_photos=2)
    store.add(jpeg(), "image/jpeg")
    store.add(jpeg(), "image/jpeg")
    with pytest.raises(PhotoError) as exc:
        store.add(jpeg(), "image/jpeg")
    assert exc.value.code == "full"

    tiny = make_store(tmp_path / "other", min_free_mb=10**12)
    with pytest.raises(PhotoError) as exc:
        tiny.add(jpeg(), "image/jpeg")
    assert exc.value.code == "disk_full"


def test_index_is_rebuilt_from_the_files(tmp_path: Path) -> None:
    store = make_store(tmp_path)
    kept = store.add(jpeg(800, 600), "image/jpeg", thumb=jpeg(192, 144))
    gone = store.add(jpeg(), "image/jpeg")
    (store.root / f"{gone.id}.jpg").unlink()  # file lost, entry stays
    (store.root / "20261224-101010-abcd.png").write_bytes(png(10, 20))  # orphan, no entry
    (store.root / "index.json").write_text("{ not json", encoding="utf-8")
    (store.root / "notes.txt").write_text("ignored")

    fresh = PhotoStore(store.root)
    photos = {p.id: p for p in fresh.list()}
    assert set(photos) == {kept.id, "20261224-101010-abcd"}
    assert (photos[kept.id].width, photos[kept.id].thumb) == (800, True)
    orphan = photos["20261224-101010-abcd"]
    assert (orphan.width, orphan.height, orphan.created_at) == (10, 20, "2026-12-24T10:10:10Z")
    index = json.loads((store.root / "index.json").read_text())
    assert len(index["photos"]) == 2


def test_stale_index_entry_is_dropped(tmp_path: Path) -> None:
    store = make_store(tmp_path)
    a = store.add(jpeg(), "image/jpeg")
    (store.root / f"{a.id}.jpg").unlink()
    assert PhotoStore(store.root).list() == []


class Cut(Exception):
    """The power drops here."""


@pytest.mark.parametrize("step", ["after_photo_rename", "before_index", "before_trash_empty"])
def test_an_interrupted_delete_never_brings_the_photo_back(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch, step: str
) -> None:
    import os

    from app.photos import store as store_mod

    store = make_store(tmp_path)
    kept = store.add(jpeg(), "image/jpeg")
    gone = store.add(jpeg(800, 600), "image/jpeg", thumb=jpeg(192, 144))

    real_replace = os.replace
    calls = {"n": 0}

    def replace(src: Any, dst: Any) -> None:
        real_replace(src, dst)
        calls["n"] += 1
        if step == "after_photo_rename" and Path(dst).parent.name == store_mod.TRASH:
            raise Cut  # the photo is in .trash, the thumbnail and index untouched

    def save(self: PhotoStore, photos: list[Any]) -> None:
        raise Cut

    def empty(self: PhotoStore) -> None:
        raise Cut

    monkeypatch.setattr(store_mod.os, "replace", replace)
    if step == "before_index":
        monkeypatch.setattr(PhotoStore, "_save", save)
    if step == "before_trash_empty":
        monkeypatch.setattr(PhotoStore, "_empty_trash", empty)
    with pytest.raises(Cut):
        store.delete(gone.id)
    monkeypatch.undo()

    # Reboot: a fresh store reconciles what is on disk.
    fresh = PhotoStore(store.root)
    assert [p.id for p in fresh.list()] == [kept.id]
    leftovers = sorted(f.name for f in store.root.rglob("*") if gone.id in f.name)
    assert leftovers == []
    index = json.loads((store.root / "index.json").read_text())
    assert [p["id"] for p in index["photos"]] == [kept.id]


def test_failed_delete_in_the_same_process_is_consistent(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    store = make_store(tmp_path)
    a = store.add(jpeg(), "image/jpeg")

    def save(self: PhotoStore, photos: list[Any]) -> None:
        raise OSError("disk went read-only")

    monkeypatch.setattr(PhotoStore, "_save", save)
    with pytest.raises(OSError):
        store.delete(a.id)
    monkeypatch.undo()
    assert store.list() == []  # the commit point was passed: gone for good


def test_delete_fsyncs_trash_creation_source_and_destination(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    import app.photos.store as store_mod

    store = PhotoStore(tmp_path / "photos")
    photo = store.add(jpeg(10, 10), "image/jpeg", thumb=jpeg(4, 4))
    events: list[str] = []
    real_replace = os.replace
    monkeypatch.setattr(
        store_mod, "_fsync_dir", lambda p: events.append(f"fsync {Path(p).name}")
    )

    def replace(src: Any, dst: Any) -> None:
        events.append(f"rename {Path(src).name} -> {Path(dst).parent.name}")
        real_replace(src, dst)

    monkeypatch.setattr(store_mod.os, "replace", replace)
    store.delete(photo.id)
    photo_rename = events.index(f"rename {photo.id}.jpg -> .trash")
    assert events[0] == "fsync photos"  # .trash was created: made durable first
    assert events[photo_rename + 1 : photo_rename + 3] == ["fsync photos", "fsync .trash"]


def test_half_written_files_are_removed_on_load(tmp_path: Path) -> None:
    store = PhotoStore(tmp_path / "photos")
    photo = store.add(jpeg(10, 10), "image/jpeg")
    for name in ("20261224-101011-abcd.jpg.tmp", "index.json.tmp", "x.thumb.jpg.tmp"):
        (store.root / name).write_bytes(b"half")
    again = PhotoStore(store.root)
    assert [p.id for p in again.list()] == [photo.id]
    assert sorted(f.name for f in store.root.iterdir()) == [f"{photo.id}.jpg", "index.json"]


def test_orphan_thumbnail_and_trash_are_cleaned(tmp_path: Path) -> None:
    store = make_store(tmp_path)
    a = store.add(jpeg(), "image/jpeg")
    (store.root / "20261224-101010-abcd.thumb.jpg").write_bytes(jpeg(10, 10))
    (store.root / ".trash").mkdir()
    (store.root / ".trash" / "20261224-101011-abcd.jpg").write_bytes(jpeg(10, 10))
    fresh = PhotoStore(store.root)
    assert [p.id for p in fresh.list()] == [a.id]
    assert not (store.root / "20261224-101010-abcd.thumb.jpg").exists()
    assert list((store.root / ".trash").iterdir()) == []


# --- broker and album ----------------------------------------------------------------------


class Screen:
    """A fake screen: uploads a thumbnail (when asked) and the frame."""

    def __init__(self, answer: str = "frame") -> None:
        self.answer = answer
        self.events: list[BaseModel] = []
        self.broker: CameraBroker | None = None

    async def __call__(self, event: BaseModel) -> None:
        self.events.append(event)
        if isinstance(event, CameraCaptureEvent) and self.broker is not None:
            broker, cid = self.broker, event.capture_id
            loop = asyncio.get_running_loop()
            if self.answer == "frame":
                if event.thumb_size:
                    loop.call_soon(broker.deliver_thumb, cid, jpeg(event.thumb_size, 144))
                loop.call_soon(broker.deliver, cid, jpeg(1280, 960), 1280, 960)
            elif self.answer != "silent":
                loop.call_soon(broker.fail, cid, self.answer)


def make_album(tmp_path: Path, answer: str = "frame", **kw: Any) -> tuple[PhotoAlbum, Screen]:
    screen = Screen(answer)
    broker = CameraBroker(screen, screens=lambda: 1)
    screen.broker = broker
    return PhotoAlbum(make_store(tmp_path, **kw), broker, screen), screen


async def test_album_takes_and_keeps_a_photo(tmp_path: Path) -> None:
    album, screen = make_album(tmp_path)
    photo = await album.take()
    assert (photo.width, photo.height, photo.thumb) == (1280, 960, True)
    ask, end, changed = screen.events
    assert isinstance(ask, CameraCaptureEvent)
    assert (ask.purpose, ask.max_size, ask.thumb_size) == ("keep", 1280, 192)
    assert ask.countdown_ms == 3000
    assert isinstance(end, CameraCaptureEndedEvent) and end.reason == "done"
    assert changed == PhotosChangedEvent(action="added", photo_id=photo.id, count=1)

    await album.delete(photo.id)
    assert screen.events[-1] == PhotosChangedEvent(action="deleted", photo_id=photo.id, count=0)


async def test_look_captures_never_ask_for_a_thumbnail(tmp_path: Path) -> None:
    album, screen = make_album(tmp_path)
    await album.camera.capture()
    ask = screen.events[0]
    assert isinstance(ask, CameraCaptureEvent) and (ask.purpose, ask.thumb_size) == ("look", None)
    assert album.store.count() == 0  # looking stores nothing


async def test_full_album_does_not_open_the_camera(tmp_path: Path) -> None:
    album, screen = make_album(tmp_path, max_photos=1)
    await album.take()
    screen.events.clear()
    with pytest.raises(PhotoError):
        await album.take()
    assert screen.events == []


async def test_thumbnail_for_an_unknown_capture_is_refused(tmp_path: Path) -> None:
    album, _ = make_album(tmp_path)
    with pytest.raises(KeyError):
        album.camera.deliver_thumb("abc", jpeg())


# --- tool and local command ----------------------------------------------------------------


@pytest.mark.parametrize(
    "text",
    ["BMO, tira uma foto", "tira uma foto nossa", "bate uma foto por favor", "tira uma selfie"],
)
def test_take_a_photo_is_a_local_command(text: str) -> None:
    call = match_command(text)
    assert call is not None and call.name == "take_photo"


@pytest.mark.parametrize("text", ["o que tem nessa foto?", "gosto de foto antiga"])
def test_other_photo_sentences_are_not_the_command(text: str) -> None:
    call = match_command(text)
    assert call is None or call.name != "take_photo"


def photo_orchestrator(tmp_path: Path, provider: Any, **kw: Any) -> Any:
    album, screen = make_album(tmp_path, **kw)
    orch, rec, device = make_orchestrator(provider)
    orch.services = ToolServices(camera=album.camera, photos=album)
    device.extra_caps = {"photos"}  # no "camera": keeping a photo needs no vision model
    return orch, rec, album


async def test_tira_uma_foto_keeps_it_and_sends_nothing_to_the_model(tmp_path: Path) -> None:
    provider = MockLLMProvider(chunk_delay_s=0)
    orch, rec, album = photo_orchestrator(tmp_path, provider)
    await orch.submit_text("BMO, tira uma foto")
    await run_to_completion(orch)
    assert album.store.count() == 1
    done = rec.of("assistant_tool_completed")[0]
    assert done.name == "take_photo" and done.result["saved"] is True
    assert "Click!" in rec.of("assistant_response_completed")[0].text
    # The model never receives the photo, not even with the tool result.
    assert provider.requests and all(not m.images for r in provider.requests for m in r.messages)


async def test_the_model_cannot_take_a_photo_nobody_asked_for(tmp_path: Path) -> None:
    provider = MockLLMProvider(
        [Message(role="assistant", tool_calls=(ToolCall("c1", "take_photo", {}),)), "Ok!"],
        chunk_delay_s=0,
    )
    orch, rec, album = photo_orchestrator(tmp_path, provider)
    await orch.submit_text("me conta uma piada")
    await run_to_completion(orch)
    assert album.store.count() == 0
    assert rec.of("assistant_tool_failed")[0].result["error"] == "not_requested"


async def test_full_album_is_explained(tmp_path: Path) -> None:
    orch, rec, album = photo_orchestrator(tmp_path, MockLLMProvider(chunk_delay_s=0), max_photos=1)
    album.store.add(jpeg(), "image/jpeg")
    await orch.submit_text("tira uma foto")
    await run_to_completion(orch)
    assert rec.of("assistant_tool_failed")[0].result["error"] == "photos_full"
    assert "cheia" in rec.of("assistant_response_completed")[0].text


# --- API -----------------------------------------------------------------------------------


def _wait(ws: Any, kind: str) -> dict[str, Any]:
    while (event := ws.receive_json())["type"] != kind:
        pass
    return event


def test_gallery_over_http(tmp_path: Path) -> None:
    with (
        make_client(env="development", photos_dir=str(tmp_path), photos_min_free_mb=0) as client,
        client.websocket_connect("/ws") as ws,
    ):
        skip_snapshot(ws)
        assert client.get("/api/photos").json() == {"photos": [], "count": 0, "max": 200}

        res = client.post("/api/assistant/message", json={"text": "BMO, tira uma foto"})
        assert res.status_code == 202
        ask = _wait(ws, "camera_capture")
        assert (ask["purpose"], ask["maxSize"], ask["thumbSize"]) == ("keep", 1280, 192)
        cid = ask["captureId"]
        thumb = client.post(
            f"/api/camera/frames/{cid}/thumb",
            content=jpeg(192, 144),
            headers={"content-type": "image/jpeg"},
        )
        assert thumb.status_code == 204
        ok = client.post(
            f"/api/camera/frames/{cid}?width=1280&height=960",
            content=jpeg(1280, 960),
            headers={"content-type": "image/jpeg"},
        )
        assert ok.status_code == 204
        changed = _wait(ws, "photos_changed")
        assert changed["action"] == "added" and changed["count"] == 1
        pid = changed["photoId"]

        listed = client.get("/api/photos").json()
        assert [p["id"] for p in listed["photos"]] == [pid]
        assert listed["photos"][0]["thumb"] is True
        full = client.get(f"/api/photos/{pid}")
        assert full.status_code == 200 and full.headers["content-type"] == "image/jpeg"
        assert full.content == jpeg(1280, 960)
        assert full.headers["cache-control"] == "no-store"
        assert client.get(f"/api/photos/{pid}/thumb").content == jpeg(192, 144)

        assert client.get("/api/photos/..%2Fetc").status_code in (404, 422)
        assert client.get("/api/photos/20991231-000000-0000").status_code == 404
        assert client.delete(f"/api/photos/{pid}").status_code == 204
        assert _wait(ws, "photos_changed")["action"] == "deleted"
        assert client.delete(f"/api/photos/{pid}").status_code == 404
        assert client.get("/api/photos").json()["count"] == 0


def test_capture_without_a_screen_is_refused(tmp_path: Path) -> None:
    with make_client(env="development", photos_dir=str(tmp_path)) as client:
        res = client.post("/api/photos/capture")
        assert res.status_code == 503 and res.json()["detail"] == "no_screen"


# --- sending to a phone (QR code) ------------------------------------------------------------


def test_share_tokens_expire_and_cap() -> None:
    from app.photos.share import PhotoShares

    now = [1000.0]
    shares = PhotoShares(ttl_s=60, max_active=2, clock=lambda: now[0])
    a = shares.create(("x",))
    assert len(a.token) >= 16 and shares.get(a.token) == a
    now[0] += 61
    assert shares.get(a.token) is None
    b, c, d = (shares.create(("y",)) for _ in range(3))
    assert shares.get(b.token) is None  # the oldest went first
    assert shares.get(c.token) and shares.get(d.token)
    shares.revoke_all()
    assert shares.get(d.token) is None


def _take(client: Any, ws: Any, size: tuple[int, int] = (1280, 960)) -> str:
    client.post("/api/assistant/message", json={"text": "tira uma foto"})
    cid = _wait(ws, "camera_capture")["captureId"]
    client.post(
        f"/api/camera/frames/{cid}?width={size[0]}&height={size[1]}",
        content=jpeg(*size),
        headers={"content-type": "image/jpeg"},
    )
    pid = _wait(ws, "photos_changed")["photoId"]
    _wait(ws, "assistant_response_completed")
    return pid


def test_share_link_for_a_phone(tmp_path: Path) -> None:
    with (
        make_client(
            env="development",
            photos_dir=str(tmp_path),
            photos_min_free_mb=0,
            photos_share_base_url="http://bmo.local:8000/",
        ) as client,
        client.websocket_connect("/ws") as ws,
    ):
        skip_snapshot(ws)
        assert client.post("/api/photos/share", json={}).status_code == 409  # empty album
        first = _take(client, ws, (640, 480))
        second = _take(client, ws)

        one = client.post("/api/photos/share", json={"photoId": first}).json()
        assert one["url"].startswith("http://bmo.local:8000/share/")
        assert (one["photos"], one["reachable"], one["ttlSeconds"]) == (1, True, 300)
        path = one["url"].removeprefix("http://bmo.local:8000")

        page = client.get(path)
        assert page.status_code == 200 and "Uma foto do BMO" in page.text
        assert page.headers["cache-control"] == "no-store"
        assert "default-src 'none'" in page.headers["content-security-policy"]
        assert second not in page.text  # only what was shared
        got = client.get(f"{path}/{first}?download=1")
        assert got.content == jpeg(640, 480)
        assert 'filename="BMO-20' in got.headers["content-disposition"]
        assert client.get(f"{path}/{second}").status_code == 410

        every = client.post("/api/photos/share", json={"photoId": None}).json()
        assert every["photos"] == 2
        assert "2 fotos" in client.get(every["url"].removeprefix("http://bmo.local:8000")).text

        assert (
            client.post("/api/photos/share", json={"photoId": "20991231-000000-0000"}).status_code
            == 404
        )
        assert client.delete("/api/photos/share").status_code == 204
        gone = client.get(path)
        assert gone.status_code == 410 and "expirou" in gone.text
        assert client.get("/share/not-a-real-token-at-all").status_code == 410


def test_share_says_when_a_phone_cannot_reach_bmo(tmp_path: Path) -> None:
    with make_client(env="development", photos_dir=str(tmp_path), photos_min_free_mb=0) as client:
        client.app.state.runtime.photos.store.add(jpeg(), "image/jpeg")  # type: ignore[attr-defined]
        res = client.post("/api/photos/share", json={}).json()
        assert res["reachable"] is False  # BMO_HOST=127.0.0.1
        assert res["problem"] == "loopback_only" and res["url"] is None
        # No token was created for a link nobody could open.
        assert client.app.state.runtime.shares._shares == {}  # type: ignore[attr-defined]


def test_share_reachability_is_checked_for_real() -> None:
    from app.photos.share import reachability

    lan = lambda _h: "192.168.0.20"  # noqa: E731
    assert reachability("127.0.0.1", 8000, address=lan)[1] == "loopback_only"
    assert reachability("0.0.0.0", 8000, address=lambda _h: "127.0.0.1")[1] == "no_network"
    assert (
        reachability("0.0.0.0", 8000, address=lan, check=lambda a, p: False)[1] == "not_listening"
    )
    assert reachability("0.0.0.0", 8000, address=lan, check=lambda a, p: True) == (
        "http://192.168.0.20:8000",
        None,
    )
    # A configured name is trusted (mDNS): no probe.
    assert reachability("0.0.0.0", 8000, base_url="http://bmo.local:8000/") == (
        "http://bmo.local:8000",
        None,
    )


def test_the_network_sees_only_share_pages(tmp_path: Path) -> None:
    from fastapi.testclient import TestClient
    from starlette.websockets import WebSocketDisconnect

    from app.core.lan import is_local
    from app.main import create_app

    assert is_local(("127.0.0.1", 1)) and is_local(("::1", 1)) and is_local(("::ffff:127.0.0.1", 1))
    assert not is_local(("192.168.0.20", 1))

    def phone(**kw: Any) -> TestClient:
        from app.core.config import Settings

        settings = Settings(  # type: ignore[call-arg]
            _env_file=None,
            frontend_dist="/nonexistent",
            llm_provider="mock",
            assistant_data_dir=str(tmp_path / "a"),
            photos_dir=str(tmp_path / "p"),
            **kw,
        )
        return TestClient(create_app(settings), client=("192.168.0.20", 50000))

    with phone() as client:
        assert client.get("/api/photos").status_code == 403
        assert client.get("/api/health").status_code == 403
        assert client.post("/api/photos/share", json={}).status_code == 403
        assert client.get("/").status_code == 403
        assert client.get("/share/not-a-real-token-at-all").status_code == 410
        with pytest.raises(WebSocketDisconnect), client.websocket_connect("/ws"):
            pass
    with phone(lan_access="all") as client:
        assert client.get("/api/health").status_code == 200


# --- the gallery mode -------------------------------------------------------------------------


@pytest.mark.parametrize(
    "text",
    ["BMO, mostra as fotos", "abre a galeria", "quero ver as fotos", "mostra as nossas fotos"],
)
def test_show_the_photos_is_a_local_command(text: str) -> None:
    call = match_command(text)
    assert call is not None and call.name == "open_photos"


async def test_open_photos_after_the_answer(tmp_path: Path) -> None:
    orch, rec, album = photo_orchestrator(tmp_path, MockLLMProvider(chunk_delay_s=0))
    opened: list[bool] = []

    async def show() -> None:
        opened.append(True)

    album.show = show
    rid = await orch.submit_text("BMO, mostra as fotos")
    await run_to_completion(orch)
    assert rec.of("assistant_tool_completed")[0].name == "open_photos"
    assert "nenhuma foto" in rec.of("assistant_response_completed")[0].text
    assert opened == []  # BMO is still saying it
    await finish_speech(orch, rid)
    assert opened == [True]


def test_gallery_mode_over_the_websocket(tmp_path: Path) -> None:
    with (
        make_client(env="development", photos_dir=str(tmp_path)) as client,
        client.websocket_connect("/ws") as ws,
    ):
        skip_snapshot(ws)
        ws.send_json({"type": "button", "button": "down", "action": "press"})
        assert _wait(ws, "app_mode")["mode"] == "photos"
        # The gallery owns the buttons: the triangle does not open the adventure.
        ws.send_json({"type": "button", "button": "select", "action": "press"})
        ws.send_json({"type": "photos_closed"})
        assert _wait(ws, "app_mode")["mode"] == "companion"
        runtime = client.app.state.runtime  # type: ignore[attr-defined]
        assert runtime.controller.state.game_id is None
        assert "photos" in runtime.device.capabilities()


def test_photos_capability_needs_no_vision_provider(tmp_path: Path) -> None:
    with (
        make_client(env="development", photos_dir=str(tmp_path)) as client,
        client.websocket_connect("/ws") as ws,
    ):
        skip_snapshot(ws)
        runtime = client.app.state.runtime  # type: ignore[attr-defined]
        runtime.provider.can_see = lambda: False
        caps = runtime.device.capabilities()
        assert "photos" in caps and "camera" not in caps
