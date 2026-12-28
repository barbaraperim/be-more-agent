"""Spotify connection (docs/spotify.md): log in once from a browser on the device itself.

The callback has to reach this backend at the registered redirect URI (127.0.0.1), so the
login runs in a browser on the same machine (or through an SSH tunnel to the Pi).
"""

from html import escape

from fastapi import APIRouter, Depends, HTTPException, Request
from fastapi.responses import HTMLResponse, RedirectResponse

from app.api.player import screen_only
from app.assistant.spotify import SpotifyError
from app.core.runtime import Runtime

router = APIRouter(prefix="/api/spotify", tags=["music"])


def _rt(request: Request) -> Runtime:
    return request.app.state.runtime


def _page(title: str, text: str) -> HTMLResponse:
    body = (
        "<!doctype html><meta charset=utf-8><title>BMO + Spotify</title>"
        "<body style='font-family:sans-serif;background:#7fd1b9;color:#1d3b33;"
        "display:grid;place-items:center;height:100vh;margin:0'>"
        f"<div style='text-align:center'><h1>{escape(title)}</h1><p>{escape(text)}</p></div>"
    )
    return HTMLResponse(body)


@router.get("/status")
async def spotify_status(request: Request) -> dict[str, object]:
    rt = _rt(request)
    return {**rt.spotify.status(), "pairing": rt.spotify_pairing.available}


@router.get("/player-token", dependencies=[Depends(screen_only)])
async def spotify_player_token(request: Request) -> dict[str, object]:
    """The access token for the Web Playback SDK on BMO's own screen (never the refresh
    token). 409 ``not_connected`` / ``needs_reconnect`` (a login without ``streaming``)."""
    spotify = _rt(request).spotify
    if not spotify.connected:
        raise HTTPException(status_code=409, detail="not_connected")
    try:
        return await spotify.player_token()
    except SpotifyError as exc:
        status = 409 if exc.code in ("not_connected", "needs_reconnect") else 503
        raise HTTPException(status_code=status, detail=exc.code) from exc


@router.get("/login")
async def spotify_login(request: Request) -> RedirectResponse:
    try:
        return RedirectResponse(_rt(request).spotify.login_url())
    except SpotifyError as exc:
        raise HTTPException(status_code=409, detail="set SPOTIFY_CLIENT_ID first") from exc


@router.get("/callback", response_class=HTMLResponse)
async def spotify_callback(
    request: Request, code: str | None = None, state: str = "", error: str | None = None
) -> HTMLResponse:
    if error or not code:
        return _page("Não conectou", f"O Spotify respondeu: {error or 'sem código'}.")
    try:
        await _rt(request).spotify.finish_login(code, state)
    except SpotifyError as exc:
        return _page("Não conectou", f"Deu erro no login ({exc.code}). Tente de novo.")
    return _page("Spotify conectado!", "BMO já pode tocar música. Pode fechar esta aba.")


@router.post("/pair")
async def spotify_pair(request: Request) -> dict[str, object]:
    """Show the QR code on BMO's screen (login from a phone on the same Wi-Fi)."""
    pairing = _rt(request).spotify_pairing
    if not pairing.available:
        raise HTTPException(status_code=409, detail="set SPOTIFY_CLIENT_ID and SPOTIFY_RELAY_URI")
    try:
        return await pairing.start()
    except SpotifyError as exc:
        raise HTTPException(status_code=503, detail=exc.code) from exc


@router.post("/pair/cancel", status_code=204)
async def spotify_pair_cancel(request: Request) -> None:
    await _rt(request).spotify_pairing.cancel()


@router.post("/disconnect", status_code=204)
async def spotify_disconnect(request: Request) -> None:
    _rt(request).spotify.disconnect()
