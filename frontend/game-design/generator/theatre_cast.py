"""The Théâtre des Vampires cast (docs/theatre.md) and Luís's Louis costume.

Original pixel-art interpretations in the game's shared 16×24 human template (cast.py): same
frame size, rows (down/left/right/up) and walk cycle as Luís, Babi and the tavern patrons.
They are PROVISIONAL sprites (the mission's doc lists them), drawn from general descriptions,
never traced from the series:

- Claudia: a Black young woman with dark, curly, full hair; a knee-length yellow 1940s dress
  with short sleeves and a sash, a small red spot on the chest; barefoot (the owner's
  references);
- Madeleine: a fair-skinned redhead, curly hair pinned up; a light blue V-neck blouse with
  long sleeves and a knee-length burgundy skirt; barefoot (the owner's references);
- Santiago: the showman (the owner's references): pale, green eyes, blond hair slicked back
  from a high forehead, a smile with a fang; a black tailcoat and a cape lined in red, a high
  white collar and a striped cravat, a red brocade waistcoat crossed by leather straps with
  gold buckles, dark striped trousers;
- Armand (the owner's references): brown skin, dark wavy hair down to the neck, small round
  glasses with red lenses; a black turtleneck, a striped orange scarf hanging open, a long
  brown tweed overcoat and dark trousers;
- Louis (Luís's costume in the theatre, then the "Louis de Pointe du Lac" outfit): Luís himself
  (his head, hair, brows and fangs, as in "Vampiro russo") in small oval glasses with red
  lenses and a thin gold frame, a burgundy pinstripe three-piece suit, a white collar and a red
  tie (the owner's references).

Lestat reuses the tavern's sheet (uba_cast.lestat). The audience is a sheet of seated
spectators seen from behind (sprites/theatre/audience.png).
"""

from __future__ import annotations

from pathlib import Path

from PIL import Image

from cast import HUMAN_H, HUMAN_W, LUIS_SKIN, RUSSIAN, Frame, Gown, Human, _knee_length, render
from pixel import Canvas, rgb
from uba_cast import BODIES, HEADS, _with_brows, back_of_head, legs, skin

PALE = skin("efd9c9", "d6bcac")

#: Luís in a burgundy pinstripe suit (`C`, stripes `c`) and waistcoat, a white collar (`W`) and a
#: red tie (`T`, a light dot `t`).
LOUIS_BODY: dict[str, Frame] = {
    "down": [
        "....OCWTTWCO....",
        "...OCCcTTcCCO...",
        "..OCCcCTtCcCCO..",
        "..OCOcCTtCcOCO..",
        "..OSOcCCCCcOSO..",
        "...OOCcCCcCOO...",
    ],
    "up": [
        "....OCCCCCCO....",
        "...OCCcCCcCCO...",
        "..OCCCcCCcCCCO..",
        "..OCOCcCCcCOCO..",
        "..OSOCcCCcCOSO..",
        "...OOCcCCcCOO...",
    ],
    "left": [
        ".....OWWCCO.....",
        "....OTWCCcCO....",
        "....OTCCcCCO....",
        "....OCCcCCcO....",
        "....OCSScCO.....",
        ".....OCcCCO.....",
    ],
}


def _louis_heads() -> dict[str, Frame]:
    """Luís's own head (from "Vampiro russo") with small oval red glasses in a gold frame."""
    heads = {view: list(rows) for view, rows in RUSSIAN.heads.items()}
    heads["down"][7] = "..OsGLLGGLLGsO.."
    heads["left"][7] = "..OSLLGssHHHO..."
    return heads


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


# Claudia's yellow dress: short sleeves (her arms show), a darker sash, a red spot on the chest.
CLAUDIA_BODY: dict[str, Frame] = {
    "down": [
        "....OYSSSSYO....",
        "...OYYYSSYYYO...",
        "..OYyYYYYdYyYO..",
        "..OSOYYYYYYOSO..",
        "..OSOyyyyyyOSO..",
        "...OOYYYYYYOO...",
    ],
    "up": [
        "....OYYYYYYO....",
        "...OYYYYYYYYO...",
        "..OYyYYYYYYyYO..",
        "..OSOYYYYYYOSO..",
        "..OSOyyyyyyOSO..",
        "...OOYYYYYYOO...",
    ],
    "left": [
        ".....OYSSYO.....",
        "....OYYYYYYO....",
        "....OYdYYyYO....",
        "....OYSSYyYO....",
        "....OySSyyO.....",
        ".....OYYYYO.....",
    ],
}
#: Madeleine's light blue blouse (long sleeves, a V neck) tucked into her burgundy skirt.
MADELEINE_BODY: dict[str, Frame] = {
    "down": [
        "....OLSSSSLO....",
        "...OLLLSSLLLO...",
        "..OLlLLLLLLlLO..",
        "..OLOLLLLLLOLO..",
        "..OSOPPPPPPOSO..",
        "...OOPPPPPPOO...",
    ],
    "up": [
        "....OLLLLLLO....",
        "...OLLLLLLLLO...",
        "..OLlLLLLLLlLO..",
        "..OLOLLLLLLOLO..",
        "..OSOPPPPPPOSO..",
        "...OOPPPPPPOO...",
    ],
    "left": [
        ".....OLSSLO.....",
        "....OLLLLLLO....",
        "....OLLLLlLO....",
        "....OLLLLlLO....",
        "....OPSSPpO.....",
        ".....OPPPPO.....",
    ],
}


