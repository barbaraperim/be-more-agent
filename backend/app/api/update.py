"""Updates from GitHub on BMO's own screen (``/api/update``; docs/updates.md).

Only BMO's screen may call these (``screen_only``). ``start`` installs only the version the
last check found, and only on the device; it answers at once and the screen follows the
progress through ``GET``.
"""

from __future__ import annotations

from typing import Any

from fastapi import APIRouter, Depends, Request
from pydantic import BaseModel, ConfigDict, Field

from app.api.player import screen_only
from app.core.runtime import Runtime

router = APIRouter(prefix="/api/update", tags=["update"], dependencies=[Depends(screen_only)])


def _rt(request: Request) -> Runtime:
    return request.app.state.runtime


@router.get("")
async def update_status(request: Request) -> dict[str, Any]:
    return _rt(request).updates.status()


@router.post("/check")
async def update_check(request: Request) -> dict[str, Any]:
    return await _rt(request).updates.check()


@router.post("/dismiss")
async def update_dismiss(request: Request) -> dict[str, Any]:
    updates = _rt(request).updates
    updates.dismiss()
    return updates.status()


class StartBody(BaseModel):
    model_config = ConfigDict(extra="forbid")
    commit: str = Field(min_length=40, max_length=40, pattern=r"^[0-9a-f]{40}$")


@router.post("/start")
async def update_start(request: Request, body: StartBody) -> dict[str, Any]:
    return await _rt(request).updates.start(body.commit)
