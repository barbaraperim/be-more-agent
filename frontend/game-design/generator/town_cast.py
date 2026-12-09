"""Town cast: people met in the overworld. All fictional.

- `sorveteiro`: the ice cream vendor beside the cart near the UBA Taverna (see
  src/features/games/overworld/iceCream.ts). A white cap with a pink band and a pink apron
  over a white shirt, the colours of the cart's umbrella.
- `vinheiro`: the "moço da tenda" behind the wine stand at the Piazza di Siena, Villa Borghese
  (see WINE_STAND in src/features/games/cartography/stories.ts). Short dark hair, a blue shirt
  and a wine-red apron.
- `vic` and `belly`: friends of Luís at As 40s (UNESP), their look from photos the owner shared
  (only the look). Vic: long strawberry-blonde hair, round glasses, red lipstick, a black band
  tee over a white shirt, a black fanny pack, grey jeans. Belly: wavy burgundy hair past the shoulders, a pearl
  choker, a white blouse printed with little coloured stars, a tattoo on her arm.

Built on the UBA patron parts (uba_cast.person), so the sheet has the same frame size, layout
and scale as Luís and Babi.
"""

from __future__ import annotations

from pathlib import Path

from cast import HUMAN_H, HUMAN_W, Human, render
from pixel import rgb
from uba_cast import HEADS, TONES, back_of_head, legs, person, with_glasses


def friend(head: dict[str, list[str]], body: dict[str, list[str]], palette: dict[str, str]) -> Human:
    """A friend with her own top (body rows), on the shared head and leg templates."""
    pal = {k: rgb(v) for k, v in {"O": "2e2a33", "G": "1d1b21", "E": "1d1214", **palette}.items()}
    return Human(pal, head, body)


# Vic: P is the band print, W the white shirt under the tee, A the fanny pack and its strap.
VIC_HEAD = {view: with_glasses(HEADS["long"][view], view) for view in ("down", "left")}
VIC_HEAD["up"] = back_of_head(HEADS["long"]["down"])
VIC_BODY = {
    "down": [
        "....OCWWWWCO....",
        "...OCCCCCCCAO...",
        "..OCcCPPPPAcCO..",
        "..OWOCPPPACOWO..",
        "..OSOAAAAAAOSO..",
        "...OO111111OO...",
    ],
    "up": [
        "....OCCWWCCO....",
        "...OACCCCCCCO...",
        "..OCcACCCCCcCO..",
        "..OWOCACCCCOWO..",
        "..OSOAAAAAAOSO..",
        "...OO111111OO...",
    ],
    "left": [
        ".....OCWWCO.....",
        "....OCCCCCCO....",
        "....OCCCCcCO....",
        "....OCWWCcCO....",
        "....OAASCcAO....",
        ".....O1111O.....",
    ],
}

# Belly: W the white blouse, r and b its little red and lilac stars, t the tattoo, e the pearls.
def _choker(rows: list[str]) -> list[str]:
    return rows[:-1] + [rows[-1].replace("S", "e")]


# Belly's hair: wavy (not curly), a lock over the forehead, volume at the sides, past the
# shoulders (the first body rows carry its tips).
BELLY_WAVY = {
    "down": [
        "................",
        ".....OOOOOO.....",
        "....OHHHHHHO....",
        "...OHHHHhhHHO...",
        "..OHHHhhHHHHHO..",
        "..OHhhSSSSHHHO..",
        "..OHHSSSSSSSHO..",
        "..OHSESSSSESHO..",
        ".OHHSSSSSSSShHO.",
        ".OHhHSSmmSSHHhO.",
        ".OHHhOSSSSOHhHO.",
    ],
    "left": [
        "................",
        ".....OOOOOO.....",
        "....OHHHHHHO....",
        "...OHHHhhHHHO...",
        "...OHHHHHHhHHO..",
        "...OHhHHHHHhHO..",
        "...OSSSHHHHhHO..",
        "..OSESSHHHHHhHO.",
        "...OSSSHhHHHHhO.",
        "...OmSSHHhHHHHO.",
        "....OOSOHHhHHHO.",
    ],
}
BELLY_HEAD = {view: _choker(BELLY_WAVY[view]) for view in ("down", "left")}
# From behind, the hair covers the neck (and the pearls).
BELLY_HEAD["up"] = back_of_head(BELLY_WAVY["down"])[:-1] + [".OHHhHHHHHHHhHO."]
BELLY_BODY = {
    "down": [
        ".OHhOSSSSSSOHhO.",
        "..OhWWSSSSWWhO..",
        "..OWrWWbWWrWWO..",
        "..OtOWbWWrWOSO..",
        "..OSOWWrWWbOSO..",
        "...OO111111OO...",
    ],
    "up": [
        "..OHHHhHHhHHHO..",
        "..OhWWrWWbWWhO..",
        "..OWbWWrWWbWWO..",
        "..OSOWWbWWrOtO..",
        "..OSOWrWWbWOSO..",
        "...OO111111OO...",
    ],
    "left": [
        ".....OSSSOhHO...",
        "....OWWSSWhO....",
        "....OWrWWbWO....",
        "....OWttWrWO....",
        "....OWSSbWO.....",
        ".....O1111O.....",
    ],
}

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
    "vic": friend(
        VIC_HEAD,
        VIC_BODY,
        {"S": "f3d0b8", "s": "dcae94", "H": "d39a5c", "h": "ecc38a", "m": "c0262e",
         "C": "2f2e33", "c": "1f1e22", "W": "f2efe8", "P": "c9737a", "A": "17151a",
         **legs("6a6a72", "52525a", "1d1b21")},
    ),
    "belly": friend(
        BELLY_HEAD,
        BELLY_BODY,
        {"S": "deb08c", "s": "c08f6c", "H": "7a1f2e", "h": "a3364a", "m": "a8645a",
         "W": "f4f2f0", "r": "e0503c", "b": "a99ad8", "t": "5a4434", "e": "f3eee2",
         **legs("3c4a6a", "2c3850", "2b2930")},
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
