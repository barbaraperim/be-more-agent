"""What BMO, outside the game, knows about the adventure (docs/adventure.md).

The game computes a small read-only projection of its save (``frontend/src/features/games/
adventure/summary.ts``) every time it saves, and sends it with the save. It is kept next to the
save (``slots/<slot>/summary.json``) and used only while it matches the save it came from:
same ``saveId`` **and** ``revision``. So a new adventure, a restored backup, another slot or a
missing save never leave BMO talking about progress that is not there; the next save brings a
fresh one. The save stays the only source of truth: nothing here is a second progression,
and nothing here writes to a save.

Everything is fiction from the game: never copied into the assistant's personal memory, never
treated as something that happened in real life, never the final message (the game does not
put it in the projection). Answers are composed here from pre-written lines, so simple
questions need no model; the model gets the same small facts only when it asks for them.
"""

from __future__ import annotations

import json
import logging
import threading
import time
from pathlib import Path
from typing import Any, Literal

from app.protocol import Expression
from app.saves.store import SLOT_PATTERN, SaveFileStore, atomic_write

log = logging.getLogger(__name__)

SUMMARY_VERSION = 1
MAX_ITEMS = 60
MAX_TEXT = 120

Topic = Literal[
    "resumo",
    "transporte",
    "gatos",
    "receitas",
    "titulos",
    "missoes",
    "lugares",
    "discos",
    "teatro",
    "projeto",
    "campanha",
]

# --- validation (the screen is local, but its data is still checked) ---------------------------


def _text(v: Any) -> str | None:
    if not isinstance(v, str) or not v.strip():
        return None
    return " ".join(v.split())[:MAX_TEXT]


def _texts(v: Any) -> list[str]:
    if not isinstance(v, list):
        return []
    return [t for t in (_text(x) for x in v[:MAX_ITEMS]) if t]


def _count(v: Any) -> int:
    return v if isinstance(v, int) and not isinstance(v, bool) and 0 <= v < 1_000_000 else 0


def _km(v: Any) -> float:
    ok = isinstance(v, int | float) and not isinstance(v, bool) and 0 <= v < 1_000_000
    return round(float(v), 1) if ok else 0.0


def sanitize_summary(raw: Any) -> dict[str, Any] | None:
    """The projection with only known fields, bounded; None if it is not one."""
    if not isinstance(raw, dict) or raw.get("version") != SUMMARY_VERSION:
        return None
    campaign = raw.get("campaign")
    if campaign not in ("in_progress", "lich_defeated", "ended"):
        return None
    chapter = raw.get("chapter")
    cats = raw.get("cats") if isinstance(raw.get("cats"), list) else []
    titles = raw.get("titles") if isinstance(raw.get("titles"), dict) else {}
    transit = raw.get("transit") if isinstance(raw.get("transit"), dict) else {}
    carto = raw.get("cartography") if isinstance(raw.get("cartography"), dict) else {}
    theatre = raw.get("theatre") if isinstance(raw.get("theatre"), dict) else {}
    impostor = raw.get("impostor") if isinstance(raw.get("impostor"), dict) else {}
    stage = carto.get("stage")
    return {
        "version": SUMMARY_VERSION,
        "campaign": campaign,
        "chapter": (
            {"label": _text(chapter.get("label")), "title": _text(chapter.get("title"))}
            if isinstance(chapter, dict) and _text(chapter.get("title"))
            else None
        ),
        "chaptersCompleted": _texts(raw.get("chaptersCompleted")),
        "sideQuestsCompleted": _texts(raw.get("sideQuestsCompleted")),
        "places": _texts(raw.get("places")),
        "cats": [
            {"name": name, "known": _texts(c.get("known"))[:4]}
            for c in cats[:MAX_ITEMS]
            if isinstance(c, dict) and (name := _text(c.get("name")))
        ],
        "recipes": _texts(raw.get("recipes")),
        "records": _texts(raw.get("records")),
        "titles": {"worn": _text(titles.get("worn")), "earned": _texts(titles.get("earned"))},
        "transit": {
            "unlocked": transit.get("unlocked") is True,
            "lines": _count(transit.get("lines")),
            "trains": _count(transit.get("trains")),
            "trips": _count(transit.get("trips")),
            "km": _km(transit.get("km")),
        },
        "cartography": {
            "active": carto.get("active") is True,
            "stage": stage if stage in (1, 2, 3, 4) else 1,
        },
        "theatre": {
            "known": theatre.get("known") is True,
            "endings": _count(theatre.get("endings")),
        },
        "impostor": {"played": _count(impostor.get("played"))},
    }


