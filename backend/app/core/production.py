"""What a production run should not be using by accident.

The offline mocks and the simulations exist for development and tests. In production
(``BMO_ENV=production``, the Pi's service) each one left on is a warning: logged when the
backend starts, listed in ``/api/health`` and in the diagnostics. Never fatal: BMO still
starts, so the screen can show what is wrong.
"""

from __future__ import annotations

from collections.abc import Callable
from pathlib import Path

from app.core.config import Settings


def _is_pi() -> bool:
    try:
        model = Path("/proc/device-tree/model").read_text(errors="replace")
    except OSError:
        return False
    return "raspberry pi" in model.lower()


def production_warnings(
    s: Settings,
    *,
    is_pi: Callable[[], bool] = _is_pi,
    hardware_error: str | None = None,
) -> list[str]:
    """``hardware_error``: why the GPIO adapter fell back to the mock, if it did (the
    runtime knows it; the settings alone cannot)."""
    if s.env != "production":
        return []
    found: list[str] = []
    if not (s.frontend_dist / "index.html").is_file():
        found.append("frontend/dist ausente: a tela não abre (scripts/pi/build-frontend.sh)")
    if s.llm_provider == "mock":
        found.append("BMO_LLM_PROVIDER=mock: a conversa usa respostas de teste")
    if s.stt_provider == "mock":
        found.append("BMO_STT_PROVIDER=mock: a fala não é transcrita de verdade")
    if s.tts_provider == "mock":
        found.append("BMO_TTS_PROVIDER=mock: o BMO não fala")
    if s.device_mode == "browser" and is_pi():
        found.append(
            "BMO_DEVICE_MODE=browser num Raspberry Pi: Wi-Fi, energia e volume simulados "
            "(scripts/pi/install.sh migra o .env)"
        )
    if s.device_mode == "device":
        for name, value in (
            ("BMO_NETWORK_ADAPTER", s.network_adapter),
            ("BMO_POWER_ADAPTER", s.power_adapter),
            ("BMO_VOLUME_ADAPTER", s.volume_adapter),
        ):
            if value == "simulated":
                found.append(f"{name}=simulated: essa parte do aparelho não funciona de verdade")
    if hardware_error:
        found.append(
            "BMO_HARDWARE=gpio, mas o GPIO não abriu: os botões físicos estão desligados "
            f"(adaptador simulado; bmo.sh diag): {hardware_error}"
        )
    elif s.hardware == "mock" and is_pi():
        found.append("BMO_HARDWARE=mock num Raspberry Pi: os botões físicos não funcionam")
    if s.lan_access == "all" and s.host not in ("127.0.0.1", "localhost", "::1"):
        found.append(
            "BMO_LAN_ACCESS=all: qualquer aparelho da rede abre a tela, a API e os dados do BMO "
            "(o normal é share_only: só as fotos compartilhadas)"
        )
    return found
