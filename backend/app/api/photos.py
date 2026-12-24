"""BMO's photo album over REST (``/api/photos``): the gallery lists, shows, takes and deletes
photos. Local only: no model is involved and nothing leaves the device. See docs/photos.md."""

from __future__ import annotations

import asyncio
from typing import Annotated, Any

from fastapi import APIRouter, HTTPException, Path, Request
from fastapi.responses import FileResponse
from pydantic import BaseModel, ConfigDict, Field
from pydantic.alias_generators import to_camel

from app.assistant.camera import CameraError
from app.core.runtime import Runtime
from app.photos import PhotoAlbum, PhotoError
from app.photos.share import reachability
from app.photos.store import ID_PATTERN

router = APIRouter(prefix="/api/photos", tags=["photos"])

PhotoId = Annotated[str, Path(pattern=ID_PATTERN.pattern)]
# Personal photos: never kept in a browser cache, so a deleted photo is really gone from
# what this app controls (copies already downloaded to a phone are out of its reach).
_CACHE = {"Cache-Control": "no-store", "X-Content-Type-Options": "nosniff"}


def _album(request: Request) -> PhotoAlbum:
    runtime: Runtime = request.app.state.runtime
    return runtime.photos


@router.get("")
def list_photos(request: Request) -> dict[str, Any]:
    store = _album(request).store
    photos = [p.to_json() for p in store.list()]
    return {"photos": photos, "count": len(photos), "max": store.max_photos}


@router.post("/capture", status_code=201)
async def take_photo(request: Request) -> dict[str, Any]:
    """Take one photo now (the gallery's triangle): countdown on the screen, then saved."""
    try:
        photo = await _album(request).take()
    except PhotoError as exc:
        raise HTTPException(status_code=409, detail=exc.code) from exc
    except CameraError as exc:
        status = 409 if exc.code == "busy" else 503
        raise HTTPException(status_code=status, detail=exc.code) from exc
    return photo.to_json()


class ShareBody(BaseModel):
    model_config = ConfigDict(alias_generator=to_camel, populate_by_name=True, extra="forbid")
    # One photo (the one open in the gallery), or None for the whole album.
    photo_id: Annotated[str, Field(pattern=ID_PATTERN.pattern)] | None = None


@router.post("/share", status_code=201)
async def share_photos(request: Request, body: ShareBody) -> dict[str, Any]:
    """A short-lived link for a phone on the same network; the screen shows it as a QR code."""
    runtime: Runtime = request.app.state.runtime
    store, settings = runtime.photos.store, runtime.settings
    if body.photo_id is not None:
        try:
            ids: tuple[str, ...] = (store.get(body.photo_id).id,)
        except PhotoError as exc:
            raise HTTPException(status_code=404, detail="no such photo") from exc
    else:
        ids = tuple(p.id for p in store.list())
        if not ids:
            raise HTTPException(status_code=409, detail="empty")
    # Checked for real: the address on the QR code must answer, or the screen says why.
    base, problem = await asyncio.to_thread(
        reachability,
        settings.host,
        settings.port,
        base_url=settings.photos_share_base_url,
        check=runtime.share_probe,
    )
    if problem is not None:
        return {
            "url": None,
            "expiresAt": 0,
            "ttlSeconds": settings.photos_share_ttl_s,
            "photos": len(ids),
            "reachable": False,
            "problem": problem,
        }
    share = runtime.shares.create(ids)
    return {
        "url": f"{base}/share/{share.token}",
        "expiresAt": int(share.expires_at),
        "ttlSeconds": settings.photos_share_ttl_s,
        "photos": len(ids),
        "reachable": True,
        "problem": None,
    }


@router.delete("/share", status_code=204)
def revoke_shares(request: Request) -> None:
    """Close every open link now (the QR code was dismissed)."""
    request.app.state.runtime.shares.revoke_all()


def _file(request: Request, photo_id: str, *, thumb: bool) -> FileResponse:
    try:
        path, mime = _album(request).store.path(photo_id, thumb=thumb)
    except PhotoError as exc:
        raise HTTPException(status_code=404, detail="no such photo") from exc
    if not path.is_file():
        raise HTTPException(status_code=404, detail="no such photo")
    return FileResponse(path, media_type=mime, headers=_CACHE)


@router.get("/{photo_id}")
def photo_file(request: Request, photo_id: PhotoId) -> FileResponse:
    return _file(request, photo_id, thumb=False)


@router.get("/{photo_id}/thumb")
def photo_thumb(request: Request, photo_id: PhotoId) -> FileResponse:
    return _file(request, photo_id, thumb=True)


@router.delete("/{photo_id}", status_code=204)
async def delete_photo(request: Request, photo_id: PhotoId) -> None:
    try:
        await _album(request).delete(photo_id)
    except PhotoError as exc:
        raise HTTPException(status_code=404, detail="no such photo") from exc
