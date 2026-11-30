"""Restaurante Peruano cast: the chef, the waiter and four customers. All fictional.

They reuse the UBA patron parts (uba_cast.person) on the shared Human template, so they keep
exactly the same frame size, layout and scale as Luís and Babi. The chef gets a white cap
(a short toque) built from the beanie head. Nobody here depicts a real person.
"""

from __future__ import annotations

from pathlib import Path

from cast import HUMAN_H, HUMAN_W, Human, render
from uba_cast import HEADS, TONES, legs, person, skin

# A short chef's toque: the beanie with a taller, puffed white top.
HEADS["toque"] = {
    view: [
        "....OOOOOOOO....",
        "...OQQQqQQQQO...",
        "...OQQQQQQqQO...",
        *rows[3:],
    ]
    for view, rows in HEADS["beanie"].items()
}

CAST: dict[str, Human] = {
    # The chef: white jacket and toque, a terracotta neckerchief (accent on the apron body).
    "chef": person(
        "toque",
        "apron",
        {**TONES["tan"], "H": "2a1d17", "h": "4a352a", "Q": "f6f2ea", "q": "d9d3c6", "C": "f6f2ea", "c": "d9d3c6", "A": "f6f2ea", **legs("3a3a40", "2a2a30", "1d1b21")},
    ),
    # The waiter: white shirt, long dark-red apron.
    "waiter": person(
        "short",
        "apron",
        {**TONES["brown"], "H": "15110f", "h": "2e2620", "C": "f2efe6", "c": "cfc8b8", "A": "7e2420", **legs("2b2b33", "1c1c22", "1d1b21")},
    ),
    # Customers (ambient): an older lady in a green cardigan, a man in a mustard sweater,
    # a young woman with a bun and a striped top, a man with glasses in a blue shirt.
    "customer_a": person(
        "bun",
        "long",
        {**TONES["light"], "H": "b4b0aa", "h": "d6d2cc", "C": "6f8a5a", "c": "53704a", **legs("4a4f5c", "363a45", "6a4632")},
    ),
    "customer_b": person(
        "short",
        "long",
        {**TONES["tan"], "H": "3a2a1f", "h": "5a4030", "C": "c89a3a", "c": "a07a2a", **legs("2f3a52", "222b3d", "4a2e20")},
    ),
    "customer_c": person(
        "long",
        "flannel",
        {**TONES["dark"], "H": "15110f", "h": "2e2620", "C": "f3e6cc", "c": "dccaa6", "A": "a8322c", **legs("3c4a6a", "2c3850", "e8e2d4")},
    ),
    "customer_d": person(
        "curly",
        "tee",
        {**skin("e8bf9a", "c99c78"), "H": "4a3020", "h": "6a4a32", "C": "3f6fa8", "c": "2f5585", **legs("5a5a62", "45454c", "1d1b21")},
        glasses=True,
    ),
}

#: Published sheets (relative to sprites/characters/).
SHEETS = {f"peru/{cid}/walk.png": human for cid, human in CAST.items()}


def build(root: Path) -> list[Path]:
    written = []
    for rel, human in SHEETS.items():
        path = root / rel
        path.parent.mkdir(parents=True, exist_ok=True)
        render(human.frames(), human.palette, HUMAN_W, HUMAN_H).save(path)
        written.append(path)
    return written
