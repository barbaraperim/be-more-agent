"""Application settings, read from environment variables (prefix ``BMO_``) and ``.env``."""

from functools import lru_cache
from pathlib import Path
from typing import Literal

from pydantic import AliasChoices, Field, SecretStr, model_validator
from pydantic_settings import BaseSettings, SettingsConfigDict

REPO_ROOT = Path(__file__).resolve().parents[3]


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_prefix="BMO_",
        env_file=REPO_ROOT / ".env",
        extra="ignore",
    )

    env: Literal["development", "production"] = "development"
    host: str = "127.0.0.1"
    port: int = 8000
    log_level: str = "info"

    # Which hardware adapter to use. Only "mock" exists for now; "gpio" comes later.
    hardware: Literal["mock"] = "mock"

    # Be More Affection saves and game settings (JSON files, atomic writes, backups).
    # Never inside the repository's tracked files: data/ is git-ignored.
    save_dir: Path = REPO_ROOT / "data" / "game"

    # Built frontend served by the backend in production (single process on the Pi).
    frontend_dist: Path = REPO_ROOT / "frontend" / "dist"

    # --- Assistant (docs/assistant.md) -------------------------------------------------
    # "browser": development computer (browser mic/camera). "device": Raspberry Pi.
    device_mode: Literal["browser", "device"] = "browser"
    # "gemini" needs GEMINI_API_KEY; without it the backend still starts (BMO says it is
    # offline). "mock" is offline and deterministic (development and tests).
    llm_provider: Literal["gemini", "mock"] = "gemini"
    gemini_api_key: SecretStr | None = Field(
        default=None, validation_alias=AliasChoices("BMO_GEMINI_API_KEY", "GEMINI_API_KEY")
    )
    gemini_model: str = Field(default="gemini-3.5-flash-lite", min_length=1, max_length=100)
    personality_file: Path = (
        Path(__file__).resolve().parents[1] / "assistant" / "personality" / "bmo.pt-BR.md"
    )
    timezone: str = "America/Sao_Paulo"
    # Local policy, NOT a claim about the provider's free-tier quota.
    ai_daily_request_limit: int = Field(default=30, ge=0)
    allow_paid_ai_usage: bool = False
    ai_min_interval_ms: int = Field(default=1000, ge=0)
    ai_timeout_s: float = Field(default=20.0, gt=0)
    ai_max_retries: int = Field(default=2, ge=0, le=5)
    ai_retry_base_s: float = Field(default=1.0, ge=0)
    ai_max_output_tokens: int = Field(default=400, ge=16, le=8192)
    ai_context_token_budget: int = Field(default=2000, ge=200)
    ai_history_turns: int = Field(default=8, ge=0, le=50)
    ai_max_model_iterations: int = Field(default=3, ge=1, le=6)
    ai_max_tool_calls: int = Field(default=4, ge=0, le=10)
    # --- Memory, alarms (milestone 3) ---
    # Long-term memory: only what the user explicitly asks BMO to keep (assistant.db).
    assistant_memory_enabled: bool = True
    # How long an alarm or timer rings before stopping by itself.
    alarm_ring_seconds: float = Field(default=120.0, ge=5, le=1800)
    # --- Camera (milestone 4) ---
    # One photo when the person asks ("o que é isso?"); never video, never saved to disk.
    camera_enabled: bool = True
    # Longest side of the frame sent to the AI provider (resized on the screen).
    camera_max_size: int = Field(default=768, ge=128, le=2048)
    # The visible countdown before the photo, so the person sees what BMO will look at.
    camera_countdown_ms: int = Field(default=2000, ge=0, le=5000)

    # --- Voice (milestone 2) ---
    # browser: the screen transcribes (Web Speech API; Chrome uses Google's servers), and
    #          the backend (Gemini, if a key exists) only for browsers without it.
    # gemini:  the screen records the push-to-talk clip; Gemini transcribes it (cloud).
    # mock:    deterministic transcription (silence -> "", anything else -> mock_transcript).
    stt_provider: Literal["browser", "gemini", "mock"] = "browser"
    stt_gemini_model: str | None = None  # defaults to gemini_model
    stt_language: str = Field(default="pt-BR", pattern=r"^[a-z]{2}(-[A-Z]{2})?$")
    stt_max_seconds: float = Field(default=15.0, gt=1, le=60)
    mock_transcript: str = Field(default="Oi, BMO! Que horas são?", min_length=1, max_length=200)
    # Where BMO's voice comes from (the screen in Browser Mode): browser speechSynthesis,
    # "text" (no audio: the answer stays on screen for a reading time), or "mock".
    tts_provider: Literal["browser", "text", "mock"] = "browser"

    # Never leave BMO "speaking" longer than this if the screen never reports the end.
    speech_safety_timeout_s: float = Field(default=45.0, gt=0)
    assistant_data_dir: Path = REPO_ROOT / "data" / "assistant"

    @model_validator(mode="after")
    def _check_budget(self) -> "Settings":
        if self.ai_daily_request_limit == 0 and not self.allow_paid_ai_usage:
            raise ValueError(
                "BMO_AI_DAILY_REQUEST_LIMIT=0 means unlimited AI requests; that needs "
                "BMO_ALLOW_PAID_AI_USAGE=true (explicit opt-in)."
            )
        return self

    @property
    def dev_tools_enabled(self) -> bool:
        return self.env == "development"


@lru_cache
def get_settings() -> Settings:
    return Settings()
