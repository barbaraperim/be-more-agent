"""The video mode's menu over REST (``/api/video``; docs/video-mode.md): a search typed on
BMO's keyboard, her YouTube account (the login and her lists), and the video picked from a
list. Only the screen on this machine may call these (``screen_only``): the YouTube key and
her login stay here, and nothing is logged of what was searched or of her account."""

from __future__ import annotations

from typing import Any, Literal

from fastapi import APIRouter, Depends, HTTPException, Request
from pydantic import BaseModel, ConfigDict, Field

from app.api.player import screen_only
from app.core.runtime import Runtime
from app.video.account import YouTubeAccount
from app.video.youtube import Video, VideoError

router = APIRouter(prefix="/api/video", tags=["video"], dependencies=[Depends(screen_only)])

# What each failure answers; the screen words it (the code is the detail).
_STATUS = {
    "not_found": 404,
    "not_connected": 409,
    "quota_exceeded": 429,
    "not_configured": 503,
    "key_rejected": 503,
    "client_rejected": 503,
    "no_network": 503,
    "unavailable": 503,
}


class SearchBody(BaseModel):
    model_config = ConfigDict(extra="forbid")
    query: str = Field(min_length=1, max_length=100)


class PlayBody(BaseModel):
    model_config = ConfigDict(extra="forbid")
    list: int = Field(ge=1)
    index: int = Field(ge=0, le=49)


class ListBody(BaseModel):
    model_config = ConfigDict(extra="forbid")
    kind: Literal["likes", "playlist", "channel"]
    id: str | None = Field(default=None, max_length=64)


def _rt(request: Request) -> Runtime:
    return request.app.state.runtime


def _account(request: Request) -> YouTubeAccount:
    account = _rt(request).video.account
    if account is None:  # pragma: no cover - the runtime always builds one
        raise HTTPException(status_code=503, detail="not_configured")
    return account


def _fail(err: VideoError) -> HTTPException:
    return HTTPException(status_code=_STATUS.get(err.code, 503), detail=err.code)


def _offered(request: Request, videos: tuple[Video, ...]) -> dict[str, Any]:
    list_id = _rt(request).video.offer(videos)
    return {"list": list_id, "items": [v.view() for v in videos]}


@router.get("/status")
async def video_status(request: Request) -> dict[str, Any]:
    """What the menu offers: the search (the API key) and her account (the login)."""
    video = _rt(request).video
    return {
        "configured": video.configured,
        "account": video.account.view() if video.account is not None else None,
    }


@router.post("/search")
async def video_search(body: SearchBody, request: Request) -> dict[str, Any]:
    query = " ".join(body.query.split())
    if not query:
        raise HTTPException(status_code=422, detail="empty")
    try:
        found = await _rt(request).video.search_typed(query)
    except VideoError as err:
        raise _fail(err) from None
    return {"list": _rt(request).video.found_id, "items": [v.view() for v in found]}


@router.post("/play", status_code=204)
async def video_play(body: PlayBody, request: Request) -> None:
    if not await _rt(request).video.play_found(body.list, body.index):
        raise HTTPException(status_code=409, detail="not_available")


@router.post("/menu", status_code=204)
async def video_menu(request: Request) -> None:
    """B on the player: back to the menu, the list is gone (the screen already shows it)."""
    video = _rt(request).video
    if video.open:
        video.back_to_menu()


# --- her account ------------------------------------------------------------------------------


@router.get("/account")
async def account_status(request: Request) -> dict[str, Any]:
    return _account(request).view()


@router.post("/account/login")
async def account_login(request: Request) -> dict[str, Any]:
    try:
        return await _account(request).start_login()
    except VideoError as err:
        raise _fail(err) from None


@router.post("/account/cancel", status_code=204)
async def account_cancel(request: Request) -> None:
    await _account(request).cancel_login()


@router.post("/account/disconnect", status_code=204)
async def account_disconnect(request: Request) -> None:
    await _account(request).disconnect()


@router.get("/playlists")
async def account_playlists(request: Request) -> dict[str, Any]:
    try:
        found = await _account(request).playlists()
    except VideoError as err:
        raise _fail(err) from None
    return {"items": [p.view() for p in found]}


@router.get("/subscriptions")
async def account_subscriptions(request: Request) -> dict[str, Any]:
    try:
        found = await _account(request).subscriptions()
    except VideoError as err:
        raise _fail(err) from None
    return {"items": [c.view() for c in found]}


@router.post("/list")
async def account_list(body: ListBody, request: Request) -> dict[str, Any]:
    """The videos of her likes, one of her playlists or a channel she follows."""
    account = _account(request)
    try:
        if body.kind == "likes":
            videos = await account.liked()
        elif body.kind == "playlist":
            videos = await account.playlist_videos(body.id or "")
        else:
            videos = await account.channel_videos(body.id or "")
    except VideoError as err:
        raise _fail(err) from None
    return _offered(request, videos)
