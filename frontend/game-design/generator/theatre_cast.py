"""The Théâtre des Vampires cast (docs/theatre.md) and Luís's Louis costume.

Original pixel-art interpretations in the game's shared 16×24 human template (cast.py): same
frame size, rows (down/left/right/up) and walk cycle as Luís, Babi and the tavern patrons.
They are PROVISIONAL sprites (the mission's doc lists them), drawn from general descriptions,
never traced from the series:

- Claudia: long dark hair, a dark teal 1940s dress with a white collar;
- Madeleine: fair hair in an updo, a wine-red dress, red lips;
- Santiago: long black hair, black clothes and a blood-red waistcoat;
- Armand: short auburn hair, a cream coat, an unreadable face;
- Louis (Luís's costume in the theatre, then the "Louis de Pointe du Lac" outfit): short dark
  wavy hair, pale skin, green eyes, a brown period coat with tails, white shirt, grey cravat.

Lestat reuses the tavern's sheet (uba_cast.lestat). The audience is a sheet of seated
spectators seen from behind (sprites/theatre/audience.png).
"""

from __future__ import annotations

from pathlib import Path

from PIL import Image

from cast import HUMAN_H, HUMAN_W, Frame, Human, render
from pixel import Canvas, rgb
from uba_cast import BODIES, HEADS, _with_brows, back_of_head, legs, skin

PALE = skin("efd9c9", "d6bcac")

DRESS_BODY: dict[str, Frame] = {
    "down": [
        "....OCWWWWCO....",
        "...OCCCWWCCCO...",
        "..OCcCCCCCCcCO..",
        "..OSOCCCCCCOSO..",
        "..OSOCCCCCCOSO..",
        "...OOCCCCCCOO...",
    ],
    "up": [
        "....OCCCCCCO....",
        "...OCCCCCCCCO...",
        "..OCcCCCCCCcCO..",
        "..OSOCCCCCCOSO..",
        "..OSOCCCCCCOSO..",
        "...OOCCCCCCOO...",
    ],
    "left": [
        ".....OCWWCO.....",
        "....OCCCCCCO....",
        "....OCCCCcCO....",
        "....OCSSCcCO....",
        "....OCSSCcO.....",
        ".....OCCCCO.....",
    ],
}
#: The dress below the waist, down to mid-calf: only the shoes (and a little leg) show.
DRESS_SKIRT: dict[str, Frame] = {
    "front": ["....OCCCCCCO....", "...OCcCCCCcCO...", "...OCCCCCCCCO...", "...OOOOOOOOOO..."],
    "side": [".....OCCCCO.....", "....OCCCCcCO....", "....OCCCCCCO....", "....OOOOOOOO...."],
}

LOUIS_BODY: dict[str, Frame] = {
    "down": [
        "....OCWWWWCO....",
        "...OCCWkkWCCO...",
        "..OCcCWkkWCcCO..",
        "..OcOCCkkCCOcO..",
        "..OSOCCCCCCOSO..",
        "...OO111111OO...",
    ],
    "up": [
        "....OCCCCCCO....",
        "...OCCCCCCCCO...",
        "..OCcCCCCCCcCO..",
        "..OcOCCCCCCOcO..",
        "..OSOCCCCCCOSO..",
        "...OOCCCCCCOO...",
    ],
    "left": [
        ".....OWWWCO.....",
        "....OWkCCCCO....",
        "....OkCCCcCO....",
        "....OCccCcCO....",
        "....OCSSCcO.....",
        ".....O1111CO....",
    ],
}
#: The coat's tails over the hips.
COAT_TAILS: dict[str, Frame] = {
    "front": ["...OCc1111cCO...", "...OCc1gg1cCO..."],
    "side": [".....OC11CCO....", ".....OC11vCO...."],
}


def _heads(style: str, brows: bool = False) -> dict[str, Frame]:
    heads = {view: HEADS[style][view] for view in ("down", "left")}
    if brows:
        heads = {view: _with_brows(rows, view) for view, rows in heads.items()}
    heads["up"] = back_of_head(HEADS[style]["down"])
    return heads


def _palette(colors: dict[str, str]) -> dict[str, tuple[int, int, int, int]]:
    pal = {k: rgb(v) for k, v in colors.items()}
    pal.setdefault("O", rgb("1d1820"))
    pal.setdefault("G", rgb("1d1b21"))
    pal.setdefault("b", rgb("3a2620"))
    return pal


def claudia() -> Human:
    pal = _palette({**PALE, "H": "2b1a17", "h": "4a2e26", "E": "4a2e20", "m": "9a3a3a", "C": "2f4f5a", "c": "233d46", "W": "f2ede2", **legs("e8dccb", "cfc2b0", "1d1b21")})
    return Human(pal, _heads("long"), DRESS_BODY, skirt=DRESS_SKIRT)


