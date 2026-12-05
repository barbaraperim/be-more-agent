"""Town cast: people met in the overworld. All fictional.

- `sorveteiro`: the ice cream vendor beside the cart near the UBA Taverna (see
  src/features/games/overworld/iceCream.ts). A white cap with a pink band and a pink apron
  over a white shirt, the colours of the cart's umbrella.
- `vinheiro`: the "moço da tenda" behind the wine stand at the Piazza di Siena, Villa Borghese
  (see WINE_STAND in src/features/games/cartography/stories.ts). Short dark hair, a blue shirt
  and a wine-red apron.

Built on the UBA patron parts (uba_cast.person), so the sheet has the same frame size, layout
and scale as Luís and Babi.
"""

from __future__ import annotations

from pathlib import Path

from cast import HUMAN_H, HUMAN_W, Human, render
from uba_cast import TONES, legs, person

CAST: dict[str, Human] = {
    "sorveteiro": person(
        "beanie",
        "apron",
        {**TONES["brown"], "H": "2a1d17", "h": "4a352a", "Q": "f7f3e8", "q": "f49ac2", "C": "f7f3e8", "c": "d9d3c6", "A": "f49ac2", **legs("3a4a6a", "2c3850", "1d1b21")},
    ),
    "vinheiro": person(
        "short",
        "apron",
        {**TONES["light"], "H": "3a2a22", "h": "5a4234", "C": "3b5a8c", "c": "2c4468", "A": "8c1f33", **legs("2f3238", "202228", "4a3226")},
    ),
}

#: Published sheets (relative to sprites/characters/).
SHEETS = {f"town/{cid}/walk.png": human for cid, human in CAST.items()}


def build(root: Path) -> list[Path]:
    written = []
    for rel, human in SHEETS.items():
        path = root / rel
        path.parent.mkdir(parents=True, exist_ok=True)
        render(human.frames(), human.palette, HUMAN_W, HUMAN_H).save(path)
        written.append(path)
    return written


if __name__ == "__main__":
    out = Path(__file__).resolve().parents[2] / "public/assets/games/sprites/characters"
    for p in build(out):
        print(f"wrote {p}")
