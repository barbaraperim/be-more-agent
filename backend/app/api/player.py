"""The music mode over REST (``/api/music``; docs/music-mode.md): what is playing, the
buttons, and Spotify's audio focus. Tokens never leave the backend; only the screen on
this machine may call these (``screen_request_problem``)."""

from __future__ import annotations

from typing import Any, Literal

from fastapi import APIRouter, Depends, HTTPException, Request
from pydantic import BaseModel, ConfigDict

from app.core.lan import screen_request_problem
from app.core.runtime import Runtime

router = APIRouter(prefix="/api/music", tags=["music"])


def screen_only(request: Request) -> None:
    problem = screen_request_problem(request.client and tuple(request.client), request.headers)  # type: ignore[arg-type]
    if problem is not None:
        raise HTTPException(status_code=403, detail=problem)


def _rt(request: Request) -> Runtime:
    return request.app.state.runtime


@router.get("/state")
async def music_state(request: Request) -> dict[str, Any]:
    """Polled by the music mode while it is open (never while it is closed)."""
    return await _rt(request).music.state()


class ControlBody(BaseModel):
    model_config = ConfigDict(extra="forbid")
    action: Literal["play_pause", "play", "pause", "next", "previous", "volume_up", "volume_down"]


@router.post("/control", dependencies=[Depends(screen_only)])
async def music_control(request: Request, body: ControlBody) -> dict[str, Any]:
    return await _rt(request).music.control(body.action)


class FocusBody(BaseModel):
    model_config = ConfigDict(extra="forbid")
    state: Literal["active", "ducked", "suspended"]


@router.post("/focus", dependencies=[Depends(screen_only)])
async def music_focus(request: Request, body: FocusBody) -> dict[str, Any]:
    """The screen's audio focus manager: Spotify on BMO ducks or pauses (docs/audio-focus.md)."""
    return await _rt(request).music.set_focus(body.state)