def madeleine() -> Human:
    pal = _palette({**PALE, "H": "d8b46a", "h": "f0d58e", "E": "3a4a6a", "m": "b0242e", "C": "7a1f33", "c": "5c1626", "W": "efe3c8", **legs("e8dccb", "cfc2b0", "4a1420")})
    return Human(pal, _heads("bun"), DRESS_BODY, skirt=DRESS_SKIRT)


def santiago() -> Human:
    pal = _palette({**PALE, "H": "15121a", "h": "2e2834", "E": "1a1418", "m": "6e1f33", "C": "1d1b21", "c": "121015", "A": "8a1a26", **legs("1d1b21", "121015", "121015")})
    return Human(pal, _heads("long", brows=True), {view: BODIES["apron"][view] for view in ("down", "up", "left")})


def armand() -> Human:
    pal = _palette({**PALE, "H": "7a3b22", "h": "a0552f", "E": "2a1a14", "m": "a06a60", "C": "cdbb9a", "c": "a99878", **legs("4a3a30", "3a2c24", "2a1e18")})
    body = {view: BODIES["long"][view] for view in ("down", "left")}
    body["up"] = body["down"]
    return Human(pal, _heads("short", brows=True), body)


def louis() -> Human:
    pal = _palette({**PALE, "H": "2a1b17", "h": "4a3226", "E": "3f6b4a", "m": "8a4a44", "C": "5a3e2e", "c": "40291f", "W": "f2ede2", "k": "6b6b74", **legs("24222a", "18161c", "141217")})
    return Human(pal, _heads("short", brows=True), LOUIS_BODY, skirt=COAT_TAILS)


#: Published sheets (relative to sprites/characters/).
SHEETS = {
    "theatre/claudia/walk.png": claudia,
    "theatre/madeleine/walk.png": madeleine,
    "theatre/santiago/walk.png": santiago,
    "theatre/armand/walk.png": armand,
    "luis/louis/walk.png": louis,
}


# --- the audience: seated spectators seen from behind (16×16 frames) -----------------------------
AUDIENCE_LOOKS = [
    # hair, hat (None, "top", "feather", "veil"), coat
    ("2a1d1a", "top", "1d1b21"),
    ("d8b46a", "feather", "5c1626"),
    ("15121a", None, "2f3a4a"),
    ("7a3b22", "veil", "1d1b21"),
    ("c9c3ba", None, "3a2c3a"),
    ("4a2e26", "top", "2b2b33"),
]
AUDIENCE_FRAMES = len(AUDIENCE_LOOKS) + 2  # + two clapping frames


def _spectator(hair: str, hat: str | None, coat: str, clap: int = -1) -> Canvas:
    cv = Canvas(16, 16)
    o = rgb("1d1820")
    c = rgb(coat)
    cv.ellipse(2, 9, 12, 8, o)
    cv.ellipse(3, 10, 10, 7, c)
    cv.ellipse(4, 2, 8, 9, o)
    cv.ellipse(5, 3, 6, 7, rgb(hair))
    cv.px(6, 4, rgb(hair, 255))
    if hat == "top":
        cv.rect(4, 0, 8, 2, o)
        cv.rect(5, 0, 6, 3, rgb("1d1b21"))
        cv.hline(4, 3, 8, rgb("2b2b33"))
    elif hat == "feather":
        cv.rect(5, 2, 6, 2, rgb("8a1a26"))
        cv.line(10, 2, 13, 0, rgb("efe3c8"))
    elif hat == "veil":
        cv.rect(4, 2, 8, 2, rgb("1d1b21"))
        for x in range(4, 12, 2):
            cv.px(x, 4, rgb("2b2b33"))
    if clap >= 0:
        # Hands up, clapping (two frames: apart / together).
        skin_ = rgb("efd9c9")
        gap = 3 if clap == 0 else 1
        cv.rect(8 - gap - 2, 6, 2, 3, skin_)
        cv.rect(8 + gap, 6, 2, 3, skin_)
    return cv


def audience_sheet() -> Image.Image:
    frames = [_spectator(*look) for look in AUDIENCE_LOOKS]
    frames += [_spectator(*AUDIENCE_LOOKS[0], clap=0), _spectator(*AUDIENCE_LOOKS[0], clap=1)]
    sheet = Image.new("RGBA", (16 * len(frames), 16), (0, 0, 0, 0))
    for i, f in enumerate(frames):
        sheet.alpha_composite(f.im, (i * 16, 0))
    return sheet


def build(char_root: Path, sprite_dir: Path) -> list[Path]:
    written = []
    for rel, make in SHEETS.items():
        human = make()
        path = char_root / rel
        path.parent.mkdir(parents=True, exist_ok=True)
        render(human.frames(), human.palette, HUMAN_W, HUMAN_H).save(path)
        written.append(path)
    sprite_dir.mkdir(parents=True, exist_ok=True)
    path = sprite_dir / "audience.png"
    audience_sheet().save(path, optimize=True)
    written.append(path)
    return written
