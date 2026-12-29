"""LocalModelManager: the optional Ollama server and its models (docs/assistant.md §3c).

Ollama is an enhancement, never a dependency: when disabled, nothing here touches the
network; when enabled but not installed, not running, or without models, the status says so
and the router simply does not use it. Models are never downloaded by this app.

Residency: every request passes ``keep_alive`` (default 60 s), so an idle model leaves memory
by itself; ``unload`` drops it at once (``keep_alive: 0``), e.g. when the RPG opens. One
generation at a time (``OLLAMA_MAX_CONCURRENT_REQUESTS``).
"""

from __future__ import annotations

import asyncio
import contextlib
import json
import logging
import time
from collections.abc import AsyncIterator, Callable
from dataclasses import dataclass
from typing import Any

import httpx

from app.assistant.types import ProviderError

log = logging.getLogger(__name__)


@dataclass
class LocalModelOptions:
    """Adjustable at runtime from the dashboard (until restart: ``.env`` is the default)."""

    enabled: bool
    model: str
    context_size: int = 2048
    keep_alive: str = "60s"
    max_tokens: int | None = None  # None: the assistant's BMO_AI_MAX_OUTPUT_TOKENS
    num_thread: int = 0  # 0: Ollama decides
    tools: bool = False


def keep_alive_value(value: str) -> str | int:
    """Ollama accepts durations ("60s") or numbers of seconds (0 = unload, -1 = forever)."""
    if value.lstrip("-").isdigit():
        return int(value)
    return value


