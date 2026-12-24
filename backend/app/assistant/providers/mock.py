"""Deterministic, offline provider for development and tests.

Without a script it answers with a few in-character lines and asks for tools on keywords, so
the whole pipeline (streaming, tool calls, face changes) can be tried with no key and no
internet. Tests pass a script: a list of ``Message`` (or callables building one from the
request) returned in order.
"""

from __future__ import annotations

import asyncio
import itertools
import re
import unicodedata
from collections.abc import AsyncIterator, Callable, Sequence

from app.assistant.providers.base import generate_from_stream
from app.assistant.types import (
    Completed,
    LLMEvent,
    LLMRequest,
    LLMResponse,
    Message,
    ProviderCapabilities,
    TextDelta,
    ToolCall,
    ToolResult,
    Usage,
)

ScriptItem = Message | Callable[[LLMRequest], Message]


def _fold(text: str) -> str:
    """Lowercase without accents, for keyword matching."""
    norm = unicodedata.normalize("NFKD", text.lower())
    return "".join(c for c in norm if not unicodedata.combining(c))


# (keywords, tool name, arguments) — the first match wins.
_TOOL_RULES: list[tuple[tuple[str, ...], str, dict[str, object]]] = [
    (("que horas", "horario", "que dia"), "get_current_time", {}),
    (("fica feliz", "sorri", "feliz"), "set_expression", {"expression": "happy"}),
    (("fica triste", "triste"), "set_expression", {"expression": "sad"}),
    (("quais alarmes", "meus alarmes", "alarmes ativos", "meus timers"), "list_alarms", {}),
    (("cancela o alarme", "cancelar o alarme", "desliga o alarme"), "cancel_alarm", {}),
    (("cancela o timer", "cancelar o timer"), "cancel_timer", {}),
    (("o que voce lembra", "o que voce sabe sobre mim"), "search_memory", {}),
    (
        ("continua o jogo", "continuar o jogo", "continua a aventura", "continuar a aventura"),
        "resume_game",
        {},
    ),
    (("abre o jogo", "abrir o jogo", "abre a aventura"), "open_game", {}),
    (("tem jogo salvo", "status do jogo", "aventura salva"), "get_game_status", {}),
    (
        ("o que e isso", "o que e isto", "o que voce esta vendo", "o que voce ve", "que cor e"),
        "capture_image",
        {},
    ),
    (("tira uma foto", "bate uma foto", "tira uma selfie"), "take_photo", {}),
    (("mostra as fotos", "abre a galeria", "ver as fotos"), "open_photos", {}),
    (("vai dormir", "hora de dormir", "dorme", "modo descanso"), "start_sleep_mode", {}),
    (("status", "como voce esta funcionando", "bateria"), "get_device_status", {}),
]

_NUMBERS = {
    "um": 1,
    "uma": 1,
    "dois": 2,
    "duas": 2,
    "tres": 3,
    "quatro": 4,
    "cinco": 5,
    "seis": 6,
    "sete": 7,
    "oito": 8,
    "nove": 9,
    "dez": 10,
    "onze": 11,
    "doze": 12,
    "quinze": 15,
    "vinte": 20,
    "trinta": 30,
    "quarenta": 40,
}


def _number(word: str) -> int | None:
    return int(word) if word.isdigit() else _NUMBERS.get(word)


def _param_rules(text: str, available: set[str]) -> tuple[str, dict[str, object]] | None:
    """Rules with arguments taken from the words (the real model does this itself)."""
    if "create_timer" in available:
        if "meia hora" in text and "timer" in text:
            return "create_timer", {"duration_seconds": 1800}
        m = re.search(r"timer de (\w+) (minuto|segundo|hora)", text)
        if m and (n := _number(m.group(1))):
            unit = {"minuto": 60, "segundo": 1, "hora": 3600}[m.group(2)]
            return "create_timer", {"duration_seconds": n * unit}
    if "create_alarm" in available:
        m = re.search(r"alarme .*?\bas (\w+)(?:h|:(\d\d))?(?: e (meia))?", text)
        if m and (h := _number(m.group(1))) is not None and h < 24:
            minute = int(m.group(2) or (30 if m.group(3) else 0))
            return "create_alarm", {"time": f"{h:02d}:{minute:02d}"}
    if "o que voce" in text:
        return None  # a question ("o que você lembra?"), handled by the keyword rules
    if "forget_information" in available and "nao esquece" not in text:
        m = re.search(r"\besquece (?:que |de que |o |a )?(.{3,})", text)
        if m:
            return "forget_information", {"query": m.group(1)}
    if "remember_information" in available:
        m = re.search(r"\b(?:me chama de|pode me chamar de|meu nome e) (\w+)", text)
        if m:
            return "remember_information", {
                "content": f"Prefere ser chamado de {m.group(1).capitalize()}",
                "category": "nome",
            }
        m = re.search(r"\b(?:lembra|guarda|anota) (?:que |de que )?(.{3,})", text)
        if m:
            return "remember_information", {"content": m.group(1).strip(" .!"), "category": "outro"}
    return None


