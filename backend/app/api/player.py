"""The music mode over REST (``/api/music``; docs/music-mode.md): what is playing, the
buttons, and the reports of the screen's Spotify player. No tokens here; only the screen on
this machine may take actions (``screen_request_problem``)."""

from __future__ import annotations

from typing import Any, Literal

from fastapi import APIRouter, Depends, HTTPException, Request
from pydantic import BaseModel, ConfigDict, Field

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


class ItemBody(BaseModel):
    model_config = ConfigDict(extra="forbid")
    name: str | None = Field(default=None, max_length=300)
    by: str | None = Field(default=None, max_length=300)
    album: str | None = Field(default=None, max_length=300)
    image: str | None = Field(default=None, max_length=1000)
    duration_ms: int = Field(default=0, ge=0, alias="durationMs")
    progress_ms: int = Field(default=0, ge=0, alias="progressMs")
    uri: str | None = Field(default=None, max_length=200)


class PlaybackBody(BaseModel):
    model_config = ConfigDict(extra="forbid")
    playing: bool
    loading: bool = False
    volume: int | None = Field(default=None, ge=0, le=100)
    item: ItemBody | None = None


class FocusBody(BaseModel):
    model_config = ConfigDict(extra="forbid")
    state: Literal["active", "ducked", "suspended"]
    paused_by_focus: bool = Field(default=False, alias="pausedByFocus")
    ducked: bool = False


class ReceiverBody(BaseModel):
    """The screen's Spotify player (features/music/webPlayer.ts)."""

    model_config = ConfigDict(extra="forbid")
    device_id: str | None = Field(default=None, max_length=100, alias="deviceId")
    playback: PlaybackBody | None = None
    focus: FocusBody | None = None


@router.post("/receiver", dependencies=[Depends(screen_only)])
async def music_receiver(request: Request, body: ReceiverBody) -> dict[str, Any]:
    """Ready, gone, what it plays and its audio focus; answers what the person asked for
    meanwhile, so focus never undoes it (docs/audio-focus.md)."""
    playback = body.playback.model_dump(by_alias=True) if body.playback else None
    focus = body.focus.model_dump(by_alias=True) if body.focus else None
    return _rt(request).music.report(body.device_id, playback, focus)
