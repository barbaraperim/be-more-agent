"""AIProviderRouter: one ``LLMProvider`` that picks the right real provider per model call.

Default policy (docs/assistant.md §3a):

- a simple device command ("que horas são") -> the deterministic command router, no model;
- a request carrying an image -> the vision provider (Gemini);
- a long / "explain step by step" question, or arithmetic ("quanto é sete vezes oito?") ->
  the reasoning model, when configured;
- ordinary conversation -> the primary provider (Groq);
- primary unavailable, rate-limited or over its local budget -> the secondary (Gemini);
- offline, or local-only mode -> Ollama, if enabled, installed and resources allow.

One provider at a time; another is tried only when the current one failed *before* any text
was shown, at most ``max_attempts`` per call. Tools never run twice: the orchestrator executes
them, and a provider taking over mid-interaction receives the results already obtained.
Local-only mode never falls back to a cloud provider. Every attempt is reported (provider,
reason, whether data goes to the cloud) for the screen and the dashboard.
"""

from __future__ import annotations

import logging
import re
import time
from collections import OrderedDict, deque
from collections.abc import AsyncIterator, Awaitable, Callable
from dataclasses import dataclass, field
from typing import Any

from app.assistant.local_models import LocalModelManager
from app.assistant.providers.base import LLMProvider, generate_from_stream
from app.assistant.providers.commands import match_command
from app.assistant.resources import ResourcePolicy
from app.assistant.simulation import Simulation
from app.assistant.types import (
    Completed,
    ErrorKind,
    LLMEvent,
    LLMRequest,
    LLMResponse,
    ProviderCapabilities,
    ProviderError,
    TextDelta,
)
from app.assistant.usage import AIUsageManager

log = logging.getLogger(__name__)

# Errors after which another provider may be tried (if nothing was shown yet).
NOT_SWITCHABLE: frozenset[ErrorKind] = frozenset({"tool_limit", "no_speech", "invalid_audio"})
# How long a provider is left alone after an error (seconds).
COOLDOWN: dict[str, float] = {
    "rate_limit": 30.0,
    "unavailable": 15.0,
    "timeout": 10.0,
    "offline": 15.0,
    "auth": 300.0,
    "not_found": 300.0,
    "not_configured": 300.0,
    "local_unavailable": 20.0,
}
COMPLEX = re.compile(
    r"\b(explica\w*|passo a passo|em detalhes?|compar\w*|calcul\w*|resolv\w*|analis\w*|"
    r"pensa bem|raciocin\w*|demonstr\w*|equac\w*|program\w*|codigo)\b"
)


@dataclass
class RouteEntry:
    provider: LLMProvider
    # Data leaves the device (privacy indicator, local-only mode).
    cloud: bool
    # Fails when the internet is down (the mock stands in for a cloud provider).
    needs_internet: bool
    # This provider's own local budget (cloud providers).
    usage: AIUsageManager | None = None


@dataclass
class RoutingPreferences:
    """The routing knobs; ``.env`` sets them, the dashboard may change them until restart."""

    primary: str = "groq"
    secondary: str = "gemini"
    vision: str = "gemini"
    reasoning: str | None = "groq_reasoning"
    auto_routing: bool = True
    local_only: bool = False
    local_commands: bool = True


@dataclass
class _Health:
    until: float = 0.0
    kind: str | None = None
    detail: str = ""
    last_ok: float | None = None


@dataclass
class Plan:
    candidates: list[tuple[str, str]] = field(default_factory=list)
    skipped: list[tuple[str, str]] = field(default_factory=list)
    strict: bool = False


def is_complex(text: str) -> bool:
    words = len(text.split())
    if len(text) > 280:
        return True
    from app.assistant.providers.mock import fold

    return words >= 6 and bool(COMPLEX.search(fold(text)))