# --- storage ------------------------------------------------------------------------------------


class AdventureLedger:
    """Keeps the game's projection next to each slot's save and reads the current one."""

    def __init__(self, saves: SaveFileStore) -> None:
        self.saves = saves
        self.root: Path = saves.root
        self._lock = threading.Lock()

    def store(self, slot: str, save: dict[str, Any], raw_summary: Any) -> bool:
        """After a successful save write: keep its projection (or drop a stale one)."""
        if not SLOT_PATTERN.match(slot):
            return False
        meta = save.get("meta") if isinstance(save.get("meta"), dict) else {}
        path = self.root / "slots" / slot / "summary.json"
        summary = sanitize_summary(raw_summary)
        with self._lock:
            if summary is None:
                # An old game without projections, or a broken one: never keep one that
                # might describe another save.
                path.unlink(missing_ok=True)
                return False
            body = {
                "saveId": meta.get("saveId"),
                "revision": meta.get("revision"),
                "storedAt": time.time(),
                "summary": summary,
            }
            atomic_write(path, json.dumps(body, ensure_ascii=False, separators=(",", ":")))
            atomic_write(self.root / "active-slot.json", json.dumps({"slot": slot}))
        return True

    def active_slot(self) -> str | None:
        try:
            slot = json.loads((self.root / "active-slot.json").read_text("utf-8")).get("slot")
        except (OSError, ValueError, AttributeError):
            slot = None
        return slot if isinstance(slot, str) and SLOT_PATTERN.match(slot) else None

    def current(self) -> dict[str, Any]:
        """``{"state": "ok", "slot", "summary"}``, or ``{"state": "no_save" | "unknown"}``."""
        slot = self.active_slot()
        if slot is None:
            has_any = any(s.get("savedAt") for s in self.saves.list_slots())
            return {"state": "unknown" if has_any else "no_save"}
        d = self.root / "slots" / slot
        try:
            save = json.loads((d / "save.json").read_text("utf-8"))
        except (OSError, ValueError):
            return {"state": "no_save"}  # deleted or unreadable: nothing to talk about
        try:
            stored = json.loads((d / "summary.json").read_text("utf-8"))
        except (OSError, ValueError):
            return {"state": "unknown"}
        meta = save.get("meta") if isinstance(save, dict) else None
        if (
            not isinstance(meta, dict)
            or not isinstance(stored, dict)
            or stored.get("saveId") != meta.get("saveId")
            or stored.get("revision") != meta.get("revision")
        ):
            return {"state": "unknown"}  # another adventure, a restored backup...
        summary = sanitize_summary(stored.get("summary"))
        if summary is None:
            return {"state": "unknown"}
        return {"state": "ok", "slot": slot, "saveId": str(meta.get("saveId")), "summary": summary}

    def snapshot(self) -> dict[str, Any] | None:
        cur = self.current()
        return cur["summary"] if cur["state"] == "ok" else None


# --- what BMO says (pre-written, no model) -----------------------------------------------------

_NUM_F = [
    "nenhuma",
    "uma",
    "duas",
    "três",
    "quatro",
    "cinco",
    "seis",
    "sete",
    "oito",
    "nove",
    "dez",
]


def _n_f(n: int) -> str:
    return _NUM_F[n] if 0 <= n < len(_NUM_F) else str(n)


def _join(items: list[str], limit: int = 4) -> str:
    items = items[:limit]
    if len(items) <= 1:
        return "".join(items)
    return ", ".join(items[:-1]) + " e " + items[-1]


def after_network(summary: dict[str, Any]) -> bool:
    """The Projeto Cartografia reached the ending's milestone (stage 4)."""
    return summary["cartography"]["stage"] >= 4


