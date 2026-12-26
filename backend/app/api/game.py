"""Local save API for Be More Affection (``/api/game``).

Works offline and without the AI assistant: it only touches files under ``save_dir``. Sync
handlers on purpose: FastAPI runs them in a worker thread, so fsync never blocks the event loop.
"""

import contextlib
from typing import Any

from fastapi import APIRouter, HTTPException, Request
from pydantic import BaseModel, Field

from app.saves import SaveConflictError, SaveFileStore, SaveValidationError

router = APIRouter(prefix="/api/game", tags=["game"])


def _store(request: Request) -> SaveFileStore:
    return request.app.state.runtime.saves


class WriteBody(BaseModel):
    save: dict[str, Any]
    reason: str = Field(default="autosave", max_length=40)
    backup: bool = False
    force: bool = False
    # The adventure's read-only projection for BMO's assistant (docs/adventure.md).
    summary: Any = None


class SourceBody(BaseModel):
    source: str = Field(max_length=16)


class SettingsBody(BaseModel):
    settings: dict[str, Any]


def _bad(exc: SaveValidationError) -> HTTPException:
    return HTTPException(status_code=422, detail=str(exc))


@router.get("/saves")
def list_saves(request: Request) -> dict[str, object]:
    return {"slots": _store(request).list_slots()}


@router.get("/saves/{slot}")
def load_save(request: Request, slot: str) -> dict[str, object]:
    try:
        return {"candidates": _store(request).load(slot)}
    except SaveValidationError as exc:
        raise _bad(exc) from exc


@router.put("/saves/{slot}")
def write_save(request: Request, slot: str, body: WriteBody) -> dict[str, object]:
    try:
        result = _store(request).write(
            slot, body.save, reason=body.reason, backup=body.backup, force=body.force
        )
    except SaveConflictError as exc:
        raise HTTPException(status_code=409, detail=str(exc)) from exc
    except SaveValidationError as exc:
        raise _bad(exc) from exc
    # The save is what matters; the projection comes again with the next one.
    with contextlib.suppress(OSError):
        request.app.state.runtime.adventure.store(slot, body.save, body.summary)
    return result


@router.post("/saves/{slot}/quarantine")
def quarantine_save(request: Request, slot: str, body: SourceBody) -> dict[str, object]:
    try:
        return {"moved": _store(request).quarantine(slot, body.source)}
    except SaveValidationError as exc:
        raise _bad(exc) from exc


@router.post("/saves/{slot}/restore")
def restore_backup(request: Request, slot: str, body: SourceBody) -> dict[str, object]:
    try:
        return _store(request).restore(slot, body.source)
    except SaveValidationError as exc:
        raise _bad(exc) from exc


@router.get("/settings")
def load_settings(request: Request) -> dict[str, object]:
    return {"settings": _store(request).load_settings()}


@router.put("/settings")
def write_settings(request: Request, body: SettingsBody) -> dict[str, str]:
    try:
        _store(request).write_settings(body.settings)
    except SaveValidationError as exc:
        raise _bad(exc) from exc
    return {"status": "ok"}
