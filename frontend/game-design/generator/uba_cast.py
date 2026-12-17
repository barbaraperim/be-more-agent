"""UBA Taverna patrons: a bartender and eight fictional university students.

None of them depicts a real person (the reference photos only informed the place, never the
people). They are assembled from a few reusable parts — hair style, top, palette — on the
shared Human template from cast.py, so they keep exactly the same frame size, layout and
scale as Luís and Babi (16x24, rows down/left/right/up, columns idle/step/pass/step).
"""

from __future__ import annotations

from pathlib import Path

from cast import HUMAN_H, HUMAN_W, Frame, Human, render
from pixel import rgb

# --- heads (11 rows). Letters: O outline, H hair, h hair shine, S skin, s skin shade,
#     E eyes, m mouth, Q hat, q hat shade, G glasses frame.
HEADS: dict[str, dict[str, Frame]] = {
    "short": {
        "down": [
            "................",
            ".....OOOOOO.....",
            "....OHHHHHHO....",
            "...OHHhHHhHHO...",
            "...OHHHHHHHHO...",
            "...OHSSSSSSHO...",
            "..OsSSSSSSSSsO..",
            "..OsSESSSSESsO..",
            "...OSSSSSSSSO...",
            "...OSSSmmSSSO...",
            "....OOSSSSOO....",
        ],
        "left": [
            "................",
            ".....OOOOOO.....",
            "....OHHHHHHO....",
            "...OHHHHhHHHO...",
            "...OHHHHHHHHO...",
            "...OSSSHHHHHO...",
            "...OSSSSsHHHO...",
            "..OSESSssHHHO...",
            "...OSSSSSHHHO...",
            "...OmSSSSSHO....",
            "....OOSSSOO.....",
        ],
    },
    "long": {
        "down": [
            "................",
            ".....OOOOOO.....",
            "....OHHHHHHO....",
            "...OHHhHHHHHO...",
            "...OHHHHHHHHO...",
            "..OHHSSSSSSHHO..",
            "..OHSSSSSSSSHO..",
            "..OHSESSSSESHO..",
            "..OHSSSSSSSSHO..",
            "..OHHSSmmSSHHO..",
            "..OHHOSSSSOHHO..",
        ],
        "left": [
            "................",
            ".....OOOOOO.....",
            "....OHHHHHHO....",
            "...OHHhHHHHHO...",
            "...OHHHHHHHHO...",
            "...OHHHHHHHHHO..",
            "...OSSSHHHHHHO..",
            "..OSESSHHHHHHO..",
            "...OSSSHHHhHHO..",
            "...OmSSHHHHHHO..",
            "....OOSOHHHHHHO.",
        ],
    },
    "curly": {
        "down": [
            "....OOOOOOOO....",
            "...OHHhHHhHHO...",
            "..OHHHHHHHHHHO..",
            "..OHhHHHHHHhHO..",
            "..OHHHHHHHHHHO..",
            "..OHHSSSSSSHHO..",
            "..OHSSSSSSSSHO..",
            "..OHSESSSSESHO..",
            "...OSSSSSSSSO...",
            "...OSSSmmSSSO...",
            "....OOSSSSOO....",
        ],
        "left": [
            "....OOOOOOO.....",
            "...OHHhHHHHO....",
            "..OHHHHHHHhHO...",
            "..OHHHHHHHHHHO..",
            "..OHHHHHHHHHHO..",
            "...OSSSHHHHHHO..",
            "...OSSSSHHHHHO..",
            "..OSESSsHHHHO...",
            "...OSSSSSHHHO...",
            "...OmSSSSSHO....",
            "....OOSSSOO.....",
        ],
    },
    "beanie": {
        "down": [
            "................",
            ".....OOOOOO.....",
            "....OQQQQQQO....",
            "...OQqQqQqQQO...",
            "...OQQQQQQQQO...",
            "..OHHSSSSSSHHO..",
            "..OHSSSSSSSSHO..",
            "..OHSESSSSESHO..",
            "..OHSSSSSSSSHO..",
            "..OHHSSmmSSHHO..",
            "..OHHOSSSSOHHO..",
        ],
        "left": [
            "................",
            ".....OOOOOO.....",
            "....OQQQQQQO....",
            "...OQqQqQqQQO...",
            "...OQQQQQQQQO...",
            "...OSSSHHHHHHO..",
            "...OSSSSHHHHHO..",
            "..OSESSsHHHHHO..",
            "...OSSSSHHHHHO..",
            "...OmSSSSHHHHO..",
            "....OOSSSOHHHO..",
        ],
    },
    "bun": {
        "down": [
            "......OOOO......",
            ".....OHHHHO.....",
            "....OOHHHHOO....",
            "...OHHhHHHHHO...",
            "...OHHHHHHHHO...",
            "...OHSSSSSSHO...",
            "..OsSSSSSSSSsO..",
            "..OsSESSSSESsO..",
            "...OSSSSSSSSO...",
            "...OSSSmmSSSO...",
            "....OOSSSSOO....",
        ],
        "left": [
            "..........OOO...",
            ".....OOOOOHHO...",
            "....OHHHHHOO....",
            "...OHHHHhHHHO...",
            "...OHHHHHHHHO...",
            "...OSSSHHHHHO...",
            "...OSSSSsHHHO...",
            "..OSESSssHHHO...",
            "...OSSSSSHHHO...",
            "...OmSSSSSHO....",
            "....OOSSSOO.....",
        ],
    },
}