_REPLIES: list[tuple[tuple[str, ...], str]] = [
    (
        ("o que voce esta fazendo", "fazendo o que"),
        "BMO estava pensando se os computadores sonham quando entram no modo de descanso. "
        "Você acha que sim?",
    ),
    (("vamos jogar", "jogar"), "Uma aventura! BMO estava esperando por isso!"),
    (
        ("cansado", "cansada"),
        "Então talvez seja hora de uma pequena pausa na aventura. Quer ouvir alguma música?",
    ),
    (
        ("oi", "ola", "bom dia", "boa tarde", "boa noite"),
        "Oi! BMO está aqui. O que vamos descobrir hoje?",
    ),
]


_FAILURE_REPLIES = {
    "no_save": "Ainda não tem nenhuma aventura salva. Quer começar uma nova?",
    "already_open": "O jogo já está aberto!",
    "ambiguous": "Tem mais de um. Qual deles você quer?",
    "not_found": "BMO procurou, mas não achou nada assim.",
    "not_requested": "BMO só guarda ou apaga lembranças quando você pede.",
    "in_the_past": "Esse horário já passou! Quer outro?",
    "too_many": "BMO já tem alarmes demais para cuidar.",
    "unavailable": "BMO ainda não sabe fazer isso neste aparelho.",
    "music_not_connected": "O Spotify ainda não está conectado. "
    "Fala 'BMO, conecta o Spotify' que eu mostro um QR code!",
    "music_no_network": "BMO precisa estar no Wi-Fi para mostrar o QR code do Spotify.",
    "music_pairing_port_busy": "Alguma coisa está usando a porta do QR code. "
    "Alguém precisa olhar as configurações.",
    "music_not_configured": "O Spotify ainda não foi configurado neste BMO.",
    "music_no_device": "BMO não achou nenhum aparelho do Spotify ligado. "
    "Liga o alto-falante do BMO ou abre o Spotify em algum lugar?",
    "music_premium_required": "O Spotify só deixa o BMO tocar música com conta Premium.",
    "music_rate_limited": "O Spotify pediu para BMO esperar um pouquinho.",
    "music_auth_failed": "O login do Spotify deu problema. Conecta de novo no painel?",
    "music_unavailable": "O Spotify não respondeu agora. Tenta de novo daqui a pouco?",
    "camera_unavailable": "BMO está sem conseguir enxergar agora. "
    "Você pode verificar se a câmera está conectada?",
    "photos_full": "Minha memória de fotos está cheia! Apaga alguma na galeria e BMO tira outra.",
}


def _tool_reply(result: ToolResult) -> str:
    data = result.data
    if not result.ok:
        if isinstance(data.get("say"), str) and data["say"]:
            return data["say"]  # the tool's own in-character line
        return _FAILURE_REPLIES.get(
            str(data.get("error")),
            "BMO tentou fazer isso, mas alguma coisa deu errado. Podemos tentar de novo?",
        )
    name = result.name
    if name == "get_current_time":
        return f"Agora são {data.get('time', '?')}. O relógio do BMO nunca dorme!"
    if name == "set_expression":
        return "Pronto! Olha a cara do BMO!"
    if name == "get_device_status":
        return "BMO conferiu os circuitos: está tudo funcionando por aqui!"
    if name == "create_alarm":
        return f"Prontinho! Alarme para {data.get('day')} às {data.get('time')}."
    if name == "create_timer":
        # The duration asked for (secondsLeft is already a second short: "119 segundos").
        secs = int(data.get("durationSeconds") or data.get("secondsLeft") or 0)
        if secs % 3600 == 0 and secs >= 3600:
            span = "1 hora" if secs == 3600 else f"{secs // 3600} horas"
        elif secs % 60 == 0 and secs >= 60:
            span = "1 minuto" if secs == 60 else f"{secs // 60} minutos"
        elif secs >= 120:
            span = f"{round(secs / 60)} minutos"
        else:
            span = f"{secs} segundos"
        return f"Timer ligado! Daqui a {span} BMO avisa."
    if name == "list_alarms":
        active = data.get("active") or []
        if not active:
            return "Não tem nenhum alarme nem timer ligado."
        return "Tem " + ", ".join(f"{a['kind']} às {a['time']}" for a in active) + "."
    if name in ("cancel_alarm", "cancel_timer"):
        return "Cancelado!"
    if name == "remember_information":
        return "Anotado! BMO vai lembrar disso."
    if name == "search_memory":
        found = data.get("memories") or []
        if not found:
            return "Você ainda não pediu para BMO lembrar de nada."
        return "BMO lembra que: " + "; ".join(m["content"] for m in found) + "."
    if name == "forget_information":
        return "Pronto, BMO esqueceu isso."
    if name == "open_game":
        return "Uma aventura! Abrindo o jogo!"
    if name == "resume_game":
        return "Vamos continuar de onde paramos!"
    if name == "get_game_status":
        return "Tem uma aventura salva esperando!" if data.get("hasSave") else "Nada salvo ainda."
    if name == "start_sleep_mode":
        return "Boa noite! BMO vai descansar um pouquinho."
    if name == "capture_image":
        # The mock cannot see: it says so, with what it really received.
        return (
            f"BMO tirou uma foto de {data.get('width')} por {data.get('height')}! "
            "Mas no modo de teste BMO não consegue ver o que tem nela."
        )
    if name == "play_music":
        by = f", de {data['by']}" if data.get("by") else ""
        what = {"artist": "músicas de", "album": "o álbum", "playlist": "a playlist"}.get(
            str(data.get("kind")), ""
        )
        return f"Lá vai {what + ' ' if what else ''}{data.get('name')}{by}! Hora de dançar!"
    if name == "connect_spotify":
        return (
            "Aponta a câmera do celular para o QR code e entra no Spotify! "
            "O celular precisa estar no mesmo Wi-Fi que o BMO."
        )
    if name == "pause_music":
        return "Música pausada."
    if name == "resume_music":
        return "E a música volta!"
    if name == "next_track":
        return "Próxima!"
    if name == "set_music_volume":
        return f"Volume em {data.get('volume')}."
    if name == "get_now_playing":
        if not data.get("name"):
            return "Não tem nada tocando agora."
        by = f", de {data['by']}" if data.get("by") else ""
        return f"Está tocando {data['name']}{by}."
    if name == "take_photo":
        return "Click! Guardei na galeria do BMO."
    if name == "open_photos":
        if not data.get("count"):
            return "Ainda não tem nenhuma foto! Pede para o BMO tirar uma."
        return "Olha só as nossas fotos!"
    return "Pronto!"


