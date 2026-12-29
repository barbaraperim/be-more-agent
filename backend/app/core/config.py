"""Application settings, read from environment variables (prefix ``BMO_``) and ``.env``."""

from functools import lru_cache
from pathlib import Path
from typing import Any, Literal

from pydantic import AliasChoices, Field, SecretStr, field_validator, model_validator
from pydantic_settings import BaseSettings, SettingsConfigDict

REPO_ROOT = Path(__file__).resolve().parents[3]

LLMName = Literal["groq", "gemini", "ollama", "mock"]


def _alias(name: str) -> AliasChoices:
    """Accept ``BMO_<NAME>`` and the bare ``<NAME>`` (docs/assistant.md §3 uses both)."""
    return AliasChoices(f"BMO_{name}", name)


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_prefix="BMO_",
        env_file=REPO_ROOT / ".env",
        extra="ignore",
        populate_by_name=True,
    )

    env: Literal["development", "production"] = "development"
    host: str = "127.0.0.1"
    port: int = 8000
    log_level: str = "info"

    # Which hardware adapter to use: "mock" (no GPIO, dev API presses) or "gpio" (the Pi's
    # buttons through gpiozero; docs/raspberry-pi.md).
    hardware: Literal["mock", "gpio"] = "mock"
    # BCM pin of each physical button (wired to ground; internal pull-up).
    gpio_pins: str = "up=17,down=27,left=22,right=23,red=24,green=25,triangle=5"
    gpio_bounce_ms: int = Field(default=30, ge=0, le=500)

    # Be More Affection saves and game settings (JSON files, atomic writes, backups).
    # Never inside the repository's tracked files: data/ is git-ignored.
    save_dir: Path = REPO_ROOT / "data" / "game"

    # Built frontend served by the backend in production (single process on the Pi).
    frontend_dist: Path = REPO_ROOT / "frontend" / "dist"

    # --- Assistant (docs/assistant.md) -------------------------------------------------
    # "browser": development computer (browser mic/camera). "device": Raspberry Pi.
    device_mode: Literal["browser", "device"] = "browser"
    # --- AI providers and routing (docs/assistant.md §3) ---
    # Ordinary conversation goes to the primary provider; the secondary takes over when it
    # is unavailable or rate-limited; images go to the vision provider; offline or in
    # local-only mode, Ollama (if enabled). A provider without a key is simply skipped, so
    # the backend always starts. "mock" makes everything offline and deterministic.
    llm_provider: LLMName = Field(
        default="groq",
        validation_alias=AliasChoices(
            "BMO_PRIMARY_LLM_PROVIDER", "PRIMARY_LLM_PROVIDER", "BMO_LLM_PROVIDER"
        ),
    )
    secondary_llm_provider: LLMName | Literal["none"] = Field(
        default="gemini", validation_alias=_alias("SECONDARY_LLM_PROVIDER")
    )
    vision_provider: Literal["gemini", "groq", "ollama", "none"] = Field(
        default="gemini", validation_alias=_alias("VISION_PROVIDER")
    )
    # Long or "explain step by step" questions may go to a stronger model (empty: never).
    reasoning_provider: Literal["groq", "gemini", "none"] = Field(
        default="groq", validation_alias=_alias("REASONING_PROVIDER")
    )
    # Choose the provider per request (off: always the primary, fallback still applies).
    auto_routing: bool = Field(default=True, validation_alias=_alias("AUTO_ROUTING"))
    # Simple device commands ("que horas são", "vai dormir") are handled by a
    # deterministic local router, without any model.
    local_commands: bool = Field(default=True, validation_alias=_alias("LOCAL_COMMANDS"))
    # Nothing leaves the device: no cloud LLM, speech, or vision. Never overridden silently.
    local_only_mode: bool = Field(default=False, validation_alias=_alias("LOCAL_ONLY_MODE"))

    groq_api_key: SecretStr | None = Field(default=None, validation_alias=_alias("GROQ_API_KEY"))
    groq_base_url: str = Field(
        default="https://api.groq.com/openai/v1", validation_alias=_alias("GROQ_BASE_URL")
    )
    groq_model: str = Field(
        default="openai/gpt-oss-20b",
        min_length=1,
        max_length=100,
        validation_alias=_alias("GROQ_MODEL"),
    )
    groq_reasoning_model: str = Field(
        default="openai/gpt-oss-120b",
        max_length=100,
        validation_alias=_alias("GROQ_REASONING_MODEL"),
    )
    # gpt-oss models think before answering; "low" keeps conversation fast.
    groq_reasoning_effort: Literal["low", "medium", "high", "none"] = Field(
        default="low", validation_alias=_alias("GROQ_REASONING_EFFORT")
    )
    groq_daily_request_limit: int = Field(
        # Groq's free plan: 100 requests a day for gpt-oss-20b; 90 leaves a margin.
        default=90,
        ge=0,
        validation_alias=_alias("GROQ_DAILY_REQUEST_LIMIT"),
    )

    gemini_api_key: SecretStr | None = Field(
        default=None, validation_alias=_alias("GEMINI_API_KEY")
    )
    gemini_model: str = Field(
        default="gemini-3.5-flash-lite",
        min_length=1,
        max_length=100,
        validation_alias=_alias("GEMINI_MODEL"),
    )
    gemini_daily_request_limit: int = Field(
        default=50, ge=0, validation_alias=_alias("GEMINI_DAILY_REQUEST_LIMIT")
    )

    # --- Web search (the web_search tool; docs/assistant.md §3e) ---
    # "tavily" with a key: BMO may look up current facts (weather, news, schedules). Only
    # the search words leave the device. Off in local-only mode and without internet.
    # (Groq's browser search and Gemini's Google Search were tried: see §3e.)
    web_search_provider: Literal["tavily", "none"] = Field(
        default="tavily", validation_alias=_alias("WEB_SEARCH_PROVIDER")
    )
    tavily_api_key: SecretStr | None = Field(
        default=None, validation_alias=_alias("TAVILY_API_KEY")
    )
    tavily_base_url: str = Field(
        default="https://api.tavily.com", validation_alias=_alias("TAVILY_BASE_URL")
    )
    # Past this, BMO gives up and answers with what it knows (saying it could not check).
    web_search_timeout_s: float = Field(
        default=5.0, gt=0, le=15, validation_alias=_alias("WEB_SEARCH_TIMEOUT_S")
    )
    web_search_max_results: int = Field(
        default=3, ge=1, le=8, validation_alias=_alias("WEB_SEARCH_MAX_RESULTS")
    )
    # The same question within this many seconds reuses the last results (0: no cache).
    web_search_cache_s: int = Field(
        default=300, ge=0, le=86400, validation_alias=_alias("WEB_SEARCH_CACHE_S")
    )
    # Tavily's free plan has 1,000 searches a month: about 30 a day (0: no searches).
    web_search_daily_limit: int = Field(
        default=30, ge=0, validation_alias=_alias("WEB_SEARCH_DAILY_LIMIT")
    )

    # Optional local model server. The app works the same without it.
    ollama_enabled: bool = Field(default=False, validation_alias=_alias("OLLAMA_ENABLED"))
    ollama_base_url: str = Field(
        default="http://127.0.0.1:11434", validation_alias=_alias("OLLAMA_BASE_URL")
    )
    ollama_model: str = Field(
        default="qwen2.5:1.5b", max_length=100, validation_alias=_alias("OLLAMA_MODEL")
    )
    ollama_context_size: int = Field(
        default=2048, ge=256, le=32768, validation_alias=_alias("OLLAMA_CONTEXT_SIZE")
    )
    # How long a model stays in memory after a request ("60s", "5m", "0" = unload at once).
    ollama_keep_alive: str = Field(
        default="60s",
        pattern=r"^(-1|0|\d+(\.\d+)?(ms|s|m|h)?)$",
        validation_alias=_alias("OLLAMA_KEEP_ALIVE"),
    )
    ollama_max_concurrent_requests: int = Field(
        default=1, ge=1, le=4, validation_alias=_alias("OLLAMA_MAX_CONCURRENT_REQUESTS")
    )
    ollama_num_thread: int = Field(
        default=0, ge=0, le=64, validation_alias=_alias("OLLAMA_NUM_THREAD")
    )
    # Small models are unreliable with tools: device commands use the local router instead.
    ollama_tools: bool = Field(default=False, validation_alias=_alias("OLLAMA_TOOLS"))
    ollama_timeout_s: float = Field(default=90.0, gt=0, validation_alias=_alias("OLLAMA_TIMEOUT_S"))
    # Unload local models when the RPG opens (the game gets the memory and the CPU).
    ollama_unload_in_game: bool = Field(
        default=True, validation_alias=_alias("OLLAMA_UNLOAD_IN_GAME")
    )

    # Resource policy for local inference (initial guesses, not measured Pi targets).
    local_min_free_memory_mb: int = Field(
        default=1200, ge=0, validation_alias=_alias("LOCAL_MIN_FREE_MEMORY_MB")
    )
    local_max_cpu_temp_c: float = Field(
        default=80.0, gt=0, validation_alias=_alias("LOCAL_MAX_CPU_TEMP_C")
    )
    local_max_cpu_percent: float = Field(
        default=95.0, gt=0, le=100, validation_alias=_alias("LOCAL_MAX_CPU_PERCENT")
    )
    local_allow_during_game: bool = Field(
        default=False, validation_alias=_alias("LOCAL_ALLOW_DURING_GAME")
    )
    personality_file: Path = (
        Path(__file__).resolve().parents[1] / "assistant" / "personality" / "bmo.pt-BR.md"
    )
    timezone: str = "America/Sao_Paulo"
    # Local policy, NOT a claim about any provider's free-tier quota: all model calls of a
    # day (each cloud provider also has its own limit above).
    ai_daily_request_limit: int = Field(default=400, ge=0)
    allow_paid_ai_usage: bool = Field(default=False, validation_alias=_alias("ALLOW_PAID_AI_USAGE"))
    ai_min_interval_ms: int = Field(default=1000, ge=0)
    ai_timeout_s: float = Field(default=20.0, gt=0)
    ai_max_retries: int = Field(default=2, ge=0, le=5)
    ai_retry_base_s: float = Field(default=1.0, ge=0)
    ai_max_output_tokens: int = Field(default=400, ge=16, le=8192)
    ai_context_token_budget: int = Field(default=2000, ge=200)
    ai_history_turns: int = Field(default=8, ge=0, le=50)
    ai_max_model_iterations: int = Field(default=3, ge=1, le=6)
    ai_max_tool_calls: int = Field(default=4, ge=0, le=10)
    # --- Memory (milestone 3) ---
    # Long-term memory: only what the user explicitly asks BMO to keep (assistant.db).
    assistant_memory_enabled: bool = True
    # --- Camera (milestone 4) ---
    # One photo when the person asks ("o que é isso?"); never video, never saved to disk.
    camera_enabled: bool = True
    # Longest side of the frame sent to the AI provider (resized on the screen).
    camera_max_size: int = Field(default=768, ge=128, le=2048)
    # The visible countdown before the photo, so the person sees what BMO will look at.
    camera_countdown_ms: int = Field(default=2000, ge=0, le=5000)
    # Whose camera: "screen" (the browser's webcam, any USB webcam in the kiosk too) or
    # "picamera2" (the Pi's camera module, read by the backend; docs/raspberry-pi.md).
    camera_source: Literal["screen", "picamera2"] = "screen"
    # --- Music (docs/spotify.md) ---
    # Client ID of your own Spotify app (developer.spotify.com, Personal tier, Premium).
    # PKCE: no client secret. Without it the music tools simply do not exist.
    spotify_client_id: str | None = Field(
        default=None, validation_alias=_alias("SPOTIFY_CLIENT_ID")
    )
    # Must be registered in the Spotify app exactly. Spotify refuses "localhost": use
    # 127.0.0.1. Empty: http://127.0.0.1:<port>/api/spotify/callback.
    spotify_redirect_uri: str | None = Field(
        default=None, validation_alias=_alias("SPOTIFY_REDIRECT_URI")
    )
    # The name of BMO's own Spotify Connect device: the web player on his screen. If it is
    # not online, BMO uses whichever device is playing now.
    spotify_device_name: str = Field(default="BMO", validation_alias=_alias("SPOTIFY_DEVICE_NAME"))
    # Connect from a phone (QR code): the HTTPS page Spotify returns to, which hands the code
    # to BMO on the local network. Register it in the Spotify app too. Empty: no QR login.
    spotify_relay_uri: str | None = Field(
        default=None, validation_alias=_alias("SPOTIFY_RELAY_URI")
    )
    # The port opened on the local network only while the QR code is on screen.
    spotify_pair_port: int = Field(
        default=8765, ge=1024, le=65535, validation_alias=_alias("SPOTIFY_PAIR_PORT")
    )
    # BMO's address on the Wi-Fi (empty: detected).
    spotify_pair_host: str | None = Field(
        default=None, validation_alias=_alias("SPOTIFY_PAIR_HOST")
    )
    # Music mode: how often the Web API may be asked for the playback state (seconds). What
    # the screen's own player reports is used in between (it costs nothing).
    music_poll_s: float = Field(default=5.0, ge=2.0, le=60.0)
    # --- Video mode (docs/video-mode.md) ---
    # A YouTube Data API v3 key (console.cloud.google.com, restricted to that API). Searches
    # only; the videos play in YouTube's own player. Without it the video tools do not exist.
    youtube_api_key: str | None = Field(default=None, validation_alias=_alias("YOUTUBE_API_KEY"))
    # Her own account (playlists, likes, subscriptions): an OAuth client of the type "TVs and
    # Limited Input devices" in the same Google project, published "In production" (or
    # Google logs out every 7 days). The login is a code typed at google.com/device.
    youtube_client_id: str | None = Field(
        default=None, validation_alias=_alias("YOUTUBE_CLIENT_ID")
    )
    youtube_client_secret: str | None = Field(
        default=None, validation_alias=_alias("YOUTUBE_CLIENT_SECRET")
    )
    # --- Wi-Fi from the screen (docs/network.md) ---
    # "auto": NetworkManager (nmcli) in device mode when present, a simulation otherwise.
    network_adapter: Literal["auto", "nmcli", "simulated"] = "auto"
    # --- Power (docs/power.md) ---
    # "auto": systemd/logind in device mode, a simulation otherwise (never turns off the
    # development computer). "systemd" forces the real one.
    power_adapter: Literal["auto", "systemd", "simulated"] = "auto"
    # --- Speaker volume (Configurações → Volume) ---
    # "auto": PipeWire's default output (wpctl) in device mode, a simulation otherwise (never
    # touches a development computer's volume). "wpctl" forces the real one.
    volume_adapter: Literal["auto", "wpctl", "simulated"] = "auto"
    # --- Resting (docs/rest-mode.md) ---
    # Minutes with nothing happening before BMO rests by himself, until the person picks
    # another option in Configurações → Descanso (0 = never; 5, 10, 15 or 30).
    rest_after_min: Literal[0, 5, 10, 15, 30] = 10
    # --- Updates from GitHub (docs/updates.md) ---
    # "auto": on in device mode when the code is a git clone; off on a development computer.
    # BMO looks at this branch on start and every few hours and, when it has new commits,
    # asks on the screen before updating. Nothing is installed without a button.
    update_check: Literal["auto", "on", "off"] = "auto"
    update_remote: str = "origin"
    update_branch: str = "main"
    update_every_h: float = Field(default=6.0, ge=0.5, le=168)

    @field_validator("rest_after_min", mode="before")
    @classmethod
    def _rest_minutes_from_text(cls, value: Any) -> Any:
        # .env and the environment give "10"; the Literal accepts only the number. Without this
        # BMO_REST_AFTER_MIN=10 stopped the backend from starting (2026-12-28 audit).
        if isinstance(value, str) and value.strip().isdigit():
            return int(value.strip())
        return value

    # While resting, the display's backlight at this percent (when this user may write it).
    rest_dim_percent: int = Field(default=20, ge=1, le=100)
    backlight_dir: Path = Path("/sys/class/backlight")
    # --- Backups ("Meus dados"; docs/backup.md) ---
    # Kept on the microSD (the last few, and the safety copy made before each restore).
    backup_dir: Path = REPO_ROOT / "data" / "backups"
    # Where USB drives are mounted (each drive's folder below one of these); "{user}" is the
    # account BMO runs as. Backups go into a "BMO-backups" folder on the drive.
    backup_usb_roots: list[str] = ["/media/{user}", "/run/media/{user}"]
    # --- Photo album ("BMO, tira uma foto"; docs/photos.md) ---
    # Photos the person asked BMO to keep: stored only here, never sent to an AI provider.
    photos_dir: Path = REPO_ROOT / "data" / "photos"
    photos_max: int = Field(default=200, ge=1, le=5000)
    # Longest side of a kept photo, and of its gallery thumbnail (both resized on the screen).
    photos_max_size: int = Field(default=1280, ge=256, le=2048)
    photos_thumb_size: int = Field(default=192, ge=32, le=512)
    # "3, 2, 1... click!" on BMO's face before the photo.
    photos_countdown_ms: int = Field(default=3000, ge=0, le=10000)
    # Refuse a new photo when the disk (the Pi's microSD) would have less than this left.
    photos_min_free_mb: int = Field(default=200, ge=0)
    # "Mandar para o celular": a QR code on BMO's screen opens /share/<token> on a phone on the
    # same network, for this many seconds. Needs BMO_HOST=0.0.0.0 (or the LAN address).
    photos_share_ttl_s: int = Field(default=300, ge=30, le=3600)
    # The link's base when the detected address is wrong (e.g. "http://bmo.local:8000").
    photos_share_base_url: str | None = None
    # What other machines on the network may reach: only the share pages, or everything.
    lan_access: Literal["share_only", "all"] = "share_only"

    # --- Voice ---
    # groq:        the screen records the push-to-talk clip; Groq Whisper transcribes it
    #              (cloud); Gemini, then whisper.cpp, if that fails.
    # gemini:      same, with Gemini.
    # whisper_cpp: local transcription (whisper.cpp installed, see docs/assistant.md §4a).
    # browser:     the screen transcribes (Web Speech API; Chrome uses Google's servers).
    # mock:        deterministic (silence -> "", anything else -> mock_transcript).
    stt_provider: Literal["groq", "gemini", "whisper_cpp", "browser", "mock"] = Field(
        default="groq", validation_alias=_alias("STT_PROVIDER")
    )
    offline_stt_provider: Literal["whisper_cpp", "none"] = Field(
        default="whisper_cpp", validation_alias=_alias("OFFLINE_STT_PROVIDER")
    )
    stt_gemini_model: str | None = None  # defaults to gemini_model
    groq_stt_model: str = Field(
        default="whisper-large-v3-turbo", validation_alias=_alias("GROQ_STT_MODEL")
    )
    whisper_cpp_bin: str = Field(default="whisper-cli", validation_alias=_alias("WHISPER_CPP_BIN"))
    whisper_cpp_model: Path | None = Field(
        default=None, validation_alias=_alias("WHISPER_CPP_MODEL")
    )
    whisper_cpp_threads: int = Field(
        default=4, ge=1, le=16, validation_alias=_alias("WHISPER_CPP_THREADS")
    )
    stt_language: str = Field(default="pt-BR", pattern=r"^[a-z]{2}(-[A-Z]{2})?$")
    stt_max_seconds: float = Field(default=15.0, gt=1, le=60)
    mock_transcript: str = Field(default="Oi, BMO! Que horas são?", min_length=1, max_length=200)
    # Where BMO's voice comes from: "piper" (local synthesis on the backend, if installed;
    # otherwise the browser), browser speechSynthesis, "text" (no audio: the answer stays on
    # screen for a reading time), or "mock".
    tts_provider: Literal["piper", "browser", "text", "mock"] = Field(
        default="piper", validation_alias=_alias("TTS_PROVIDER")
    )
    piper_bin: str = Field(default="piper", validation_alias=_alias("PIPER_BIN"))
    piper_model: Path | None = Field(default=None, validation_alias=_alias("PIPER_MODEL"))
    # >1 is slower speech.
    piper_length_scale: float = Field(
        default=1.0, gt=0.3, le=3, validation_alias=_alias("PIPER_LENGTH_SCALE")
    )
    # BMO's voice: reshapes the pt-BR Piper voice toward BMO's (pitch, intonation, timbre).
    # Needs the "voice" extra (numpy + pyworld); without it Piper's voice is used as is.
    # Defaults measured on BMO (docs/assistant.md §4b); the dashboard can adjust them.
    bmo_voice: bool = Field(default=True, validation_alias=_alias("BMO_VOICE"))
    bmo_voice_pitch_hz: float = Field(
        default=276.0, ge=120, le=500, validation_alias=_alias("BMO_VOICE_PITCH_HZ")
    )
    bmo_voice_intonation: float = Field(
        default=1.45, ge=0.5, le=2.5, validation_alias=_alias("BMO_VOICE_INTONATION")
    )
    bmo_voice_timbre: float = Field(
        default=1.2, ge=0.8, le=1.6, validation_alias=_alias("BMO_VOICE_TIMBRE")
    )
    bmo_voice_presence: bool = Field(default=True, validation_alias=_alias("BMO_VOICE_PRESENCE"))
    bmo_voice_length: float = Field(
        default=1.1, ge=0.6, le=1.8, validation_alias=_alias("BMO_VOICE_LENGTH")
    )
    # Analysis step: 10 is ~35% faster than 5 (for a slow Raspberry Pi).
    bmo_voice_frame_ms: float = Field(
        default=5.0, ge=2.5, le=20, validation_alias=_alias("BMO_VOICE_FRAME_MS")
    )

    # Never leave BMO "speaking" longer than this if the screen never reports the end. Each
    # answer gets its own length's time under it (orchestrator.speech_time_s): a story at the
    # output limit (~1600 characters) needs about 2.5 min, more than the old 45 s.
    speech_safety_timeout_s: float = Field(default=180.0, gt=0)
    assistant_data_dir: Path = REPO_ROOT / "data" / "assistant"

    @model_validator(mode="after")
    def _check_budget(self) -> "Settings":
        limits = {
            "BMO_AI_DAILY_REQUEST_LIMIT": self.ai_daily_request_limit,
            "GROQ_DAILY_REQUEST_LIMIT": self.groq_daily_request_limit,
            "GEMINI_DAILY_REQUEST_LIMIT": self.gemini_daily_request_limit,
        }
        for name, value in limits.items():
            if value == 0 and not self.allow_paid_ai_usage:
                raise ValueError(
                    f"{name}=0 means unlimited AI requests; that needs "
                    "ALLOW_PAID_AI_USAGE=true (explicit opt-in)."
                )
        return self

    @property
    def dev_tools_enabled(self) -> bool:
        return self.env == "development"


@lru_cache
def get_settings() -> Settings:
    return Settings()
