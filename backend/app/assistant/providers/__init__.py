"""LLM providers. Pick one with ``BMO_LLM_PROVIDER``; nothing else in the app changes."""

import logging

from app.assistant.providers.base import LLMProvider
from app.assistant.providers.faults import FaultInjectingProvider, UnavailableProvider
from app.assistant.providers.mock import MockLLMProvider
from app.assistant.types import ProviderError
from app.core.config import Settings

log = logging.getLogger(__name__)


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

    raise ValueError(f"unknown LLM provider: {settings.llm_provider}")  # pragma: no cover


__all__ = [
    "FaultInjectingProvider",
    "LLMProvider",
    "MockLLMProvider",
    "UnavailableProvider",
    "create_provider",
]