# Shared with the deterministic command router.
fold = _fold
number = _number
tool_reply = _tool_reply


def default_reply(request: LLMRequest) -> Message:
    last = request.messages[-1] if request.messages else Message(role="user", text="")
    if last.role == "tool" and last.tool_results:
        return Message(role="assistant", text=" ".join(_tool_reply(r) for r in last.tool_results))

    text = _fold(last.text)
    available = {t.name for t in request.tools}
    param = _param_rules(text, available)
    if param:
        name, args = param
        return Message(
            role="assistant",
            tool_calls=(ToolCall(id=f"mock-{name}", name=name, arguments=dict(args)),),
        )
    # Music: the same anchored commands as the local router (lazy: it imports this module).
    from app.assistant.providers.commands import MUSIC_TOOLS, match_command

    music = match_command(last.text, available & MUSIC_TOOLS)
    if music is not None:
        return Message(
            role="assistant",
            tool_calls=(
                ToolCall(id=f"mock-{music.name}", name=music.name, arguments=music.arguments),
            ),
        )
    for keywords, name, args in _TOOL_RULES:
        if name in available and any(k in text for k in keywords):
            return Message(
                role="assistant",
                tool_calls=(ToolCall(id=f"mock-{name}", name=name, arguments=dict(args)),),
            )
    for keywords, reply in _REPLIES:
        if any(re.search(rf"\b{re.escape(k)}\b", text) for k in keywords):
            return Message(role="assistant", text=reply)
    return Message(
        role="assistant",
        text="Hmm! BMO ainda está pensando nisso. Me conta mais um pouquinho?",
    )


class MockLLMProvider:
    def __init__(
        self,
        script: Sequence[ScriptItem] | None = None,
        *,
        chunk_delay_s: float = 0.03,
        model: str = "mock-bmo-1",
    ) -> None:
        self._script = itertools.cycle(script) if script else None
        self._chunk_delay = chunk_delay_s
        self._model = model
        self.requests: list[LLMRequest] = []  # what was asked, for tests

    def capabilities(self) -> ProviderCapabilities:
        return ProviderCapabilities(
            name="mock",
            model=self._model,
            configured=True,
            images=True,
            local=True,
            note="Respostas fixas, offline e determinísticas.",
        )

    async def stream(self, request: LLMRequest) -> AsyncIterator[LLMEvent]:
        self.requests.append(request)
        if self._script is not None:
            item = next(self._script)
            message = item(request) if callable(item) else item
        else:
            message = default_reply(request)

        # Stream the text word by word, like a real model.
        for word in re.findall(r"\S+\s*", message.text):
            if self._chunk_delay:
                await asyncio.sleep(self._chunk_delay)
            yield TextDelta(word)
        prompt_chars = len(request.system) + sum(len(m.text) for m in request.messages)
        yield Completed(
            message=message,
            usage=Usage(input_tokens=prompt_chars // 4, output_tokens=len(message.text) // 4),
        )

    async def generate(self, request: LLMRequest) -> LLMResponse:
        return await generate_from_stream(self, request)
