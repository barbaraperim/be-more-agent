"""Assistant memory and camera frames over REST (``/api/memory``, ``/api/camera``).

The dashboard (and later a settings screen) uses these; the assistant uses the same services
through its tools. Everything is local: no model involved, works offline.
"""

from __future__ import annotations

from typing import Annotated, Any, Literal

from fastapi import APIRouter, HTTPException, Query, Request
from pydantic import BaseModel, ConfigDict, Field
from pydantic.alias_generators import to_camel

from app.assistant.camera import MAX_FRAME_BYTES, MAX_THUMB_BYTES
from app.assistant.memory import MAX_CONTENT, MemoryCategory, MemoryFull, MemoryStore
from app.core.runtime import Runtime
from app.protocol import MemoryChangedEvent

router = APIRouter(prefix="/api", tags=["local"])


def _rt(request: Request) -> Runtime:
    return request.app.state.runtime


class _Body(BaseModel):
    model_config = ConfigDict(alias_generator=to_camel, populate_by_name=True, extra="forbid")


# --- Memory ------------------------------------------------------------------------------


def _memory(request: Request) -> MemoryStore:
    store = _rt(request).memory
    if store is None:
        raise HTTPException(status_code=404, detail="assistant memory is disabled")
    return store


class MemoryBody(_Body):
    content: Annotated[str, Field(min_length=1, max_length=MAX_CONTENT)]
    category: MemoryCategory = "outro"


class MemoryPatch(_Body):
    content: Annotated[str | None, Field(min_length=1, max_length=MAX_CONTENT)] = None
    category: MemoryCategory | None = None


async def _changed(request: Request, action: str, memory_id: str | None) -> None:
    await _rt(request).emit(MemoryChangedEvent(action=action, memory_id=memory_id))  # type: ignore[arg-type]


@router.get("/memory")
async def list_memory(request: Request, q: str | None = None) -> dict[str, Any]:
    store = _memory(request)
    items = store.search(q, 50) if q else store.list(limit=500)
    return {"memories": items, "total": store.count()}


@router.post("/memory", status_code=201)
async def add_memory(request: Request, body: MemoryBody) -> dict[str, Any]:
    try:
        m = _memory(request).add(body.content, body.category, source="dashboard")
    except MemoryFull as exc:
        raise HTTPException(status_code=409, detail="memory is full") from exc
    except ValueError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc
    await _changed(request, "created", m["id"])
    return m


@router.patch("/memory/{memory_id}")
async def edit_memory(request: Request, memory_id: str, body: MemoryPatch) -> dict[str, Any]:
    try:
        m = _memory(request).update(memory_id, content=body.content, category=body.category)
    except ValueError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc
    if m is None:
        raise HTTPException(status_code=404, detail="no memory with this id")
    await _changed(request, "updated", memory_id)
    return m


@router.delete("/memory/{memory_id}")
async def delete_memory(request: Request, memory_id: str) -> dict[str, bool]:
    if not _memory(request).delete(memory_id):
        raise HTTPException(status_code=404, detail="no memory with this id")
    await _changed(request, "deleted", memory_id)
    return {"deleted": True}


@router.delete("/memory")
async def clear_memory(request: Request) -> dict[str, int]:
    """Forget everything (the dashboard asks for confirmation first)."""
    n = _memory(request).clear()
    await _changed(request, "cleared", None)
    return {"deleted": n}


# --- Camera (milestone 4) ----------------------------------------------------------------

CaptureIdPath = Annotated[str, Field(pattern=r"^[0-9a-f]{1,32}$")]


class CameraFailureBody(_Body):
    reason: Literal["denied", "missing", "busy", "insecure", "unsupported", "failed"]


@router.post("/camera/frames/{capture_id}", status_code=204)
async def camera_frame(
    request: Request,
    capture_id: CaptureIdPath,
    width: Annotated[int, Query(gt=0, le=4096)],
    height: Annotated[int, Query(gt=0, le=4096)],
) -> None:
    """The one frame BMO asked for (``image/jpeg`` or ``image/png``). Kept in memory for
    that request only; never written to disk."""
    camera = _rt(request).camera
    if capture_id not in camera.pending:
        raise HTTPException(status_code=404, detail="no capture waiting for this id")
    ctype = request.headers.get("content-type", "").split(";")[0].strip()
    if ctype not in ("image/jpeg", "image/png"):
        raise HTTPException(status_code=415, detail="send image/jpeg or image/png")
    data = bytearray()
    async for chunk in request.stream():
        data += chunk
        if len(data) > MAX_FRAME_BYTES:
            raise HTTPException(status_code=413, detail="image too large")
    try:
        camera.deliver(capture_id, bytes(data), width, height)
    except KeyError as exc:
        raise HTTPException(status_code=404, detail="no capture waiting for this id") from exc
    except ValueError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc


@router.post("/camera/frames/{capture_id}/thumb", status_code=204)
async def camera_thumb(request: Request, capture_id: CaptureIdPath) -> None:
    """The gallery thumbnail of a ``keep`` capture (``image/jpeg``), sent before the frame."""
    camera = _rt(request).camera
    if capture_id not in camera.pending:
        raise HTTPException(status_code=404, detail="no capture waiting for this id")
    if request.headers.get("content-type", "").split(";")[0].strip() != "image/jpeg":
        raise HTTPException(status_code=415, detail="send image/jpeg")
    data = bytearray()
    async for chunk in request.stream():
        data += chunk
        if len(data) > MAX_THUMB_BYTES:
            raise HTTPException(status_code=413, detail="thumbnail too large")
    try:
        camera.deliver_thumb(capture_id, bytes(data))
    except KeyError as exc:
        raise HTTPException(status_code=404, detail="no capture waiting for this id") from exc
    except ValueError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc


@router.post("/camera/frames/{capture_id}/error", status_code=204)
async def camera_failure(
    request: Request, capture_id: CaptureIdPath, body: CameraFailureBody
) -> None:
    try:
        _rt(request).camera.fail(capture_id, body.reason)
    except KeyError as exc:
        raise HTTPException(status_code=404, detail="no capture waiting for this id") from exc
