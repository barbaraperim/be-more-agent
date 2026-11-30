"""Application settings, read from environment variables (prefix ``BMO_``) and ``.env``."""

from functools import lru_cache
from pathlib import Path
from typing import Literal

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

    @property
    def dev_tools_enabled(self) -> bool:
        return self.env == "development"


@lru_cache
def get_settings() -> Settings:
    return Settings()