# A number, in digits or in words ("sete", "vinte", "trezentos"). Compounds ("vinte e cinco")
# still match by their last word, which is enough to see that there is a sum.
_NUM = (
    r"(?:\d+(?:[.,]\d+)?|zero|um|uma|dois|duas|tres|quatro|cinco|seis|sete|oito|nove|dez|onze"
    r"|doze|treze|quatorze|catorze|quinze|dezesseis|dezessete|dezoito|dezenove|vinte|trinta"
    r"|quarenta|cinquenta|sessenta|setenta|oitenta|noventa|cem|cento|duzent\w*|trezent\w*"
    r"|quatrocent\w*|quinhent\w*|seiscent\w*|setecent\w*|oitocent\w*|novecent\w*|mil)"
)
# The fast model gets simple sums wrong ("sete vezes oito" -> 64, 60, 70), so they go to the
# reasoning model like a complex question.
_OP = r"(?:vezes|x|\*|×|mais|\+|menos|-|divididos? por|/|elevado a)"
ARITHMETIC = re.compile(
    rf"(?<![\w.,]){_NUM}\s*{_OP}\s*{_NUM}(?![\w])"
    rf"|(?<![\w.,]){_NUM}\s+ao (?:quadrado|cubo)\b"
    rf"|\braiz (?:quadrada |cubica )?de\s+{_NUM}(?![\w])"
    rf"|(?<![\w.,]){_NUM}\s*(?:%|por cento) de\s+{_NUM}(?![\w])"
)


def is_arithmetic(text: str) -> bool:
    from app.assistant.providers.mock import fold

    return bool(ARITHMETIC.search(fold(text)))


def reasoning_reason(text: str) -> str | None:
    """Why ``text`` should go to the reasoning model, or ``None`` for ordinary conversation."""
    if is_arithmetic(text):
        return "conta"
    if is_complex(text):
        return "pergunta complexa"
    return None


RouteCallback = Callable[[str, dict[str, Any]], Awaitable[None]]


