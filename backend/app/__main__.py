"""Production entry point: ``python -m app``."""

import uvicorn

from app.core.config import get_settings

# On stop or restart, open requests get this long to finish. Without a limit, one client
# that stopped reading (Chromium pauses a song or a video it has buffered enough of) keeps
# the old process alive until systemd kills it (TimeoutStopSec): a slow restart.
GRACEFUL_SHUTDOWN_S = 5

if __name__ == "__main__":
    settings = get_settings()
    uvicorn.run(
        "app.main:app",
        host=settings.host,
        port=settings.port,
        log_level=settings.log_level,
        timeout_graceful_shutdown=GRACEFUL_SHUTDOWN_S,
    )
