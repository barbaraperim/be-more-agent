"""The LAN guard lets the network reach only the photo share pages (app/core/lan.py)."""

from __future__ import annotations

from pathlib import Path
from typing import Any

from fastapi.testclient import TestClient

from app.core.lan import SHARE_PATH, is_share_path
from app.photos.share import TOKEN_PATTERN
from app.photos.store import ID_PATTERN

TOKEN = "AbCdEfGhIjKlMnOpQrStUv"  # secrets.token_urlsafe(16): 22 characters
PHOTO = "20261228-171653-ab12"


def test_share_path_matches_only_the_share_routes() -> None:
    for ok in (
        f"/share/{TOKEN}",
        f"/share/{TOKEN}/",
        f"/share/{TOKEN}/{PHOTO}",
        f"/share/{TOKEN}/{PHOTO}/thumb",
    ):
        assert is_share_path(ok), ok
    for bad in (
        "/",
        "/share/",
        "/share/short",
        f"/share/{TOKEN}/../../assets/index.js",
        "/share/a/../../",
        f"/share/{TOKEN}/{PHOTO}/../../../personal/music/x.mp3",
        f"/share/{TOKEN}/{PHOTO}/thumb/x",
        f"/share/{TOKEN}/not-a-photo-id",
        f"/share/{TOKEN}.js",
        f"/api/share/{TOKEN}",
        f"/share/{TOKEN}%2f..",
    ):
        assert not is_share_path(bad), bad


def test_share_path_follows_the_token_and_photo_id_formats() -> None:
    """If the share token or the photo id format changes, the guard must change too."""
    token = TOKEN_PATTERN.removeprefix("^").removesuffix("$")
    photo = ID_PATTERN.pattern.removeprefix("^").removesuffix("$")
    assert token in SHARE_PATH.pattern
    assert photo in SHARE_PATH.pattern


def test_the_network_cannot_walk_out_of_share_into_the_screen_files(tmp_path: Path) -> None:
    """Seen in the 2026-12-28 audit: '/share/a/../../' served the screen and personal/ media."""
    from app.core.config import Settings
    from app.main import create_app

    dist = tmp_path / "dist"
    (dist / "assets").mkdir(parents=True)
    (dist / "personal" / "music").mkdir(parents=True)
    (dist / "index.html").write_text("<!doctype html><title>BMO</title>")
    (dist / "assets" / "index-abc.js").write_text("console.log('bundle')")
    (dist / "personal" / "music" / "song.mp3").write_bytes(b"ID3")

    def client(**kw: Any) -> TestClient:
        settings = Settings(  # type: ignore[call-arg]
            _env_file=None,
            frontend_dist=str(dist),
            llm_provider="mock",
            assistant_data_dir=str(tmp_path / "a"),
            photos_dir=str(tmp_path / "p"),
            **kw,
        )
        return TestClient(create_app(settings), client=("192.168.0.20", 50000))

    with client() as phone:
        for path in (
            "/",
            "/assets/index-abc.js",
            "/share/a/%2e%2e/%2e%2e/",
            "/share/a/%2e%2e/%2e%2e/assets/index-abc.js",
            "/share/a/%2e%2e/%2e%2e/personal/music/song.mp3",
            f"/share/{TOKEN}/%2e%2e/%2e%2e/index.html",
        ):
            response = phone.get(path)
            assert response.status_code == 403, (path, response.status_code)
            assert b"bundle" not in response.content and b"ID3" not in response.content
        # The share routes themselves still answer (an unknown token is "expired", 410).
        assert phone.get(f"/share/{TOKEN}").status_code == 410

    # On the device itself the screen is served as before.
    local = TestClient(client().app, client=("127.0.0.1", 50000))
    with local:
        assert local.get("/assets/index-abc.js").status_code == 200