def adventure_line(summary: dict[str, Any] | None, topic: str, state: str = "ok") -> str:
    if summary is None:
        if state == "no_save":
            return "BMO não encontrou nenhuma aventura salva. Quer começar uma?"
        return (
            "BMO não conseguiu ler os registros da aventura agora. Joga um pouquinho e pergunta "
            "de novo?"
        )
    s = summary
    if topic == "transporte":
        n = s["transit"]["lines"]
        if not s["transit"]["unlocked"] or n == 0:
            return "BMO consultou os registros ferroviários. Ainda não tem nenhuma linha!"
        plural = "linha" if n == 1 else "linhas"
        return (
            f"BMO consultou os registros ferroviários. Você construiu {_n_f(n)} {plural}! "
            "BMO está considerando adicionar engenheiro de transportes à sua ficha de guerreiro."
        )
    if topic == "gatos":
        cats = s["cats"]
        if not cats:
            return "BMO ainda não registrou nenhum gato na Catedex."
        line = f"BMO encontrou alguns registros felinos: {_join([c['name'] for c in cats])}."
        first = next((c for c in cats if c["known"]), None)
        if first:
            line += f" Sobre {first['name']}: {first['known'][0]}"
        return line
    if topic == "receitas":
        if not s["recipes"]:
            return "Na nossa aventura a gente ainda não aprendeu nenhuma receita."
        return (
            f"BMO lembra que você aprendeu a preparar {_join(s['recipes'])} durante nossa "
            "aventura. BMO não possui mãos adequadas para cortar cebolas, mas pode oferecer "
            "apoio moral."
        )
    if topic == "titulos":
        worn, earned = s["titles"]["worn"], s["titles"]["earned"]
        if worn:
            return (
                f"{worn}! BMO gostaria de esclarecer que esse título foi adquirido durante uma "
                "atividade recreativa."
            )
        if earned:
            return (
                f"Agora você não está usando nenhum título, mas já conquistou {len(earned)}: "
                f"{_join(earned, 3)}."
            )
        return "Você ainda não conquistou nenhum título. Ainda!"
    if topic == "teatro":
        if not s["theatre"]["known"]:
            return "BMO não lembra de nada assim nas nossas aventuras."
        if s["theatre"]["endings"] == 0:
            return (
                "BMO sabe que tem um teatro estranho na cidade, mas a gente ainda não viu a peça."
            )
        return (
            "BMO lembra. Aquela noite apresentou uma quantidade preocupante de vampiros e "
            "procedimentos jurídicos."
        )
    if topic == "projeto":
        if not s["cartography"]["active"]:
            return "BMO ainda não começou o Projeto Cartografia nessa aventura."
        if after_network(s):
            return (
                "BMO achava que precisava colocar todas as coisas em categorias. Agora BMO acha "
                "que também precisa observar aquilo que existe entre elas."
            )
        return (
            "BMO ainda está tentando compreender algumas conexões que encontramos durante a "
            "aventura."
        )
    if topic == "campanha":
        if s["campaign"] != "in_progress":
            return (
                "BMO verificou os registros. O Lich foi derrotado. Mas BMO ainda está aqui. Isso "
                "significa que podemos encontrar outras coisas para fazer."
            )
        ch = s["chapter"]
        where = f" Estamos em {ch['label']}: {ch['title']}." if ch and ch.get("label") else ""
        return f"Ainda não! A aventura continua.{where}"
    if topic == "missoes":
        done = s["chaptersCompleted"] + s["sideQuestsCompleted"]
        if not done:
            return "BMO ainda não guardou nenhuma missão concluída nos registros."
        return f"BMO guardou {len(done)} missões concluídas nos registros, como {_join(done, 2)}."
    if topic == "lugares":
        if not s["places"]:
            return "A gente ainda não descobriu nenhum lugar no mapa."
        return f"Já descobrimos {len(s['places'])} lugares, como {_join(s['places'], 3)}."
    if topic == "discos":
        if not s["records"]:
            return "A Coleção de Discos ainda está vazia."
        return f"Na Coleção de Discos já temos {_join(s['records'], 3)}."
    # resumo
    return (
        f"Até agora: {len(s['places'])} lugares descobertos, {len(s['cats'])} gatos na Catedex, "
        f"{len(s['recipes'])} receitas aprendidas e {s['transit']['lines']} linhas no BMO Transit."
    )


