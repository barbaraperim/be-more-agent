"""The page a phone opens from BMO's QR code (``/share/{token}``): the shared photos, each one
downloadable. The only routes reachable from the local network (``app/core/lan.py``).

No cookies, no scripts, no external assets; ``no-store`` and ``no-referrer`` so the link does
not linger in caches or leak to other sites. An unknown and an expired link look the same.
"""

from __future__ import annotations

import html
from datetime import datetime
from typing import Annotated
from zoneinfo import ZoneInfo

from fastapi import APIRouter, Path, Request
from fastapi.responses import FileResponse, HTMLResponse

from app.core.runtime import Runtime
from app.photos import Photo, PhotoError
from app.photos.share import TOKEN_PATTERN, Share
from app.photos.store import ID_PATTERN

router = APIRouter(prefix="/share", tags=["share"], include_in_schema=False)

Token = Annotated[str, Path(pattern=TOKEN_PATTERN)]
PhotoId = Annotated[str, Path(pattern=ID_PATTERN.pattern)]

_HEADERS = {
    "Cache-Control": "no-store",
    "Referrer-Policy": "no-referrer",
    "X-Robots-Tag": "noindex, nofollow",
    "X-Content-Type-Options": "nosniff",
}
_CSP = "default-src 'none'; img-src 'self'; style-src 'unsafe-inline'"

_STYLE = """
body{margin:0;background:#3fb6a8;color:#12352f;font:16px/1.4 system-ui,sans-serif;text-align:center}
main{max-width:720px;margin:0 auto;padding:24px 16px}
h1{font-size:22px;margin:8px 0 4px}p{margin:4px 0 16px}
.grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(140px,1fr));gap:12px}
figure{margin:0;background:#fff;padding:8px 8px 10px;border-radius:4px;box-shadow:0 2px 0 #1d6f65}
img{width:100%;display:block}.one img{max-height:70vh;object-fit:contain}
figcaption{font-size:13px;margin-top:6px}
a.btn{display:inline-block;margin-top:6px;padding:6px 12px;background:#12352f;color:#fff;
border-radius:4px;text-decoration:none;font-size:14px}
"""


def _rt(request: Request) -> Runtime:
    return request.app.state.runtime


def _local(photo: Photo, tz: str) -> datetime:
    when = datetime.fromisoformat(photo.created_at.replace("Z", "+00:00"))
    try:
        return when.astimezone(ZoneInfo(tz))
    except (KeyError, ValueError):
        return when


def _page(title: str, body: str, status: int = 200) -> HTMLResponse:
    doc = (
        '<!doctype html><html lang="pt-BR"><head><meta charset="utf-8">'
        '<meta name="viewport" content="width=device-width,initial-scale=1">'
        f'<meta name="robots" content="noindex"><title>{html.escape(title)}</title>'
        f"<style>{_STYLE}</style></head><body><main>{body}</main></body></html>"
    )
    return HTMLResponse(doc, status, headers={**_HEADERS, "Content-Security-Policy": _CSP})


def _expired() -> HTMLResponse:
    return _page(
        "BMO",
        "<h1>Esse QR code expirou</h1><p>Peça outro para o BMO na galeria de fotos.</p>",
        410,
    )


def _share(request: Request, token: str) -> Share | None:
    return _rt(request).shares.get(token)


@router.get("/{token}", response_class=HTMLResponse)
def share_page(request: Request, token: Token) -> HTMLResponse:
    share = _share(request, token)
    if share is None:
        return _expired()
    rt = _rt(request)
    photos: list[Photo] = []
    for pid in share.photo_ids:
        try:
            photos.append(rt.photos.store.get(pid))
        except PhotoError:
            continue  # deleted since the QR code was shown
    if not photos:
        return _expired()
    figures = []
    for p in photos:
        when = _local(p, rt.settings.timezone)
        src = f"/share/{token}/{p.id}"
        thumb = src if len(photos) == 1 else f"{src}/thumb"
        figures.append(
            f'<figure><a href="{src}"><img src="{thumb}" alt="Foto do BMO"></a>'
            f"<figcaption>{when:%d/%m/%Y %H:%M}<br>"
            f'<a class="btn" href="{src}?download=1">Baixar</a></figcaption></figure>'
        )
    n = len(photos)
    intro = "Uma foto do BMO para você!" if n == 1 else f"{n} fotos do BMO para você!"
    layout = "one" if n == 1 else "grid"
    body = (
        f"<h1>{intro}</h1><p>Toque em <b>Baixar</b> para guardar no celular. "
        f"Este link vale só por alguns minutos.</p>"
        f'<div class="{layout}">{"".join(figures)}</div>'
    )
    return _page("Fotos do BMO", body)


def _file(request: Request, token: str, photo_id: str, *, thumb: bool, download: bool):
    share = _share(request, token)
    if share is None or photo_id not in share.photo_ids:
        return _expired()
    rt = _rt(request)
    try:
        path, mime = rt.photos.store.path(photo_id, thumb=thumb)
        photo = rt.photos.store.get(photo_id)
    except PhotoError:
        return _expired()
    if not path.is_file():
        return _expired()
    name = None
    if download:
        ext = "png" if photo.mime == "image/png" else "jpg"
        name = f"BMO-{_local(photo, rt.settings.timezone):%Y-%m-%d-%Hh%M}.{ext}"
    return FileResponse(path, media_type=mime, filename=name, headers=_HEADERS)


@router.get("/{token}/{photo_id}")
def share_photo(request: Request, token: Token, photo_id: PhotoId, download: bool = False):
    return _file(request, token, photo_id, thumb=False, download=download)


@router.get("/{token}/{photo_id}/thumb")
def share_thumb(request: Request, token: Token, photo_id: PhotoId):
    return _file(request, token, photo_id, thumb=True, download=False)
