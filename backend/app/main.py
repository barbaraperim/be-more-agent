import logging
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager

from fastapi import FastAPI

from app.api import (
    ai,
    assistant,
    data,
    game,
    local,
    music,
    network,
    photos,
    player,
    power,
    rest,
    routes,
    share,
    update,
    video,
    volume,
    ws,
)
from app.core.config import Settings, get_settings
from app.core.frontend import FrontendFiles
from app.core.lan import LanGuard
from app.core.production import production_warnings
from app.core.runtime import Runtime

log = logging.getLogger(__name__)


class _PathsWithoutQueries(logging.Filter):
    """uvicorn's access log keeps the path, never the query string: queries can carry what
    she searched for or asked to remember, or a one-time OAuth code (2026-12-28 audit)."""

    def filter(self, record: logging.LogRecord) -> bool:
        args = record.args
        if isinstance(args, tuple) and len(args) >= 3:
            path = args[2]
            if isinstance(path, str) and "?" in path:
                record.args = (*args[:2], path.split("?", 1)[0] + "?…", *args[3:])
        return True


_NO_QUERIES = _PathsWithoutQueries()


def _quiet_personal_logs() -> None:
    # httpx logs every request URL at INFO; a Spotify or YouTube search URL carries the words
    # searched. Its warnings and our own error logs still show failures.
    for name in ("httpx", "httpcore"):
        logging.getLogger(name).setLevel(logging.WARNING)
    logging.getLogger("uvicorn.access").addFilter(_NO_QUERIES)  # idempotent (same instance)


def create_app(settings: Settings | None = None) -> FastAPI:
    settings = settings or get_settings()
    logging.basicConfig(
        level=settings.log_level.upper(), format="%(levelname)s %(name)s: %(message)s"
    )
    _quiet_personal_logs()

    @asynccontextmanager
    async def lifespan(app: FastAPI) -> AsyncIterator[None]:
        runtime = Runtime(settings)
        app.state.runtime = runtime
        runtime.start()
        for warning in production_warnings(settings, hardware_error=runtime.hardware_error):
            log.warning("production: %s", warning)
        try:
            yield
        finally:
            await runtime.stop()

    app = FastAPI(title="BMO backend", lifespan=lifespan)
    app.include_router(routes.router)
    app.include_router(ws.router)
    app.include_router(game.router)
    app.include_router(assistant.router)
    app.include_router(local.router)
    app.include_router(music.router)
    app.include_router(player.router)
    app.include_router(network.router)
    app.include_router(update.router)
    app.include_router(power.router)
    app.include_router(data.router)
    app.include_router(rest.router)
    app.include_router(volume.router)
    app.include_router(photos.router)
    app.include_router(share.router)
    app.include_router(video.router)
    if settings.dev_tools_enabled:
        app.include_router(routes.dev_router)
        app.include_router(assistant.dev_router)
        app.include_router(ai.router)

    # Other machines on the network see only the photo share pages (unless BMO_LAN_ACCESS=all).
    app.add_middleware(LanGuard, mode=settings.lan_access)

    # In production the backend also serves the built screen: one process on the Pi
    # (single-page fallback, cache headers and module types: app/core/frontend.py).
    if settings.frontend_dist.is_dir():
        app.mount("/", FrontendFiles(settings.frontend_dist), name="frontend")

    return app


app = create_app()
