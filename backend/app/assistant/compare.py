"""Provider comparison for the development dashboard (docs/assistant.md §9).

The same prompt, BMO personality and tool list go to each chosen provider, one after the
other, with no fallback. Tools are offered but never executed (only reported), and the
conversation history is not used or changed. Local-only mode and the budgets still apply.
"""

from __future__ import annotations

import time
from typing import Any

from app.assistant.context import AppContext, ContextBuilder, ConversationHistory
from app.assistant.orchestrator import strip_emoji
from app.assistant.providers.router import AIProviderRouter
from app.assistant.resources import ResourceMonitor
from app.assistant.types import Completed, Message, ProviderError, RouteHints, TextDelta, ToolSpec


async def compare(
    router: AIProviderRouter,
    context: ContextBuilder,
    *,
    prompt: str,
    providers: list[str],
    tools: list[ToolSpec],
    capabilities: tuple[str, ...],
    now: Any,
    monitor: ResourceMonitor,
) -> list[dict[str, Any]]:
    results: list[dict[str, Any]] = []
    for name in providers:
        request = context.build(
            user=Message(role="user", text=prompt),
            history=ConversationHistory(0),
            tools=tools,
            app=AppContext(game_open=False, capabilities=capabilities),
            now=now,
        )
        request.hints = RouteHints(user_text=prompt, force_provider=name)
        rss_before = monitor.memory().get("processMb")
        start = time.monotonic()
        first: float | None = None
        text: list[str] = []
        row: dict[str, Any] = {"provider": name, "ok": False}
        try:
            async for event in router.stream(request):
                if isinstance(event, TextDelta):
                    first = first or time.monotonic()
                    text.append(event.text)
                elif isinstance(event, Completed):
                    call = router.calls[-1] if router.calls else {}
                    row.update(
                        ok=True,
                        text=strip_emoji("".join(text) or event.message.text).strip(),
                        toolCalls=[
                            {"name": c.name, "arguments": c.arguments}
                            for c in event.message.tool_calls
                        ],
                        model=call.get("model"),
                        inputTokens=event.usage.input_tokens,
                        outputTokens=event.usage.output_tokens,
                        tokensPerSecond=call.get("tokensPerSecond"),
                    )
        except ProviderError as err:
            row.update(error=err.kind, detail=err.detail[:300])
        end = time.monotonic()
        row["ttftMs"] = int((first - start) * 1000) if first else None
        row["totalMs"] = int((end - start) * 1000)
        rss_after = monitor.memory().get("processMb")
        row["backendMemoryDeltaMb"] = (
            rss_after - rss_before if rss_after is not None and rss_before is not None else None
        )
        if name == "ollama" and router.local is not None:
            await router.local.refresh()
            loaded = router.local.cached_status().get("loaded") or []
            row["localModelMemoryMb"] = sum(m.get("sizeMb") or 0 for m in loaded) or None
        results.append(row)
    return results