class LocalModelManager:
    def __init__(
        self,
        base_url: str,
        options: LocalModelOptions,
        *,
        max_concurrent: int = 1,
        timeout_s: float = 90.0,
        transport: httpx.AsyncBaseTransport | None = None,
        clock: Callable[[], float] = time.monotonic,
    ) -> None:
        self.base_url = base_url.rstrip("/")
        self.options = options
        # OLLAMA_TIMEOUT_S: each request, and a whole answer when this model answers first.
        self.timeout_s = timeout_s
        self._transport = transport
        self._clock = clock
        self._slots = asyncio.Semaphore(max_concurrent)
        self.max_concurrent = max_concurrent
        self._active: dict[int, dict[str, Any]] = {}
        self._tasks: set[asyncio.Task[Any]] = set()
        self._status: dict[str, Any] = {"checked": False, "available": False}
        self._checked_at = 0.0
        self._loop_task: asyncio.Task[None] | None = None

    def _client(self, timeout: float | None = None) -> httpx.AsyncClient:
        return httpx.AsyncClient(
            base_url=self.base_url,
            timeout=httpx.Timeout(timeout or self.timeout_s, connect=3.0),
            transport=self._transport,
        )

    # --- status ---------------------------------------------------------------------------

    @property
    def active_count(self) -> int:
        return len(self._active)

    def cached_status(self) -> dict[str, Any]:
        return {
            **self._status,
            "enabled": self.options.enabled,
            "baseUrl": self.base_url,
            "model": self.options.model,
            "options": {
                "contextSize": self.options.context_size,
                "keepAlive": self.options.keep_alive,
                "maxTokens": self.options.max_tokens,
                "numThread": self.options.num_thread,
                "tools": self.options.tools,
            },
            "active": list(self._active.values()),
            "maxConcurrent": self.max_concurrent,
        }

    @property
    def available(self) -> bool:
        return bool(self.options.enabled and self._status.get("available"))

    def model_installed(self, model: str | None = None) -> bool:
        names = {m["name"] for m in self._status.get("installed", [])}
        return (model or self.options.model) in names

    async def refresh(self) -> dict[str, Any]:
        """Ask Ollama what it has (version, installed models, loaded models)."""
        if not self.options.enabled:
            self._status = {"checked": True, "available": False, "reason": "desligado"}
            return self.cached_status()
        try:
            async with self._client(5.0) as client:
                version = (await client.get("/api/version")).json().get("version")
                tags = (await client.get("/api/tags")).json().get("models", [])
                ps = (await client.get("/api/ps")).json().get("models", [])
        except (httpx.HTTPError, ValueError) as exc:
            self._status = {
                "checked": True,
                "available": False,
                "reason": "Ollama não está rodando ou não está instalado",
                "detail": f"{type(exc).__name__}: {exc}"[:200],
            }
        else:
            installed = [
                {
                    "name": m.get("name"),
                    "sizeMb": round((m.get("size") or 0) / 2**20),
                    "parameters": (m.get("details") or {}).get("parameter_size"),
                    "quantization": (m.get("details") or {}).get("quantization_level"),
                    "family": (m.get("details") or {}).get("family"),
                }
                for m in tags
            ]
            loaded = [
                {
                    "name": m.get("name"),
                    "sizeMb": round((m.get("size") or 0) / 2**20),
                    "vramMb": round((m.get("size_vram") or 0) / 2**20),
                    "expiresAt": m.get("expires_at"),
                    "contextLength": m.get("context_length"),
                }
                for m in ps
            ]
            reason = "ok" if installed else "nenhum modelo baixado (ollama pull …)"
            if installed and not any(m["name"] == self.options.model for m in installed):
                reason = f"o modelo {self.options.model} não está instalado"
            self._status = {
                "checked": True,
                "available": bool(installed),
                "version": version,
                "installed": installed,
                "loaded": loaded,
                "reason": reason,
            }
        self._checked_at = self._clock()
        return self.cached_status()

    def start(self, every_s: float = 30.0) -> None:
        """Keep the status fresh while enabled (cheap local GETs)."""

        async def loop() -> None:
            while True:
                if self.options.enabled:
                    with contextlib.suppress(Exception):
                        await self.refresh()
                await asyncio.sleep(every_s)

        if self._loop_task is None:
            self._loop_task = asyncio.create_task(loop())

    async def stop(self) -> None:
        if self._loop_task is not None:
            self._loop_task.cancel()
            with contextlib.suppress(asyncio.CancelledError):
                await self._loop_task
            self._loop_task = None
        self.cancel()

    # --- lifecycle --------------------------------------------------------------------------

    async def load(self, model: str | None = None) -> dict[str, Any]:
        """Load a model into memory now (no generation)."""
        name = model or self.options.model
        await self._post_chat(
            {"model": name, "messages": [], "keep_alive": keep_alive_value(self.options.keep_alive)}
        )
        return await self.refresh()

    async def unload(self, model: str | None = None) -> dict[str, Any]:
        """Unload one model (or every loaded one) right away."""
        names = [model] if model else [m["name"] for m in self._status.get("loaded", [])]
        for name in names:
            with contextlib.suppress(ProviderError):
                await self._post_chat({"model": name, "messages": [], "keep_alive": 0})
        return await self.refresh()

    async def unload_all_if_loaded(self) -> None:
        if self.options.enabled and self._status.get("loaded"):
            log.info("local models: unloading (resource-intensive mode)")
            await self.unload()

    async def _post_chat(self, body: dict[str, Any]) -> dict[str, Any]:
        if not self.options.enabled:
            raise ProviderError("local_unavailable", "Ollama desligado (OLLAMA_ENABLED=false)")
        try:
            async with self._client() as client:
                resp = await client.post("/api/chat", json={**body, "stream": False})
        except httpx.HTTPError as exc:
            raise ProviderError("local_unavailable", f"Ollama: {type(exc).__name__}") from exc
        if resp.status_code == 404:
            raise ProviderError("not_found", f"modelo {body['model']} não instalado")
        if resp.status_code != 200:
            raise ProviderError("unavailable", f"Ollama HTTP {resp.status_code}: {resp.text[:200]}")
        return resp.json()

    # --- generation -------------------------------------------------------------------------

    def cancel(self) -> int:
        """Cancel every running local generation. Returns how many."""
        n = 0
        for task in list(self._tasks):
            if not task.done():
                task.cancel()
                n += 1
        return n

    async def chat_stream(self, body: dict[str, Any]) -> AsyncIterator[dict[str, Any]]:
        """Stream ``/api/chat`` (NDJSON lines). One at a time: busy -> ``unavailable``."""
        if not self.options.enabled:
            raise ProviderError("local_unavailable", "Ollama desligado (OLLAMA_ENABLED=false)")
        if self._slots.locked():
            raise ProviderError("unavailable", "o modelo local já está gerando outra resposta")
        async with self._slots:
            key = id(body)
            task = asyncio.current_task()
            if task is not None:
                self._tasks.add(task)
            self._active[key] = {"model": body.get("model"), "startedAt": time.time()}
            try:
                async with (
                    self._client() as client,
                    client.stream("POST", "/api/chat", json=body) as resp,
                ):
                    if resp.status_code == 404:
                        raise ProviderError(
                            "not_found",
                            f"modelo {body.get('model')} não instalado (ollama pull …)",
                        )
                    if resp.status_code != 200:
                        text = (await resp.aread()).decode(errors="replace")[:200]
                        raise ProviderError(
                            "unavailable", f"Ollama HTTP {resp.status_code}: {text}"
                        )
                    async for line in resp.aiter_lines():
                        if line.strip():
                            yield json.loads(line)
            except httpx.TimeoutException as exc:
                raise ProviderError("timeout", f"Ollama: {type(exc).__name__}") from exc
            except httpx.HTTPError as exc:
                self._status = {
                    **self._status,
                    "available": False,
                    "reason": "Ollama não respondeu",
                }
                raise ProviderError("local_unavailable", f"Ollama: {type(exc).__name__}") from exc
            except ValueError as exc:
                raise ProviderError("unknown", f"Ollama: resposta inválida ({exc})") from exc
            finally:
                self._active.pop(key, None)
                if task is not None:
                    self._tasks.discard(task)
