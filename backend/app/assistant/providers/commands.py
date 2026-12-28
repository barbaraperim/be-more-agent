"""Deterministic local command router: simple device commands without any model.

"que horas são", "vai dormir", "toca Os Mutantes"... are recognized by anchored
patterns over the whole sentence (not keywords), turned into a tool call, and answered with
a fixed in-character line once the tool really ran. Anything less certain goes to a model.
Works offline and in local-only mode, and is how small local models avoid tool calling.
"""

from __future__ import annotations

import re
from collections.abc import AsyncIterator

from app.assistant.calculator import parse_command as parse_sum
from app.assistant.providers.base import generate_from_stream
from app.assistant.providers.mock import fold, tool_reply
from app.assistant.tools import face_named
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
    ToolResult,
    Usage,
)

NAME = "commands"
_PLEASE = r"(?: (?:por favor|pra mim|para mim))?"
_FIXED: list[tuple[re.Pattern[str], str]] = [
    (
        re.compile(
            r"(que horas sao|que horas e|me diz as horas|que dia e hoje"
            r"|(que|qual) (e )?a? ?data( de)? hoje|que dia da semana e hoje)"
        ),
        "get_current_time",
    ),
    (
        re.compile(
            r"(vai dormir|hora de dormir|dorme|modo (?:de )?(?:descanso|repouso)"
            r"|(?:vai )?descansa(?:r)?(?: um pouco| um pouquinho| os olhos)?)"
        ),
        "start_sleep_mode",
    ),
    (re.compile(r"(abre|abrir|abra) o jogo"), "open_game"),
    (re.compile(r"(continua|continuar|continue) (o jogo|a aventura)"), "resume_game"),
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
    (re.compile(r"(pausa|pausar|pause|para|parar|pare) (o )?video"), "pause_video"),
    (re.compile(r"(continua|continuar|continue|despausa|solta) (o )?video"), "resume_video"),
    (
        re.compile(
            r"(proximo video|outro video|pula (esse |este |o )?video|passa (esse|este) video)"
        ),
        "next_video",
    ),
    (
        re.compile(
            r"(fecha|fechar|feche|desliga|desligar|tira|sai|sair) (o |do |da )?"
            r"(video|youtube|modo (de )?video)"
        ),
        "close_video",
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
# "mostra o clipe de Anitta", "põe um vídeo de gatinhos", "toca Bohemian Rhapsody no YouTube"
# (docs/video-mode.md). Checked before "toca X", which would search Spotify for "o clipe de".
VIDEO_TOOLS = {"play_video", "pause_video", "resume_video", "next_video", "close_video"}
_VIDEO_VERB = (
    r"(?:mostra|mostre|mostrar|poe|coloca|bota|abre|abra|toca|toque|tocar|passa|procura|busca"
    r"|quero ver|ver|ve|assistir|assiste)"
)
_VIDEO = re.compile(
    _VIDEO_VERB + r"(?: (?:o|a|um|uma|uns|umas))? (?:video|videos|clipe|clipes|clip|videoclipe)"
    r"(?: (?:de|do|da|dos|das|com|sobre))? (.+)"
)
_YOUTUBE = re.compile(_VIDEO_VERB + r" (.+?) no youtube")
_VIDEO_WORDS = re.compile(r"\b(video|videos|clipe|clipes|clip|videoclipe|youtube)\b")
_VIDEO_VAGUE = re.compile(
    r"\b(algum|alguma|qualquer|aquele|aquela|nosso|nossa|meu|minha|favorit\w*|novo)\b"
)
_VAGUE = re.compile(
    r"\b(alguma|algo|qualquer|nossa|nosso|minha|meu|aquela|aquele|gosto|favorit\w*|"
    r"calm\w*|anim\w*|triste|feliz)\b|^(musica|uma musica|som|um som)$"
)

# Simple questions about the game's progress: answered locally from the adventure's
# projection (app/game/adventure.py), no model needed. Anything vaguer goes to a model, which
# may call get_adventure itself.
_ADVENTURE: list[tuple[re.Pattern[str], str]] = [
    (
        re.compile(
            r"(o que (voce )?(achou|acha)|voce gostou|gostou) da (minha )?rede"
            r"( de (metro|trem|trens|transporte))?"
            r"|quantas linhas (de (metro|trem) )?(eu )?(tenho|construi|fiz|a gente tem)"
        ),
        "transporte",
    ),
    (
        re.compile(
            r"(quais|que) gatos (a gente |nos |eu )?(ja )?"
            r"(encontr\w*|conhec\w*|achamos|achei|vimos|registr\w*)"
            r"|o que tem na catedex"
        ),
        "gatos",
    ),
    (
        re.compile(r"(quais|que) receitas (a gente |nos |eu )?(ja )?(aprend\w*|sei|sabemos)"),
        "receitas",
    ),
    (re.compile(r"qual (e )?(o )?meu titulo( agora)?"), "titulos"),
    (re.compile(r"(voce )?(lembra|se lembra) do lestat"), "teatro"),
    (
        re.compile(
            r"(acabou|terminou) (a )?(nossa )?aventura|a (nossa )?aventura (acabou|terminou)"
        ),
        "campanha",
    ),
]
_POWER = re.compile(r"(desliga|desligar|desligue|reinicia|reiniciar|reinicie) o( aparelho)?")
# "faz cara de bravo", "mostra uma carinha triste", "fica com fome" (docs/faces.md).
_FACE = re.compile(
    r"(?:(?:faz|faca|fazer|faze|mostra|mostre|mostrar|da|de)(?: uma| um| a| o| sua| tua)? )?"
    r"(?:cara|carinha|careta|carao|expressao|rosto)(?: de| do| da)? (.+)"
    r"|(?:fica|fique)(?: (?:com|todo|toda|bem|muito|meio))* (.+)"
)


def _clean(text: str) -> str:
    t = fold(text)
    t = re.sub(r"[^\w\s:]", " ", t)
    t = re.sub(r"\b(bmo|bimo|beemo|ei|oi|hey)\b", " ", t)
    return re.sub(r"\s+", " ", t).strip()


def match_command(text: str, available: set[str] | None = None) -> ToolCall | None:
    """The tool call for a sentence that is *only* a simple command, else ``None``."""
    if (available is None or "calculate" in available) and (expression := parse_sum(text)):
        # Before ``_clean``, which drops the "+", "*" and "%" of a sum.
        return ToolCall(f"cmd-{NAME}", "calculate", {"expression": expression})
    t = _clean(text)
    if not t or len(t.split()) > 10:
        return None

    def ok(name: str) -> bool:
        return available is None or name in available

    bare = re.sub(rf"{_PLEASE}$", "", t)
    m = _YOUTUBE.fullmatch(bare) or _VIDEO.fullmatch(bare)
    if m and ok("play_video"):
        query = m.group(1)
        if not _VIDEO_VAGUE.search(query) and len(query) >= 2:
            return ToolCall(f"cmd-{NAME}", "play_video", {"query": query})
        return None
    m = _PLAY.fullmatch(bare)
    if m and _VIDEO_WORDS.search(m.group(1)):
        return None  # a video without the video tools ("toca o clipe"): for a model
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
    m = _FACE.fullmatch(bare)
    if m and ok("make_face"):
        named = m.group(1) or m.group(2)
        face = face_named(named) if len(named.split()) <= 3 else None
        if face is not None:
            return ToolCall(f"cmd-{NAME}", "make_face", {"expression": face})
    for pattern, name in _FIXED:
        if pattern.fullmatch(bare) and ok(name):
            return ToolCall(f"cmd-{NAME}", name, {})
    if ok("get_adventure"):
        for pattern, topic in _ADVENTURE:
            if pattern.fullmatch(bare):
                return ToolCall(f"cmd-{NAME}", "get_adventure", {"topic": topic})
    return None


# "Que dia é hoje?" runs the same clock tool, but the answer is the date, not the time.
_DATE_QUESTION = re.compile(r"\b(que dia|data|dia da semana)\b")


def _date_reply(result: ToolResult) -> str:
    data = result.data
    return f"Hoje é {data.get('weekday', '?')}, {data.get('date', '?')}. BMO marcou no calendário!"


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
            date = _DATE_QUESTION.search(_clean(request.hints.user_text or ""))
            text = " ".join(
                _date_reply(r) if date and r.ok and r.name == "get_current_time" else tool_reply(r)
                for r in last.tool_results
            )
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