def back_of_head(down: Frame) -> Frame:
    """The 'up' view: the same silhouette with the face covered by hair (or the hat)."""
    out = []
    for i, row in enumerate(down):
        if i >= len(down) - 1:  # neck
            out.append(row)
        else:
            out.append(row.translate(str.maketrans({"S": "H", "s": "H", "E": "H", "m": "H", "G": "H"})))
    return out


def with_glasses(rows: Frame, view: str) -> Frame:
    rows = list(rows)
    if view == "down":
        rows[7] = rows[7][:4] + "GEGGGGEG" + rows[7][12:]
    elif view == "left":
        rows[7] = rows[7][:2] + "GEG" + rows[7][5:]
    return rows


# --- bodies (6 rows). C top, c top shade, A apron/accent, S skin, 1 belt/hips.
BODIES: dict[str, dict[str, Frame]] = {
    "tee": {
        "down": [
            "....OCCCCCCO....",
            "...OCCCCCCCCO...",
            "..OCcCCCCCCcCO..",
            "..OSOCCCCCCOSO..",
            "..OSOCCCCCCOSO..",
            "...OO111111OO...",
        ],
        "left": [
            ".....OCCCCO.....",
            "....OCCCCCCO....",
            "....OCCCCcCO....",
            "....OCSSCcCO....",
            "....OCSSCcO.....",
            ".....O1111O.....",
        ],
    },
    "long": {
        "down": [
            "....OCCCCCCO....",
            "...OCCCCCCCCO...",
            "..OCcCCCCCCcCO..",
            "..OcOCCCCCCOcO..",
            "..OSOCCCCCCOSO..",
            "...OO111111OO...",
        ],
        "left": [
            ".....OCCCCO.....",
            "....OCCCCCCO....",
            "....OCCCCcCO....",
            "....OCccCcCO....",
            "....OCSSCcO.....",
            ".....O1111O.....",
        ],
    },
    "apron": {
        "down": [
            "....OCCCCCCO....",
            "...OCCAAAACCO...",
            "..OCcAAAAAAcCO..",
            "..OSOAAAAAAOSO..",
            "..OSOAAAAAAOSO..",
            "...OOAAAAAAOO...",
        ],
        "left": [
            ".....OCCCCO.....",
            "....OCCCCCAO....",
            "....OCCCCcAO....",
            "....OCSSCcAO....",
            "....OCSSCcA.....",
            ".....O111AO.....",
        ],
    },
    "flannel": {
        "down": [
            "....OCACACCO....",
            "...OCACACACCO...",
            "..OCcCACACAcCO..",
            "..OcOACACACOcO..",
            "..OSOCACACAOSO..",
            "...OO111111OO...",
        ],
        "left": [
            ".....OCACAO.....",
            "....OCACACCO....",
            "....OACACcCO....",
            "....OCccCcCO....",
            "....OCSSCcO.....",
            ".....O1111O.....",
        ],
    },
}
for body in BODIES.values():
    body["up"] = body["down"]


