"""Development fault simulation (dashboard → Simulação). Off unless toggled."""

from typing import Literal

from pydantic import BaseModel, ConfigDict
from pydantic.alias_generators import to_camel

SimProvider = Literal["groq", "groq_reasoning", "gemini", "ollama", "mock"]


class Simulation(BaseModel):
    model_config = ConfigDict(alias_generator=to_camel, populate_by_name=True, extra="forbid")

    internet_loss: bool = False
    rate_limit: bool = False
    provider_timeout: bool = False
    tool_failure: bool = False
    low_battery: bool = False
    missing_microphone: bool = False
    missing_camera: bool = False
    gpio_unavailable: bool = False
    # Providers that fail as "unavailable" (rate_limit / provider_timeout hit the primary).
    failing_providers: list[SimProvider] = []


class SimulationPatch(BaseModel):
    model_config = ConfigDict(alias_generator=to_camel, populate_by_name=True, extra="forbid")

    internet_loss: bool | None = None
    rate_limit: bool | None = None
    provider_timeout: bool | None = None
    tool_failure: bool | None = None
    low_battery: bool | None = None
    missing_microphone: bool | None = None
    missing_camera: bool | None = None
    gpio_unavailable: bool | None = None
    failing_providers: list[SimProvider] | None = None
