"""LLM providers behind one interface, and the router that picks among them per request
(docs/assistant.md §3). Nothing else in the app knows which provider answers."""

import logging
from collections.abc import Callable
from pathlib import Path

from app.assistant.local_models import LocalModelManager
from app.assistant.providers.base import LLMProvider
from app.assistant.providers.commands import LocalCommandProvider
from app.assistant.providers.faults import FaultInjectingProvider, UnavailableProvider
from app.assistant.providers.mock import MockLLMProvider
from app.assistant.providers.ollama import OllamaProvider
from app.assistant.providers.router import AIProviderRouter, RouteEntry, RoutingPreferences
from app.assistant.resources import ResourcePolicy
from app.assistant.simulation import Simulation
from app.assistant.types import ProviderError
from app.assistant.usage import AIUsageManager
from app.core.config import Settings

log = logging.getLogger(__name__)


def _key(secret: object) -> str:
    value = secret.get_secret_value() if secret is not None else ""  # type: ignore[attr-defined]
    return str(value or "")


def create_groq(settings: Settings, *, reasoning: bool = False) -> LLMProvider:
    name = "groq_reasoning" if reasoning else "groq"
    model = settings.groq_reasoning_model if reasoning else settings.groq_model
    key = _key(settings.groq_api_key)
    if not key:
        return UnavailableProvider(name, model, "GROQ_API_KEY não configurada.")
    if reasoning and not model:
        return UnavailableProvider(name, None, "GROQ_REASONING_MODEL vazio.")
    from app.assistant.providers.groq import GroqProvider

    return GroqProvider(
        key,
        model,
        base_url=settings.groq_base_url,
        timeout_s=settings.ai_timeout_s,
        reasoning_effort="medium" if reasoning else settings.groq_reasoning_effort,
        label=name,
    )


def create_gemini(settings: Settings) -> LLMProvider:
    key = _key(settings.gemini_api_key)
    if not key:
        return UnavailableProvider(
            "gemini", settings.gemini_model, "GEMINI_API_KEY não configurada."
        )
    try:
        from app.assistant.providers.gemini import GeminiProvider

        return GeminiProvider(key, settings.gemini_model, timeout_s=settings.ai_timeout_s)
    except ProviderError as exc:
        log.warning("assistant: gemini unavailable: %s", exc.detail)
        return UnavailableProvider("gemini", settings.gemini_model, exc.detail)


def build_router(
    settings: Settings,
    simulation: Callable[[], Simulation],
    *,
    local: LocalModelManager,
    policy: ResourcePolicy | None,
    usage_dir: Path | None,
    timezone: str,
) -> AIProviderRouter:
    """Every provider the settings allow, wrapped for fault simulation, behind the router.
    Providers without a key are present but unusable (the router skips them)."""
    prefs = RoutingPreferences(
        primary=settings.llm_provider,
        secondary=""
        if settings.secondary_llm_provider == "none"
        else settings.secondary_llm_provider,
        vision="" if settings.vision_provider == "none" else settings.vision_provider,
        reasoning=None
        if settings.reasoning_provider == "none"
        else (
            "groq_reasoning"
            if settings.reasoning_provider == "groq"
            else settings.reasoning_provider
        ),
        auto_routing=settings.auto_routing,
        local_only=settings.local_only_mode,
        local_commands=settings.local_commands,
    )

    def usage(name: str, limit: int) -> AIUsageManager:
        return AIUsageManager(
            usage_dir / f"usage-{name}.json" if usage_dir else None,
            daily_limit=limit,
            min_interval_ms=0,
            timezone=timezone,
        )

    groq_usage = usage("groq", settings.groq_daily_request_limit)

    def faulty(name: str, inner: LLMProvider, needs_internet: bool = True) -> LLMProvider:
        return FaultInjectingProvider(
            inner,
            simulation,
            name=name,
            primary=lambda: prefs.primary,
            needs_internet=needs_internet,
        )

    entries = {
        "groq": RouteEntry(faulty("groq", create_groq(settings)), True, True, groq_usage),
        "groq_reasoning": RouteEntry(
            faulty("groq_reasoning", create_groq(settings, reasoning=True)), True, True, groq_usage
        ),
        "gemini": RouteEntry(
            faulty("gemini", create_gemini(settings)),
            True,
            True,
            usage("gemini", settings.gemini_daily_request_limit),
        ),
        "ollama": RouteEntry(faulty("ollama", OllamaProvider(local), False), False, False),
        "mock": RouteEntry(faulty("mock", MockLLMProvider()), False, True),
        "commands": RouteEntry(LocalCommandProvider(), False, False),
    }
    return AIProviderRouter(entries, prefs, simulation=simulation, policy=policy, local=local)


def create_provider(settings: Settings) -> LLMProvider:
    """Build the configured provider. Never raises: a misconfigured provider becomes an
    ``UnavailableProvider`` so the device still starts (and BMO says it is offline)."""
    if settings.llm_provider == "mock":
        return MockLLMProvider()

    if settings.llm_provider == "gemini":
        if settings.gemini_api_key is None or not settings.gemini_api_key.get_secret_value():
            reason = (
                "GEMINI_API_KEY não configurada. Coloque a chave no .env ou use "
                "BMO_LLM_PROVIDER=mock."
            )
            log.warning("assistant: %s", reason)
            return UnavailableProvider("gemini", settings.gemini_model, reason)
        try:
            from app.assistant.providers.gemini import GeminiProvider

            return GeminiProvider(
                settings.gemini_api_key.get_secret_value(),
                settings.gemini_model,
                timeout_s=settings.ai_timeout_s,
            )
        except ProviderError as exc:
            log.warning("assistant: gemini unavailable: %s", exc.detail)
            return UnavailableProvider("gemini", settings.gemini_model, exc.detail)

    if settings.llm_provider == "groq":
        return create_groq(settings)
    raise ValueError(f"no standalone provider for {settings.llm_provider}")  # pragma: no cover


__all__ = [
    "AIProviderRouter",
    "FaultInjectingProvider",
    "LLMProvider",
    "MockLLMProvider",
    "UnavailableProvider",
    "build_router",
    "create_provider",
]