def _hem(c: str, f: str) -> dict[str, dict[str, Frame]]:
    """A knee-length skirt in colour `c` (folds `f`): her bare legs and feet below."""
    front = [f"..O{c}{c}{f}{c}{c}{c}{c}{f}{c}{c}O..", f".O{c}{c}{c}{f}{c}{c}{c}{c}{f}{c}{c}{c}O.", ".OOOOOOOOOOOOOO."]
    side = [f"...O{c}{c}{f}{c}{c}{c}O.....", f"..O{c}{c}{c}{c}{f}{c}{c}{c}O....", "..OOOOOOOOOO...."]
    return _knee_length(front, side)


def _barefoot(tone: str, shade_: str) -> dict[str, str]:
    """Legs and feet in her skin (the hem hides everything above the knee)."""
    return {"3": tone, "r": shade_, "4": tone}


def claudia() -> Human:
    pal = _palette({"S": "8d5a3b", "s": "6f4329", "H": "1f1512", "h": "3a2820", "E": "1a0f0c", "m": "6e3a33", "Y": "eed27a", "y": "c9a94e", "d": "a8202c", **_barefoot("8d5a3b", "6f4329")})
    return Gown(pal, _heads("curly"), CLAUDIA_BODY, _hem("Y", "y"))


def madeleine() -> Human:
    pal = _palette({**PALE, "H": "b4532a", "h": "d9733f", "E": "4a6a8a", "m": "b0524e", "L": "93b6dc", "l": "6f93bd", "P": "7a2236", "p": "5c1828", **_barefoot("efd9c9", "d6bcac")})
    return Gown(pal, _heads("bun"), MADELEINE_BODY, _hem("P", "p"))


#: Slicked-back hair over a high forehead (combed streaks `h`), green eyes, a fanged smile (`F`).
SANTIAGO_HEAD: dict[str, Frame] = {
    "down": [
        "................",
        ".....OOOOOO.....",
        "....OHhHhHHO....",
        "...OHhHhHhHHO...",
        "...OHSSSSSSHO...",
        "...OSSSSSSSSO...",
        "..OsSSSSSSSSsO..",
        "..OsSESSSSESsO..",
        "...OSSSSSSSSO...",
        "...OSSmmFmSSO...",
        "....OOSSSSOO....",
    ],
    "left": [
        "................",
        ".....OOOOOO.....",
        "....OHhHhHHO....",
        "...OHhHhHhHHO...",
        "...OSSSHHHHHO...",
        "...OSSSSHHHHO...",
        "...OSSSSsHHHO...",
        "..OSESSssHHHO...",
        "...OSSSSSHHHO...",
        "...OmFSSSSHO....",
        "....OOSSSOO.....",
    ],
}
#: Black tailcoat (`K`) and the cape's red lining (`D`) at the shoulders, white collar (`W`)
#: and striped cravat (`w`), red waistcoat (`R`) under leather straps (`T`) and gold buckles (`Y`).
SANTIAGO_BODY: dict[str, Frame] = {
    "down": [
        "....OKWwwWKO....",
        "..ODKKRwwRKKDO..",
        "..ODKTRRRRTKDO..",
        "..OKOTTYYTTOKO..",
        "..OSORTYYTROSO..",
        "...OOKRRRRKOO...",
    ],
    "up": [
        "....OKKKKKKO....",
        "..ODKKKKKKKKDO..",
        "..ODDKKKKKKDDO..",
        "..OKODKKKKDOKO..",
        "..OSODKKKKDOSO..",
        "...OODDKKDDOO...",
    ],
    "left": [
        ".....OWwWKO.....",
        "....ORwRKKDO....",
        "....OTRRKKDO....",
        "....OYTKKKDO....",
        "....OSSTKDO.....",
        ".....OKKKKO.....",
    ],
}
#: The coat's tails (and the cape behind them) over the striped trousers.
SANTIAGO_TAILS: dict[str, Frame] = {
    "front": ["...OK111111KO...", "...OKk1gg1kKO..."],
    "side": [".....OK11KDO....", ".....OK1vKDO...."],
}


