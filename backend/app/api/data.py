"""BMO's data from its own screen: backups and storage (``/api/data``; docs/backup.md).

Only BMO's own screen may call these (``screen_only``: loopback, the ``X-BMO-Local`` header,
no foreign Origin). No endpoint returns a backup's contents or lets one be downloaded: a
backup holds photos and memories, and goes only to the microSD or a USB drive plugged into
BMO. Destinations and backups are named by id, never by a path from the request.
"""

from __future__ import annotations

import asyncio
from typing import Any

from fastapi import APIRouter, Depends, Request
from pydantic import BaseModel, ConfigDict, Field

from app.api.player import screen_only
from app.backup.service import BackupService

router = APIRouter(prefix="/api/data", tags=["data"], dependencies=[Depends(screen_only)])


def _svc(request: Request) -> BackupService:
    return request.app.state.runtime.backups


@router.get("/status")
async def data_status(request: Request) -> dict[str, Any]:
    return _svc(request).status()


@router.get("/storage")
async def data_storage(request: Request) -> dict[str, Any]:
    svc = _svc(request)
    storage = await asyncio.to_thread(svc.storage)
    return {
        **storage,
        "destinations": [d.json() for d in svc.all_destinations()],
        "backupList": await asyncio.to_thread(svc.list_backups),
    }


class CreateBody(BaseModel):
    model_config = ConfigDict(extra="forbid")
    destination: str = Field(min_length=1, max_length=80)


@router.post("/backup")
async def data_backup(request: Request, body: CreateBody) -> dict[str, Any]:
    return await _svc(request).create(body.destination)


class PrepareBody(BaseModel):
    model_config = ConfigDict(extra="forbid")
    backup: str = Field(min_length=1, max_length=200)


@router.post("/restore/prepare")
async def data_restore_prepare(request: Request, body: PrepareBody) -> dict[str, Any]:
    return await _svc(request).prepare(body.backup)


@router.post("/restore/cancel")
async def data_restore_cancel(request: Request) -> dict[str, bool]:
    _svc(request).cancel()
    return {"ok": True}


class ConfirmBody(BaseModel):
    model_config = ConfigDict(extra="forbid")
    token: str = Field(min_length=1, max_length=64)


@router.post("/restore/confirm")
async def data_restore_confirm(request: Request, body: ConfirmBody) -> dict[str, Any]:
    return await _svc(request).confirm(body.token)
