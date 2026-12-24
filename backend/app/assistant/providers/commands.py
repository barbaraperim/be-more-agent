"""Deterministic local command router: simple device commands without any model.

"que horas são", "timer de cinco minutos", "vai dormir"... are recognized by anchored
patterns over the whole sentence (not keywords), turned into a tool call, and answered with
a fixed in-character line once the tool really ran. Anything less certain goes to a model.
Works offline and in local-only mode, and is how small local models avoid tool calling.
"""

from __future__ import annotations

import re
from collections.abc import AsyncIterator

from app.assistant.providers.base import generate_from_stream
from app.assistant.providers.mock import fold, number, tool_reply
from app.assistant.types import (
    Completed,
    LLMEvent,
    LLMRequest,
    LLMResponse,
    Message,
    ProviderCapabilities,
    ProviderError,
    TextDelta,
    ToolCall,
    Usage,
)

NAME = "commands"
_N = (
    r"(\d{1,3}|um|uma|dois|duas|tres|quatro|cinco|seis|sete|oito|nove|dez|onze|doze|"
    r"quinze|vinte|trinta|quarenta)"
)
_VERB = r"(?:(?:coloca|poe|liga|cria|faz|marca|bota|programa) )?(?:um )?"
_PLEASE = r"(?: (?:por favor|pra mim|para mim))?"
_FIXED: list[tuple[re.Pattern[str], str]] = [
    (
        re.compile(r"(que horas sao|que horas e|me diz as horas|que dia e hoje|que dia e hoje)"),
        "get_current_time",
    ),
    (re.compile(r"(vai dormir|hora de dormir|dorme|modo descanso)"), "start_sleep_mode"),
    (re.compile(r"(abre|abrir|abra) o jogo"), "open_game"),
    (re.compile(r"(continua|continuar|continue) (o jogo|a aventura)"), "resume_game"),
    (
        re.compile(r"(quais (sao )?(os )?(meus )?alarmes|lista (os )?alarmes|meus timers)"),
        "list_alarms",
    ),
    (
        re.compile(
            r"(tira|tire|tirar|bate|bata|bater) (uma )?(foto|selfie)"
            r"( (minha|nossa|da gente|de nos( dois| duas)?|disso|daqui))?"
        ),
        "take_photo",
    ),
    (
        re.compile(
            r"((mostra|mostrar|mostre|abre|abrir|abra|ver|ve) (as |a )?(minhas |nossas |suas )?"
            r"(fotos|galeria)( do| de voce| da gente)?|quero ver (as )?fotos)"
        ),
        "open_photos",
    ),
    (
        re.compile(
            r"((abre|abrir|abra|mostra|mostrar|mostre|liga|ligar) (o )?"
            r"(modo (de )?musica|modo musical)|^modo (de )?musica$|^modo musical$)"
        ),
        "open_music_mode",
    ),
    (re.compile(r"(cancela|cancelar|desliga) o timer"), "cancel_timer"),
    (re.compile(r"(cancela|cancelar|desliga) o alarme"), "cancel_alarm"),
    (re.compile(r"(pausa|pausar|pause|para|parar|pare|desliga) (a )?musica"), "pause_music"),
    (re.compile(r"(continua|continuar|volta|despausa|solta) (a )?musica"), "resume_music"),
    (
        re.compile(r"(proxima( musica)?|pula (essa |esta |a )?musica|passa (essa |a )?musica)"),
        "next_track",
    ),
    (
        re.compile(r"(que|qual) musica (e essa|e esta|esta tocando|ta tocando|e)"),
        "get_now_playing",
    ),
    (
        re.compile(
            r"(conecta|conectar|conecte|liga|loga|logar|entra|entrar|troca|trocar|muda|mudar)"
            r"(?: (?:o|a|no|na|meu|minha|com o|com a|de))*(?: conta(?: do| no)?)? spotify"
        ),
        "connect_spotify",
    ),
]
MUSIC_TOOLS = {
    "play_music",
    "pause_music",
    "resume_music",
    "next_track",
    "get_now_playing",
    "connect_spotify",
}
# "toca Beatles", "bota pra tocar a playlist de estudo". Vague or personal requests ("toca
# alguma coisa", "toca a nossa música") need a model (and memory), not a literal search.
_PLAY = re.compile(r"(?:toca|toque|tocar|(?:bota|coloca|poe) (?:pra|para) tocar) (.+)")
_PLAY_KIND: list[tuple[re.Pattern[str], str]] = [
    (re.compile(r"(?:a |uma )?playlist (?:de |do |da )?(.+)"), "playlist"),
    (re.compile(r"(?:o |um )?(?:album|disco) (?:de |do |da )?(.+)"), "album"),
    (re.compile(r"(?:musicas|algo|alguma coisa|um pouco) (?:de|do|da|dos|das) (.+)"), "artist"),
    (re.compile(r"(?:a )?musica (.+)"), "track"),
]
_VAGUE = re.compile(
    r"\b(alguma|algo|qualquer|nossa|nosso|minha|meu|aquela|aquele|gosto|favorit\w*|"
    r"calm\w*|anim\w*|triste|feliz)\b|^(musica|uma musica|som|um som)$"
)
_TIMER = re.compile(rf"{_VERB}timer (?:de|para|pra) {_N} (segundos?|minutos?|horas?)")
_ALARM = re.compile(
    rf"{_VERB}alarme (?:para|pra) (?:as |a )?(\d{{1,2}})(?:[:h](\d{{2}}))?"
    r"(?: horas)?( da manha| da tarde| da noite)?"
)