def santiago() -> Human:
    pal = _palette({**PALE, "H": "e3cf8a", "h": "f4e6b4", "E": "4f8a4a", "m": "8a3a3a", "F": "fbf6ea", "K": "1d1a22", "k": "2e2935", "D": "a01c2a", "W": "efe9dc", "w": "6e6c78", "R": "8a1f2a", "T": "2a1a14", "Y": "d4b04a", **legs("3e3c48", "26242c", "121015")})
    return Human(pal, SANTIAGO_HEAD | {"up": back_of_head([r.replace("F", "m") for r in SANTIAGO_HEAD["down"]])}, SANTIAGO_BODY, skirt=SANTIAGO_TAILS)


def _armand_head(rows: Frame, view: str) -> Frame:
    """His round glasses: red lenses (`L`) in a thin gold frame (`G`) over the eyes."""
    rows = list(rows)
    if view == "down":
        # Waves (`h`) through the dark hair.
        waves = {
            2: "....OHhHHhHO....",
            3: "...OHhHHhHHhO...",
            4: "...OHHhHHhHHO...",
            5: "..OHhSSSSSShHO..",
            8: "..OhSSSSSSSShO..",
            9: "..OHhSSmmSShHO..",
            10: "..OhHOSSSSOHhO..",
        }
        rows[7] = "..OHGLGSSGLGHO.."
    else:
        waves = {
            2: "....OHhHHhHO....",
            3: "...OHhHHHhHHO...",
            5: "...OHHhHHHhHHO..",
            8: "...OSSSHhHHhHO..",
            10: "....OOSOHhHHhHO.",
        }
        rows[7] = "..OSLGSHHhHHHO.."
    for i, row in waves.items():
        rows[i] = row
    return rows


#: Black turtleneck (`K`) between the coat's lapels, the orange scarf (`A`, stripes `a`) hanging
#: open, the tweed overcoat (`C`, flecks `c`), hands in its pockets.
ARMAND_BODY: dict[str, Frame] = {
    "down": [
        "....OCKKKKCO....",
        "...OCcAKKACcO...",
        "..OCcCAKKaCcCO..",
        "..OcOCAKKACOcO..",
        "..OCOCaKKACOCO..",
        "...OOCAKKACOO...",
    ],
    "up": [
        "....OCCCCCCO....",
        "...OCCCCCCCCO...",
        "..OCcCCCCCCcCO..",
        "..OcOCCcCCCOcO..",
        "..OCOCCCCcCOCO..",
        "...OOCCCCCCOO...",
    ],
    "left": [
        ".....OKKCCO.....",
        "....OAKCCCCO....",
        "....OAKCCcCO....",
        "....OaCccCcO....",
        "....OCCCCcO.....",
        ".....OCCCCO.....",
    ],
}
#: The overcoat goes on past the hips, open over the trousers.
ARMAND_COAT: dict[str, Frame] = {
    "front": ["...OCc1111cCO...", "...OCC1gg1CCO..."],
    "side": [".....OCCCCO.....", ".....OCcCCO....."],
}


def armand() -> Human:
    pal = _palette({"S": "a8714a", "s": "8a5634", "H": "221a16", "h": "4a3a2e", "E": "1a1412", "m": "6e3a30", "G": "c9a24e", "L": "b0323c", "C": "6a5240", "c": "4a3a2c", "K": "1a181d", "A": "c8742c", "a": "8a4a1e", **legs("34302c", "24201c", "16130f")})
    down = _armand_head(HEADS["long"]["down"], "down")
    heads = {
        "down": down,
        "left": _armand_head(HEADS["long"]["left"], "left"),
        "up": back_of_head([r.replace("L", "H").replace("G", "H") for r in down]),
    }
    return Human(pal, heads, ARMAND_BODY, skirt=ARMAND_COAT)


def louis() -> Human:
    pal = _palette(legs("6e1f2e", "8e4a58", "1d1820"))
    pal |= {**LUIS_SKIN, "G": rgb("c9a24e"), "L": rgb("b0323c"), "C": rgb("6e1f2e"), "c": rgb("8e4a58"), "W": rgb("f2eee6"), "T": rgb("a3182a"), "t": rgb("e8c8c8")}
    return Human(pal, _louis_heads(), LOUIS_BODY)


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