class AIProviderRouter:
    def __init__(
        self,
        entries: dict[str, RouteEntry],
        prefs: RoutingPreferences,
        *,
        simulation: Callable[[], Simulation] = Simulation,
        policy: ResourcePolicy | None = None,
        local: LocalModelManager | None = None,
        metered: AIUsageManager | None = None,
        on_event: RouteCallback | None = None,
        max_attempts: int = 3,
        clock: Callable[[], float] = time.monotonic,
    ) -> None:
        self.entries = entries
        self.prefs = prefs
        self._simulation = simulation
        self.policy = policy
        self.local = local
        # The overall daily budget (BMO_AI_DAILY_REQUEST_LIMIT). It counts and limits only
        # providers that use the internet; Ollama and local commands are free and unmetered.
        self.metered = metered
        self.on_event = on_event
        self.max_attempts = max_attempts
        self._clock = clock
        self._health: dict[str, _Health] = {name: _Health() for name in entries}
        self._offline_until = 0.0
        # NetworkManager's connectivity check says there is no internet (Runtime keeps it).
        self._network_offline = False
        self._sticky: OrderedDict[str, str] = OrderedDict()
        self.calls: deque[dict[str, Any]] = deque(maxlen=60)
        self.last_plan: dict[str, Any] | None = None

    # --- LLMProvider ------------------------------------------------------------------------

    def capabilities(self) -> ProviderCapabilities:
        """The primary provider (what ordinary conversation uses)."""
        entry = self.entries.get(self.prefs.primary)
        if entry is None:
            return ProviderCapabilities(name=self.prefs.primary, model=None, configured=False)
        return entry.provider.capabilities()

    async def generate(self, request: LLMRequest) -> LLMResponse:
        return await generate_from_stream(self, request)

    # --- decisions --------------------------------------------------------------------------

    def offline(self) -> bool:
        return (
            self._simulation().internet_loss
            or self._network_offline
            or self._clock() < self._offline_until
        )

    @property
    def network_offline(self) -> bool:
        return self._network_offline

    def set_network_offline(self, offline: bool) -> None:
        """The network's own answer (NetworkManager), before any model call fails."""
        if offline == self._network_offline:
            return
        self._network_offline = offline
        if not offline:
            self._offline_until = 0.0  # internet back: try the cloud right away

    def usable(
        self, name: str, *, images: bool = False, app_mode: str = "companion"
    ) -> tuple[bool, str]:
        entry = self.entries.get(name)
        if entry is None:
            return False, "não existe aqui"
        if self.prefs.local_only and entry.cloud:
            return False, "modo só local"
        caps = entry.provider.capabilities()
        if not caps.configured:
            return False, caps.note or "não configurado"
        if entry.needs_internet and self.offline():
            return False, "sem internet"
        health = self._health.setdefault(name, _Health())
        if self._clock() < health.until:
            return False, f"em pausa depois de {health.kind}"
        if entry.needs_internet and self.metered is not None and not self.metered.allowed():
            return False, "limite diário local atingido"
        if entry.usage is not None and not entry.usage.allowed():
            return False, "limite diário local atingido"
        if images and not caps.images:
            return False, "não vê imagens"
        if name == "ollama":
            if self.local is None or not self.local.available:
                reason = self.local.cached_status().get("reason") if self.local else None
                return False, reason or "Ollama indisponível"
            if not self.local.model_installed():
                return False, f"modelo {self.local.options.model} não instalado"
            if self.policy is not None:
                ok, why = self.policy.can_run_local(app_mode)
                if not ok:
                    return False, why
        return True, "ok"

    def can_see(self) -> bool:
        """Is there a provider that could look at a photo right now?"""
        names = [self.prefs.vision, self.prefs.primary, self.prefs.secondary]
        return any(self.usable(n, images=True)[0] for n in names if n)

    def plan(self, request: LLMRequest) -> Plan:
        h = request.hints
        p = self.prefs
        images = any(m.images for m in request.messages)
        if h.force_provider:
            plan = Plan(strict=True)
            ok, why = self.usable(h.force_provider, images=images, app_mode=h.app_mode)
            (plan.candidates if ok else plan.skipped).append(
                (h.force_provider, "escolhido para comparação" if ok else why)
            )
            return plan

        sticky = self._sticky.get(h.interaction_id or "")
        wanted: list[tuple[str, str]] = []
        if p.primary == "mock":
            # Mock mode: everything deterministic, nothing else is ever called.
            wanted.append(("mock", "modo de teste (mock)"))
        elif sticky == "commands":
            wanted.append(("commands", "comando simples (resposta)"))
        else:
            tools = {t.name for t in request.tools}
            if not sticky and p.local_commands and match_command(h.user_text, tools):
                wanted.append(("commands", "comando simples do aparelho"))
            if images:
                wanted.append((p.vision, "imagem: provedor de visão"))
            elif sticky:
                wanted.append((sticky, "mesma conversa"))
            if p.local_only:
                wanted.append(("ollama", "modo só local"))
            else:
                if self.offline():
                    wanted.append(("ollama", "sem internet: modelo local"))
                why = reasoning_reason(h.user_text) if p.auto_routing and not images else None
                if p.reasoning and why:
                    wanted.append((p.reasoning, why))
                wanted.append((p.primary, "conversa normal"))
                if p.secondary:
                    wanted.append((p.secondary, "reserva do principal"))
                wanted.append(("ollama", "local, último recurso"))

        plan = Plan()
        seen: set[str] = set()
        for name, reason in wanted:
            if not name or name == "none" or name in seen:
                continue
            seen.add(name)
            ok, why = (
                (True, "ok")
                if name == "commands"
                else self.usable(name, images=images, app_mode=h.app_mode)
            )
            if name == "commands" and "commands" not in self.entries:
                ok, why = False, "desligado"
            (plan.candidates if ok else plan.skipped).append((name, reason if ok else why))
        return plan

    def answer_timeout_s(self, request: LLMRequest) -> float | None:
        """How long a whole answer may take when the local model answers first (offline,
        local-only): on the Pi's CPU it can take ~20 s to load from the SD card and read the
        prompt, and a long answer as much again (docs/raspberry-pi.md §3a). None: the
        orchestrator's own limit (BMO_AI_TIMEOUT_S), which the cloud never needs to exceed."""
        first = next((n for n, _ in self.plan(request).candidates if n != "commands"), None)
        if first == "ollama" and self.local is not None:
            return self.local.timeout_s
        return None

    def _nothing_usable(self, plan: Plan) -> ProviderError:
        """Why nothing can answer, as the error kind BMO explains (offline, budget...)."""
        reasons = "; ".join(f"{n}: {r}" for n, r in plan.skipped) or "nenhum provedor"
        whys = [r for _, r in plan.skipped]

        def configured(name: str) -> bool:
            entry = self.entries.get(name)
            return entry is not None and entry.provider.capabilities().configured

        kind: ErrorKind
        if self.prefs.local_only:
            kind = "local_unavailable"
        elif "sem internet" in whys:
            kind = "offline"
        elif "limite diário local atingido" in whys:
            kind = "budget"
        elif any("rate_limit" in r for r in whys):
            kind = "rate_limit"
        elif not any(configured(n) for n, _ in plan.skipped if n != "ollama"):
            kind = "not_configured"
        else:
            kind = "unavailable"
        return ProviderError(kind, f"nenhum provedor disponível ({reasons})")

    # --- the call ---------------------------------------------------------------------------

    def _mark(self, name: str, err: ProviderError) -> None:
        health = self._health.setdefault(name, _Health())
        wait = err.retry_after or COOLDOWN.get(err.kind, 0.0)
        health.until = self._clock() + min(wait, 600.0)
        health.kind = err.kind
        health.detail = err.detail[:200]
        entry = self.entries.get(name)
        if err.kind == "offline" and entry is not None and entry.needs_internet:
            self._offline_until = self._clock() + COOLDOWN["offline"]

    def _meters(self, entry: RouteEntry) -> list[AIUsageManager]:
        meters = [entry.usage] if entry.usage is not None else []
        if entry.needs_internet and self.metered is not None:
            meters.append(self.metered)
        return meters

    def _remember(self, interaction: str | None, name: str) -> None:
        if not interaction:
            return
        self._sticky[interaction] = name
        self._sticky.move_to_end(interaction)
        while len(self._sticky) > 50:
            self._sticky.popitem(last=False)

    async def _emit(self, kind: str, data: dict[str, Any]) -> None:
        if self.on_event is not None:
            try:
                await self.on_event(kind, data)
            except Exception:  # the dashboard must never break a conversation
                log.exception("router event failed")

    async def stream(self, request: LLMRequest) -> AsyncIterator[LLMEvent]:
        plan = self.plan(request)
        h = request.hints
        images = sum(len(m.images) for m in request.messages)
        self.last_plan = {
            "requestId": h.interaction_id,
            "candidates": [{"provider": n, "reason": r} for n, r in plan.candidates],
            "skipped": [{"provider": n, "reason": r} for n, r in plan.skipped],
        }
        if not plan.candidates:
            raise self._nothing_usable(plan)

        fallback_from: str | None = None
        attempts = plan.candidates[: 1 if plan.strict else self.max_attempts]
        for i, (name, reason) in enumerate(attempts):
            entry = self.entries[name]
            caps = entry.provider.capabilities()
            sends = ["text"] + (["image"] if images and caps.images else [])
            await self._emit(
                "route",
                {
                    "requestId": h.interaction_id,
                    "provider": name,
                    "model": caps.model,
                    "reason": reason,
                    "cloud": entry.cloud,
                    "sends": sends,
                    "fallbackFrom": fallback_from,
                },
            )
            start = self._clock()
            first: float | None = None
            shown = False
            try:
                async for event in entry.provider.stream(request):
                    if isinstance(event, TextDelta) and event.text:
                        if first is None:
                            first = self._clock()
                        shown = True
                        yield event
                    elif isinstance(event, Completed):
                        end = self._clock()
                        self._health[name] = _Health(last_ok=end)
                        self._remember(h.interaction_id, name)
                        usage = event.usage
                        total_ms = int((end - start) * 1000)
                        ttft_ms = int(((first or end) - start) * 1000)
                        tps = usage.tokens_per_second
                        # Estimate only over a long enough window (bursty streams lie).
                        if tps is None and usage.output_tokens and end - (first or start) > 0.5:
                            tps = round(usage.output_tokens / (end - (first or start)), 1)
                        for meter in self._meters(entry):
                            meter.record_request(
                                latency_ms=total_ms,
                                input_tokens=usage.input_tokens,
                                output_tokens=usage.output_tokens,
                                images=images if caps.images else 0,
                            )
                        record = {
                            "requestId": h.interaction_id,
                            "provider": name,
                            "model": caps.model,
                            "reason": reason,
                            "cloud": entry.cloud,
                            "ok": True,
                            "error": None,
                            "ttftMs": ttft_ms if first is not None else None,
                            "totalMs": total_ms,
                            "inputTokens": usage.input_tokens,
                            "outputTokens": usage.output_tokens,
                            "tokensPerSecond": tps,
                            "toolCalls": [c.name for c in event.message.tool_calls],
                            "fallbackFrom": fallback_from,
                            "at": time.time(),
                        }
                        self.calls.append(record)
                        await self._emit("call", record)
                        yield event
                        return
            except ProviderError as err:
                self._mark(name, err)
                for meter in self._meters(entry):
                    meter.record_error(err.kind, err.detail)
                record = {
                    "requestId": h.interaction_id,
                    "provider": name,
                    "model": caps.model,
                    "reason": reason,
                    "cloud": entry.cloud,
                    "ok": False,
                    "error": err.kind,
                    "detail": err.detail[:200],
                    "ttftMs": None,
                    "totalMs": int((self._clock() - start) * 1000),
                    "inputTokens": None,
                    "outputTokens": None,
                    "tokensPerSecond": None,
                    "toolCalls": [],
                    "fallbackFrom": fallback_from,
                    "at": time.time(),
                }
                self.calls.append(record)
                await self._emit("call", record)
                last = i == len(attempts) - 1
                if shown or err.kind in NOT_SWITCHABLE or last:
                    raise
                log.info("router: %s failed (%s), trying %s", name, err.kind, attempts[i + 1][0])
                fallback_from = name
        raise ProviderError("unknown", "router: no attempt completed")  # pragma: no cover

    # --- dashboard --------------------------------------------------------------------------

    def status(self, app_mode: str = "companion") -> dict[str, Any]:
        now = self._clock()
        providers = []
        for name, entry in self.entries.items():
            caps = entry.provider.capabilities()
            ok, why = (True, "ok") if name == "commands" else self.usable(name, app_mode=app_mode)
            health = self._health.get(name, _Health())
            providers.append(
                {
                    "name": name,
                    "model": caps.model,
                    "configured": caps.configured,
                    "cloud": entry.cloud,
                    "local": caps.local,
                    "tools": caps.tools,
                    "images": caps.images,
                    "note": caps.note,
                    "usable": ok,
                    "why": why,
                    "cooldownS": max(0, round(health.until - now)) if health.until > now else 0,
                    "lastError": {"kind": health.kind, "detail": health.detail}
                    if health.kind
                    else None,
                    "usage": entry.usage.snapshot() if entry.usage is not None else None,
                }
            )
        return {
            "preferences": {
                "primary": self.prefs.primary,
                "secondary": self.prefs.secondary,
                "vision": self.prefs.vision,
                "reasoning": self.prefs.reasoning,
                "autoRouting": self.prefs.auto_routing,
                "localOnly": self.prefs.local_only,
                "localCommands": self.prefs.local_commands,
            },
            "offline": self.offline(),
            "providers": providers,
            "lastPlan": self.last_plan,
            "calls": list(self.calls)[-20:],
        }