_POWER = re.compile(r"(desliga|desligar|desligue|reinicia|reiniciar|reinicie) o( aparelho)?")


def _clean(text: str) -> str:
    t = fold(text)
    t = re.sub(r"[^\w\s:]", " ", t)
    t = re.sub(r"\b(bmo|bimo|beemo|ei|oi|hey)\b", " ", t)
    return re.sub(r"\s+", " ", t).strip()


def match_command(text: str, available: set[str] | None = None) -> ToolCall | None:
    """The tool call for a sentence that is *only* a simple command, else ``None``."""
    t = _clean(text)
    if not t or len(t.split()) > 10:
        return None

    def ok(name: str) -> bool:
        return available is None or name in available

    bare = re.sub(rf"{_PLEASE}$", "", t)
    m = _TIMER.fullmatch(bare)
    if m and ok("create_timer") and (n := number(m.group(1))):
        unit = {"s": 1, "m": 60, "h": 3600}[m.group(2)[0]]
        if 0 < n * unit <= 24 * 3600:
            return ToolCall(f"cmd-{NAME}", "create_timer", {"duration_seconds": n * unit})
    m = _ALARM.fullmatch(bare)
    if m and ok("create_alarm"):
        hour, minute, period = int(m.group(1)), int(m.group(2) or 0), (m.group(3) or "").strip()
        if period in ("da tarde", "da noite") and hour < 12:
            hour += 12
        # "às oito" with no period is ambiguous (morning or evening): a model asks.
        if (period or hour > 12 or hour == 0) and hour < 24 and minute < 60:
            return ToolCall(f"cmd-{NAME}", "create_alarm", {"time": f"{hour:02d}:{minute:02d}"})
    m = _PLAY.fullmatch(bare)
    if m and ok("play_music"):
        query, kind = m.group(1), "track"
        for pattern, k in _PLAY_KIND:
            km = pattern.fullmatch(query)
            if km:
                query, kind = km.group(1), k
                break
        if not _VAGUE.search(query) and len(query) >= 2:
            return ToolCall(f"cmd-{NAME}", "play_music", {"query": query, "kind": kind})
        return None
    m = _POWER.fullmatch(bare)
    if m and ok("open_power_menu"):
        # Only opens the confirmation dialog ("BMO" itself was cleaned out: "desliga o").
        action = "reboot" if m.group(1).startswith("reinici") else "poweroff"
        return ToolCall(f"cmd-{NAME}", "open_power_menu", {"action": action})
    for pattern, name in _FIXED:
        if pattern.fullmatch(bare) and ok(name):
            return ToolCall(f"cmd-{NAME}", name, {})
    return None


class LocalCommandProvider:
    """A provider that only knows simple commands (the router uses it when one matches)."""

    def capabilities(self) -> ProviderCapabilities:
        return ProviderCapabilities(
            name=NAME,
            model="regras locais",
            configured=True,
            local=True,
            note="Comandos simples reconhecidos sem modelo de IA.",
        )

    async def stream(self, request: LLMRequest) -> AsyncIterator[LLMEvent]:
        last = request.messages[-1] if request.messages else None
        if last is not None and last.role == "tool" and last.tool_results:
            text = " ".join(tool_reply(r) for r in last.tool_results)
            yield TextDelta(text)
            yield Completed(Message(role="assistant", text=text, provider=NAME), Usage(0, 0))
            return
        user = request.hints.user_text or (last.text if last else "")
        call = match_command(user, {t.name for t in request.tools})
        if call is None:
            raise ProviderError("local_unavailable", "not a simple command")
        yield Completed(Message(role="assistant", tool_calls=(call,), provider=NAME), Usage(0, 0))

    async def generate(self, request: LLMRequest) -> LLMResponse:
        return await generate_from_stream(self, request)