def person(hair: str, top: str, palette: dict[str, str], glasses: bool = False) -> Human:
    heads = {"down": HEADS[hair]["down"], "left": HEADS[hair]["left"]}
    if glasses:
        heads = {view: with_glasses(rows, view) for view, rows in heads.items()}
    heads["up"] = back_of_head(HEADS[hair]["down"])
    pal = {k: rgb(v) for k, v in palette.items()}
    pal.setdefault("O", rgb("2e2a33"))
    pal.setdefault("G", rgb("1d1b21"))
    pal.setdefault("E", rgb("1d1214"))
    pal.setdefault("m", rgb("7a3530"))
    return Human(pal, heads, {view: BODIES[top][view] for view in ("down", "up", "left")})


def legs(pants: str, pants_d: str, shoes: str, shorts_skin: str | None = None) -> dict[str, str]:
    lower = shorts_skin or pants
    return {"1": pants, "g": pants_d, "v": pants_d, "2": lower, "q": shorts_skin or pants_d, "3": lower, "r": shorts_skin or pants_d, "4": shoes}


def skin(tone: str, shade_: str) -> dict[str, str]:
    return {"S": tone, "s": shade_}


# Skin tones vary as in any Brazilian university crowd.
TONES = {
    "light": skin("f1c9a5", "d6a682"),
    "tan": skin("d9a273", "b98252"),
    "brown": skin("a8714a", "8a5634"),
    "dark": skin("7a4b30", "5f3822"),
}

PATRONS: dict[str, Human] = {
    # The bartender: red apron over a white t-shirt, grey hair.
    "bartender": person(
        "short",
        "apron",
        {**TONES["tan"], "H": "8d8a86", "h": "b4b0aa", "C": "f2efe6", "c": "cfc8b8", "A": "b8332b", **legs("2f3238", "202228", "1d1b21")},
    ),
    # Philosophy: curly hair, round glasses, black turtleneck.
    "philosopher": person(
        "curly",
        "long",
        {**TONES["brown"], "H": "2a1d17", "h": "4a352a", "C": "2b2b33", "c": "1c1c22", **legs("4a4f5c", "363a45", "6a4632")},
        glasses=True,
    ),
    # Psychology: long brown hair, green cardigan.
    "psychologist": person(
        "long",
        "long",
        {**TONES["light"], "H": "6b4026", "h": "8a5634", "C": "6f8f5a", "c": "56724a", **legs("3c4a6a", "2c3850", "e8e2d4")},
    ),
    # Art: pink-dyed bun, paint-yellow shirt (sketchbook in hand, drawn as an effect in game).
    "artist": person(
        "bun",
        "tee",
        {**TONES["dark"], "H": "d36a9a", "h": "ef95bd", "C": "e8b33a", "c": "c48f22", **legs("5a4a7a", "463a60", "f2efe6")},
    ),
    # Engineering: short hair, glasses, grey hoodie.
    "engineer": person(
        "short",
        "long",
        {**TONES["light"], "H": "3a2a1f", "h": "5a4030", "C": "7d838c", "c": "60666e", **legs("2f3a52", "222b3d", "1d1b21")},
        glasses=True,
    ),
    # Alternative musician: beanie, long hair, red flannel.
    "musician": person(
        "beanie",
        "flannel",
        {**TONES["tan"], "H": "1f1a17", "h": "3a302a", "Q": "3d5a3a", "q": "2c442a", "C": "b8332b", "c": "8c2620", "A": "2b2b33", **legs("2b2b33", "1c1c22", "6a4632")},
    ),
    # Competitive pool player: short hair, yellow tank-style tee, shorts.
    "pool_player": person(
        "short",
        "tee",
        {**TONES["dark"], "H": "15110f", "h": "2e2620", "C": "f2c14e", "c": "c8902c", **legs("3c5a8a", "2c4468", "f2efe6", shorts_skin="7a4b30")},
    ),
    # Sleepy student: curly hair, blue hoodie.
    "sleepy": person(
        "curly",
        "long",
        {**TONES["tan"], "H": "4a3020", "h": "6a4a32", "C": "3f6fa8", "c": "2f5585", **legs("5a5a62", "45454c", "e8e2d4")},
    ),
    # Mysterious vampire enthusiast: long black hair, black clothes with a wine-red accent.
    "vampire_fan": person(
        "long",
        "apron",
        {**skin("f4dccb", "dcbfaa"), "H": "120f14", "h": "2a2430", "C": "1d1b21", "c": "121015", "A": "6e1f33", "m": "6e1f33", **legs("1d1b21", "121015", "121015")},
    ),
}

