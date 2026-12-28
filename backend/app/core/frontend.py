"""The built screen (``frontend/dist``), served by the backend in production: one process on
the Pi, no Vite at runtime.

- **Single-page app.** A path that is not a file answers ``index.html``, so a reload never
  shows a 404. Not for the API, the WebSocket or the photo share pages, and not for a path
  with a file extension: a missing ``.wasm`` or ``.onnx`` stays a 404, never HTML.
- **Caching.** Vite's hashed bundles (``assets/<name>-<hash>.<ext>``, directly in
  ``assets/``) never change, so the kiosk keeps them for a year. Everything else
  (``index.html``, the game's files copied from ``public/``, the voice models, the
  manifest) is revalidated on every load: a cheap 304 thanks to the ETag. Without it,
  Chromium's heuristic cache could keep an old ``index.html`` after an update, pointing at
  bundles that no longer exist (a blank screen).
- **Types.** ``.wasm`` and ``.mjs`` are registered here (onnxruntime-web loads both, and a
  module served as ``text/plain`` is refused), whatever the system's ``mime.types`` says.
"""

from __future__ import annotations

import mimetypes
import re
from os import PathLike

from starlette.exceptions import HTTPException
from starlette.responses import Response
from starlette.staticfiles import StaticFiles
from starlette.types import Scope

mimetypes.add_type("application/wasm", ".wasm")
mimetypes.add_type("text/javascript", ".mjs")

# Vite names its output assets/<name>-<8-character hash>.<ext>, directly in assets/. The
# game's own files live in subfolders of assets/ (copied from public/, never hashed).
HASHED = re.compile(r"^assets/[^/]+-[A-Za-z0-9_-]{8}\.[A-Za-z0-9]+$")
IMMUTABLE = "public, max-age=31536000, immutable"
REVALIDATE = "no-cache"
# Never answered with index.html: these belong to the backend.
BACKEND_PATHS = ("api", "ws", "share")


def is_app_route(path: str) -> bool:
    """A path the screen's index.html should answer (``path`` as StaticFiles sees it)."""
    first = path.split("/", 1)[0]
    last = path.rsplit("/", 1)[-1]
    return first not in BACKEND_PATHS and "." not in last


def cache_control(path: str) -> str:
    return IMMUTABLE if HASHED.match(path) else REVALIDATE


class FrontendFiles(StaticFiles):
    def __init__(self, directory: str | PathLike[str]) -> None:
        super().__init__(directory=directory, html=True)

    async def get_response(self, path: str, scope: Scope) -> Response:
        try:
            response = await super().get_response(path, scope)
        except HTTPException as exc:
            if exc.status_code != 404 or not is_app_route(path):
                raise
            path = "index.html"
            response = await super().get_response(path, scope)
        response.headers["Cache-Control"] = cache_control(path)
        return response