def facts_for(summary: dict[str, Any], topic: str) -> dict[str, Any]:
    """Only the part of the projection the question is about (never all of it)."""
    s = summary
    pick: dict[str, Any] = {
        "transporte": {"transit": s["transit"]},
        "gatos": {"cats": s["cats"]},
        "receitas": {"recipes": s["recipes"]},
        "titulos": {"titles": s["titles"]},
        "missoes": {
            "chapter": s["chapter"],
            "chaptersCompleted": s["chaptersCompleted"],
            "sideQuestsCompleted": s["sideQuestsCompleted"],
        },
        "lugares": {"places": s["places"]},
        "discos": {"records": s["records"]},
        "teatro": {"theatre": s["theatre"]},
        "projeto": {"cartography": s["cartography"]},
        "campanha": {"campaign": s["campaign"], "chapter": s["chapter"]},
    }
    return pick.get(
        topic,
        {
            "campaign": s["campaign"],
            "chapter": s["chapter"],
            "counts": {
                "places": len(s["places"]),
                "cats": len(s["cats"]),
                "recipes": len(s["recipes"]),
                "records": len(s["records"]),
                "titles": len(s["titles"]["earned"]),
                "transitLines": s["transit"]["lines"],
            },
        },
    )


# --- small acknowledgements on the way back from the game (§15) ----------------------------------

ACK_LINES = {
    "lich": (
        "BMO ainda está processando tudo aquilo. Talvez algumas coisas não precisem ser "
        "processadas imediatamente."
    ),
    "quest": "BMO guardou mais uma aventura nos registros.",
    "transit": "BMO está orgulhoso da infraestrutura ferroviária que desenvolvemos.",
    "impostor": "BMO gostaria de revisar algumas definições de honestidade.",
}
# BMO's face while he says it (docs/faces.md): moved, pleased, proud, a little suspicious.
ACK_FACES: dict[str, Expression] = {
    "lich": "teary",
    "quest": "happy",
    "transit": "starry",
    "impostor": "skeptical",
}


def acknowledgement(
    before: dict[str, Any] | None, after: dict[str, Any] | None
) -> tuple[str, str] | None:
    """At most one (key, line) for what is new since the game opened, most important first.
    ``key`` names the milestone (with its count) so it is never said twice."""
    if before is None or after is None:
        return None
    if before["campaign"] == "in_progress" and after["campaign"] != "in_progress":
        return "lich", ACK_LINES["lich"]
    done_b = len(before["chaptersCompleted"]) + len(before["sideQuestsCompleted"])
    done_a = len(after["chaptersCompleted"]) + len(after["sideQuestsCompleted"])
    if done_a > done_b:
        return f"quest:{done_a}", ACK_LINES["quest"]
    if after["transit"]["lines"] > before["transit"]["lines"]:
        return f"transit:{after['transit']['lines']}", ACK_LINES["transit"]
    if (
        after["impostor"]["played"] > before["impostor"]["played"]
        and before["impostor"]["played"] == 0
    ):
        return "impostor", ACK_LINES["impostor"]
    return None


class Acknowledger:
    """Remembers what was already acknowledged (per adventure) and how recently BMO spoke."""

    def __init__(self, root: Path, *, cooldown_s: float = 1800.0, clock: Any = time.time) -> None:
        self.path = root / "acknowledged.json"
        self.cooldown_s = cooldown_s
        self.clock = clock
        self._last_at = -float("inf")
        # Held by a backup's still copy or a restore's swap of the game folder.
        self.lock = threading.Lock()

    def _load(self) -> dict[str, list[str]]:
        try:
            data = json.loads(self.path.read_text("utf-8"))
        except (OSError, ValueError):
            return {}
        return data if isinstance(data, dict) else {}

    def take(self, adventure: str, found: tuple[str, str] | None) -> str | None:
        """The line to show now, or None (nothing new, already said, or too soon)."""
        if found is None or self.clock() - self._last_at < self.cooldown_s:
            return None
        key, line = found
        if not self.lock.acquire(blocking=False):  # a restore is swapping the game folder
            return None
        try:
            data = self._load()
            seen = data.get(adventure, [])
            if key in seen:
                return None
            data[adventure] = [*seen, key][-50:]
            atomic_write(self.path, json.dumps(data))
        finally:
            self.lock.release()
        self._last_at = self.clock()
        return line