# --- Lestat de Lioncourt ---------------------------------------------------------------------
# A guest who only shows up when Luís wears a vampire outfit (src/features/games/uba/content.ts
# LESTAT). His own costume, after the owner's reference: wavy blond hair, pale skin, a white
# jabot, a navy coat with red trim and white braid (X), a red sash (A) and long coat tails over
# dark trousers and boots.
LESTAT_BODY: dict[str, Frame] = {
    "down": [
        "....OWWWWWWO....",
        "...OCRWWWWRCO...",
        "..OCcXRWWRXcCO..",
        "..OcOCXRRXCOcO..",
        "..OSOAAAAAAOSO..",
        "...OO111111OO...",
    ],
    "up": [
        "....OCCCCCCO....",
        "...OCCXCCXCCO...",
        "..OCcCXCCXCcCO..",
        "..OcOXCCCCXOcO..",
        "..OSOAAAAAAOSO..",
        "...OOCCCCCCOO...",
    ],
    "left": [
        ".....OWWWCO.....",
        "....OWWRCCCO....",
        "....ORXCCcCO....",
        "....OCccCcCO....",
        "....OASSAAO.....",
        ".....O1111CO....",
    ],
}
#: The coat's tails over the hips (front: open over the trousers; side: behind him).
LESTAT_TAILS: dict[str, Frame] = {
    "front": ["...OCR1111RCO...", "...OCR1gg1RCO..."],
    "side": [".....OC11CCO....", ".....OC11vCO...."],
}


def _with_brows(rows: Frame, view: str) -> Frame:
    """Darker brows over the eyes (b): a firmer, less delicate face."""
    rows = list(rows)
    if view == "down":
        rows[6] = rows[6][:4] + "bb" + rows[6][6:10] + "bb" + rows[6][12:]
    else:
        rows[6] = rows[6][:3] + "bb" + rows[6][5:]
    return rows


def lestat() -> Human:
    heads = {view: _with_brows(HEADS["long"][view], view) for view in ("down", "left")}
    heads["up"] = back_of_head(HEADS["long"]["down"])
    palette = {
        **skin("f3e0d4", "dcc2b2"),
        "H": "c98f4e", "h": "e8bb78", "m": "b98d80", "E": "2a3a5a", "b": "8a5a30",
        "O": "1d1820", "G": "1d1b21",
        "C": "1f2a40", "c": "141c2c", "R": "b3242e", "W": "f4efe6", "X": "e6dcc4", "A": "c0453a",
        **legs("1b1f2a", "12151d", "141217"),
    }
    return Human({k: rgb(v) for k, v in palette.items()}, heads, LESTAT_BODY, skirt=LESTAT_TAILS)


#: Published sheets (relative to sprites/characters/).
SHEETS = {f"uba/{pid}/walk.png": human for pid, human in PATRONS.items()}
SHEETS["uba/lestat/walk.png"] = lestat()


def build(root: Path) -> list[Path]:
    written = []
    for rel, human in SHEETS.items():
        path = root / rel
        path.parent.mkdir(parents=True, exist_ok=True)
        render(human.frames(), human.palette, HUMAN_W, HUMAN_H).save(path)
        written.append(path)
    return written
