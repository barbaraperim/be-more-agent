"""Biblioteca da UNESP cast: the librarian and four students. All fictional.

Built from the UBA patron parts (uba_cast.person) on the shared Human template, so they keep
the same frame size and scale as Luís and Babi. Nobody here depicts a real person.
"""

from __future__ import annotations

from pathlib import Path

from cast import HUMAN_H, HUMAN_W, Human, render
from uba_cast import TONES, legs, person, skin

CAST: dict[str, Human] = {
    # The librarian: grey bun, glasses, a moss-green cardigan over a cream blouse.
    "librarian": person(
        "bun",
        "long",
        {**TONES["brown"], "H": "9a948c", "h": "c2bcb2", "C": "5f7a52", "c": "485e3e", **legs("4a4540", "36322e", "2a2420")},
        glasses=True,
    ),
    # A student reading: curly hair, a mustard sweater.
    "student_reader": person(
        "curly",
        "long",
        {**TONES["dark"], "H": "15110f", "h": "2e2620", "C": "c9a03e", "c": "a07e2c", **legs("3a4560", "2a3448", "e8e2d4")},
    ),
    # A student asleep on the books: a hoodie, the hood down.
    "student_sleeper": person(
        "short",
        "flannel",
        {**TONES["light"], "H": "6a4a32", "h": "8a6446", "C": "7a6a9a", "c": "5e5078", "A": "b3a6cf", **legs("2f3442", "22262f", "1d1b21")},
    ),
    # A student at the computers: long hair, a teal tee, headphones implied by the hair.
    "student_pc": person(
        "long",
        "tee",
        {**TONES["tan"], "H": "2a1d17", "h": "4a352a", "C": "3f8a86", "c": "2e6a66", **legs("4a4f5c", "363a45", "6a4632")},
    ),
    # A student browsing the shelves: beanie, flannel shirt, glasses.
    "student_walker": person(
        "beanie",
        "flannel",
        {**skin("e8bf9a", "c99c78"), "H": "3a2a1f", "h": "5a4030", "Q": "a8322c", "q": "7e2420", "C": "8a3a3a", "c": "6a2a2a", "A": "d8c8b8", **legs("2b3550", "1f2740", "4a2e20")},
        glasses=True,
    ),
}

#: Published sheets (relative to sprites/characters/).
SHEETS = {f"unesp/{cid}/walk.png": human for cid, human in CAST.items()}


def build(root: Path) -> list[Path]:
    written = []
    for rel, human in SHEETS.items():
        path = root / rel
        path.parent.mkdir(parents=True, exist_ok=True)
        render(human.frames(), human.palette, HUMAN_W, HUMAN_H).save(path)
        written.append(path)
    return written
