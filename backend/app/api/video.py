"""The video mode's menu over REST (``/api/video``; docs/video-mode.md): a search typed on
BMO's keyboard and the video picked from its results. Only the screen on this machine may
call these (``screen_only``): the YouTube key stays here, and nothing is logged of what was
searched."""

from __future__ import annotations

from typing import Any

from fastapi import APIRouter, Depends, HTTPException, Request
from pydantic import BaseModel, ConfigDict, Field

from app.api.player import screen_only
from app.core.runtime import Runtime
from app.video.youtube import VideoError

router = APIRouter(prefix="/api/video", tags=["video"], dependencies=[Depends(screen_only)])

# What each failure answers; the screen words it (the code is the detail).
_STATUS = {
    "not_found": 404,
    "quota_exceeded": 429,
    "not_configured": 503,
    "key_rejected": 503,
    "no_network": 503,
    "unavailable": 503,
}


class SearchBody(BaseModel):
    model_config = ConfigDict(extra="forbid")
    query: str = Field(min_length=1, max_length=100)


class PlayBody(BaseModel):
    model_config = ConfigDict(extra="forbid")
    index: int = Field(ge=0, le=9)


def _rt(request: Request) -> Runtime:
    return request.app.state.runtime


@router.get("/status")
async def video_status(request: Request) -> dict[str, Any]:
    return {"configured": _rt(request).video.configured}


@router.post("/search")
async def video_search(body: SearchBody, request: Request) -> dict[str, Any]:
    query = " ".join(body.query.split())
    if not query:
        raise HTTPException(status_code=422, detail="empty")
    try:
        found = await _rt(request).video.search_typed(query)
    except VideoError as err:
        raise HTTPException(status_code=_STATUS.get(err.code, 503), detail=err.code) from None
    return {"items": [v.view() for v in found]}


@router.post("/play", status_code=204)
async def video_play(body: PlayBody, request: Request) -> None:
    if not await _rt(request).video.play_found(body.index):
        raise HTTPException(status_code=409, detail="not_available")


@router.post("/menu", status_code=204)
async def video_menu(request: Request) -> None:
    """B on the player: back to the menu, the list is gone (the screen already shows it)."""
    video = _rt(request).video
    if video.open:
        video.back_to_menu()
