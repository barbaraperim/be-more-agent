"""Character cast spritesheets: Luís (finn + russian), Princess Babi and the three cats.

Humans use 16x24 frames (same scale as the 16 px tiles), cats use 16x16.

Every sheet uses the same layout:
    rows    = down, left, right, up
    columns = idle, step A, passing, step B

Accessory overlays (cap, sunglasses, crown) use the exact same layout and are drawn on top
of the base sprite by the game, frame by frame.

Run `python3 frontend/game-design/generator/build_cast.py` to regenerate the PNGs.
Hand-drawn replacements only need to keep the frame size and the layout.
"""

from __future__ import annotations

from pathlib import Path

from PIL import Image

from pixel import rgb

HUMAN_W, HUMAN_H = 16, 24
CAT_W, CAT_H = 16, 16
ORDER = ["down", "left", "right", "up"]
CLEAR = (0, 0, 0, 0)

Frame = list[str]


def mirror(frame: Frame) -> Frame:
    return [row[::-1] for row in frame]


def check(frame: Frame, w: int, h: int) -> Frame:
    assert len(frame) == h, (len(frame), frame)
    for row in frame:
        assert len(row) == w, (len(row), row)
    return frame


# =========================================================================================
# Humans: head (11 rows) + body (6 rows) + legs (7 rows)
# =========================================================================================

# Leg templates. Letters are roles, mapped per character:
#   1 hip/shorts  g hip shade  v side hip stripe  2 thigh  q thigh outer edge
#   3 shin        r shin outer edge               4 shoe/boot
LEGS_FRONT = {
    "stand": [
        "....O111111O....",
        "....O11gg11O....",
        "....Oq2OO2qO....",
        "....Or3OO3rO....",
        "....O44OO44O....",
        "....O44OO44O....",
        ".....OO..OO.....",
    ],
    "a": [
        "....O111111O....",
        "....O11gg11O....",
        "....Oq2OO2qO....",
        "....Or3O.O44O...",
        "....O44O.OOO....",
        "....O44O........",
        ".....OO.........",
    ],
    "b": [
        "....O111111O....",
        "....O11gg11O....",
        "....Oq2OO2qO....",
        "...O44O.O3rO....",
        "....OOO.O44O....",
        "........O44O....",
        ".........OO.....",
    ],
}
LEGS_SIDE = {
    "stand": [
        ".....O1111O.....",
        ".....O11v1O.....",
        ".....O22q2O.....",
        ".....O33r3O.....",
        ".....O4444O.....",
        "....O44444O.....",
        ".....OOOOO......",
    ],
    "a": [
        ".....O1111O.....",
        "....O11O11O.....",
        "...O2qO.O2qO....",
        "...O3rO.O3rO....",
        "..O444O.O44O....",
        "..OOOO..OOOO....",
        "................",
    ],
    "b": [
        ".....O1111O.....",
        ".....O11v1O.....",
        "....Oq2O2qO.....",
        "....O3rOO3rO....",
        "...O444OO44O....",
        "...OOOO.OOOO....",
        "................",
    ],
}

# Walk cycle: idle, step A, passing (neutral), step B.
CYCLE = ["stand", "a", "stand", "b"]
CYCLE_UP = ["stand", "b", "stand", "a"]


class Human:
    """A human character assembled from head/body rows and the shared leg templates."""

    def __init__(
        self,
        palette: dict[str, tuple[int, int, int, int]],
        heads: dict[str, Frame],
        bodies: dict[str, Frame],
        skirt: dict[str, Frame] | None = None,
    ) -> None:
        self.palette = {".": CLEAR, **palette}
        self.heads = heads
        self.bodies = bodies
        self.skirt = skirt or {}

    def legs(self, view: str, step: str) -> Frame:
        rows = list((LEGS_SIDE if view == "left" else LEGS_FRONT)[step])
        key = "side" if view == "left" else "front"
        if key in self.skirt:  # a skirt replaces the hip rows
            rows[: len(self.skirt[key])] = self.skirt[key]
        return rows

    def frames(self) -> dict[str, list[Frame]]:
        out: dict[str, list[Frame]] = {}
        for direction in ORDER:
            view = "left" if direction in ("left", "right") else direction
            cycle = CYCLE_UP if direction == "up" else CYCLE
            frames = [
                check(self.heads[view] + self.bodies[view] + self.legs(view, s), HUMAN_W, HUMAN_H)
                for s in cycle
            ]
            out[direction] = [mirror(f) for f in frames] if direction == "right" else frames
        return out


# --- Luís (shared face colours) ---------------------------------------------------------

LUIS_SKIN = {
    "O": rgb("2e2a33"),
    "S": rgb("e8b28a"),
    "s": rgb("c88b66"),
    "E": rgb("231816"),
    "H": rgb("33241f"),
    "h": rgb("4d3830"),
    "B": rgb("2b1c17"),  # thick eyebrows
    "p": rgb("e48f80"),  # blush
    "m": rgb("7a3530"),  # mouth
    "F": rgb("ffffff"),  # fangs
}

FINN = Human(
    palette={
        **LUIS_SKIN,
        "W": rgb("f6f6f2"),
        "w": rgb("cfd6df"),
        "C": rgb("2aa7df"),
        "c": rgb("1b82b8"),
        "G": rgb("62b545"),
        "j": rgb("3f8a2c"),
        "1": rgb("2b4fb2"),
        "g": rgb("1f3a86"),
        "v": rgb("1f3a86"),
        "2": rgb("e8b28a"),
        "q": rgb("e8b28a"),
        "3": rgb("f4f4f0"),
        "r": rgb("f4f4f0"),
        "4": rgb("24222b"),
    },
    heads={
        "down": [
            "...OO......OO...",
            "..OWWOOOOOOWWO..",
            "..OWWWWWWWWWWO..",
            "..OWWWWWWWWWwO..",
            "..OWWSHHSSSWwO..",
            "..OWSBBSSBBSwO..",
            "..OWSSSSSSSSwO..",
            "..OWSESSSSESwO..",
            "..OWSpSSSSpSwO..",
            "...OWSSmmSSWO...",
            "....OOWWWWOO....",
        ],
        "up": [
            "...OO......OO...",
            "..OWWOOOOOOWWO..",
            "..OWWWWWWWWWWO..",
            "..OWWWWWWWWWwO..",
            "..OWWWWWWWWWwO..",
            "..OWWWWWWWWWwO..",
            "..OWWWWWWWWWwO..",
            "..OWWWWWWWWWwO..",
            "..OwWWWWWWWWwO..",
            "...OwWWWWWWwO...",
            "....OOwwwwOO....",
        ],
        "left": [
            "....OO....OO....",
            "...OWWOOOOwwO...",
            "..OWWWWWWWWWWO..",
            "..OWWWWWWWWWwO..",
            "..OSHHWWWWWWwO..",
            "..OBBSSWWWWWwO..",
            ".OSSSSSWWWWWwO..",
            "..OESSSWWWWWwO..",
            "..OSpSSWWWWWwO..",
            "..OmSSSWWWWwO...",
            "...OOSSOWWOO....",
        ],
    },
    bodies={
        "down": [
            "....OCGCCGCO....",
            "...OCCGCCGCCO...",
            "..OCcCGCCGCcCO..",
            "..OSOCCCCCCOSO..",
            "..OSOCCCCCCOSO..",
            "...OO111111OO...",
        ],
        "up": [
            "....OCGGGGCO....",
            "...OCGjjjjGCO...",
            "..OCcGGGGGGcCO..",
            "..OSOGGGGGGOSO..",
            "..OSOjGGGGjOSO..",
            "...OO111111OO...",
        ],
        "left": [
            ".....OCCCCOGO...",
            "....OCCCCCOGGO..",
            "....OCGCCcOGGO..",
            "....OCSSCcOGjO..",
            "....OCSSCcOjO...",
            ".....O1111O.....",
        ],
    },
)

RUSSIAN = Human(
    palette={
        **LUIS_SKIN,
        "D": rgb("272a36"),  # tracksuit
        "d": rgb("1a1c25"),
        "L": rgb("3d4152"),  # high collar
        "z": rgb("a3a9b6"),  # zip
        "Z": rgb("eef0f4"),  # white stripes
        "1": rgb("272a36"),
        "g": rgb("1a1c25"),
        "v": rgb("eef0f4"),
        "2": rgb("272a36"),
        "q": rgb("eef0f4"),
        "3": rgb("272a36"),
        "r": rgb("eef0f4"),
        "4": rgb("15161b"),
    },
    heads={
        "down": [
            "................",
            ".....OOOOOO.....",
            "....OHHHHHHO....",
            "...OHHhHHhHHO...",
            "...OHHHHHHHHO...",
            "...OHSSSSSSHO...",
            "..OsHBBSSBBHsO..",
            "..OsSESSSSESsO..",
            "...OSSSSSSSSO...",
            "...OSSmmmmSSO...",
            "....OSFSSFSO....",
        ],
        "up": [
            "................",
            ".....OOOOOO.....",
            "....OHHHHHHO....",
            "...OHHhHHhHHO...",
            "...OHHHHHHHHO...",
            "...OHHHHHHHHO...",
            "..OsHHHHHHHHsO..",
            "..OsHHHHHHHHsO..",
            "...OHHHHHHHHO...",
            "...OSSHHHHSSO...",
            "....OOSSSSOO....",
        ],
        "left": [
            "................",
            ".....OOOOOO.....",
            "....OHHHHHHO....",
            "...OHHHHhHHHO...",
            "...OHHHHHHHHO...",
            "...OSSSHHHHHO...",
            "...OBBSSsHHHO...",
            "..OSESSssHHHO...",
            "...OSSSSSHHHO...",
            "...OmFSSSSHO....",
            "....OOSSSOO.....",
        ],
    },
    bodies={
        "down": [
            "....ODLLLLDO....",
            "...ODDDzDDDDO...",
            "..OZDDDzDDDDZO..",
            "..OZODDzDDDOZO..",
            "..OSODDzDDDOSO..",
            "...OOddddddOO...",
        ],
        "up": [
            "....ODLLLLDO....",
            "...ODDDDDDDDO...",
            "..OZDDDDDDDDZO..",
            "..OZODDDDDDOZO..",
            "..OSODDDDDDOSO..",
            "...OOddddddOO...",
        ],
        "left": [
            ".....OLLDDO.....",
            "....OzDDDDDO....",
            "....OzDZDDdO....",
            "....OzDZDDdO....",
            "....ODSSDDdO....",
            ".....OddddO.....",
        ],
    },
)

# Luís after his clothes come off for the shower: short dark hair (no hat), bare skin.
# The game draws a mosaic censor over his hips, so nothing explicit is drawn here.
LUIS_SHOWER = Human(
    palette={
        **LUIS_SKIN,
        "1": rgb("e8b28a"),
        "g": rgb("c88b66"),
        "v": rgb("c88b66"),
        "2": rgb("e8b28a"),
        "q": rgb("c88b66"),
        "3": rgb("e8b28a"),
        "r": rgb("c88b66"),
        "4": rgb("c88b66"),
    },
    heads={
        "down": [
            "................",
            ".....OOOOOO.....",
            "....OHHHHHHO....",
            "...OHHhHHhHHO...",
            "...OHHHHHHHHO...",
            "...OHSSSSSSHO...",
            "..OsHBBSSBBHsO..",
            "..OsSESSSSESsO..",
            "...OSpSSSSpSO...",
            "...OSSSmmSSSO...",
            "....OOSSSSOO....",
        ],
        "up": RUSSIAN.heads["up"],
        "left": [
            "................",
            ".....OOOOOO.....",
            "....OHHHHHHO....",
            "...OHHHHhHHHO...",
            "...OHHHHHHHHO...",
            "...OSSSHHHHHO...",
            "...OBBSSsHHHO...",
            "..OSESSssHHHO...",
            "...OSpSSSHHHO...",
            "...OmSSSSSHO....",
            "....OOSSSOO.....",
        ],
    },
    bodies={
        "down": [
            "....OSSSSSSO....",
            "...OSSSSSSSSO...",
            "..OSSsSSSSsSSO..",
            "..OSOSSSSSSOSO..",
            "..OSOSSSSSSOSO..",
            "...OO111111OO...",
        ],
        "up": [
            "....OSSSSSSO....",
            "...OSSSSSSSSO...",
            "..OSSsSSSSsSSO..",
            "..OSOSSSsSSOSO..",
            "..OSOSSSsSSOSO..",
            "...OO111111OO...",
        ],
        "left": [
            ".....OSSSSO.....",
            "....OSSSSSO.....",
            "....OSSSSsO.....",
            "....OSsSSsO.....",
            "....OSsSSsO.....",
            ".....O1111O.....",
        ],
    },
)


def _sleeping_bag() -> Frame:
    """Luís asleep in his brown sleeping bag, seen from above: hood, face, stitched tube.
    16x40, drawn over the bed with its top-left on the lying sprite's frame."""
    top = [
        "....KKKKKKKK....",
        "..KKNNNYYNNNKK..",
        ".KNNYYYYYYYYNnK.",
        ".KNYKKKKKKKKYnK.",
        "KNYKHHhHHhHHKnnK",
        "KNYKHSSSSSSHKnnK",
        "KNYKSSSSSSSSKnnK",
        "KNYKSEESSEESKnnK",
        "KNYKSpSSSSpSKnnK",
        "KNYKSSSmSSSSKnnK",
        ".KNYKSSSSSSKYnK.",
        ".KNNYKKKKKKYNnK.",
    ]
    body = []
    for y in range(12, 38):
        row = list(".KYNNNNNNNdNnnK.")
        if y % 4 == 1:  # cross stitches over the seam
            row[9] = row[11] = "t"
        if y in (19, 28):  # soft folds of the padding
            row[3:9] = "nNnNnN"
        body.append("".join(row))
    end = [
        "..KYNNNNNNdNnK..",
        "...KKKKKKKKKK...",
    ]
    return check(top + body + end, HUMAN_W, 40)


SLEEPING_BAG_PALETTE = {
    ".": CLEAR,
    **LUIS_SKIN,
    "K": rgb("3b2414"),
    "N": rgb("8b5a2b"),
    "n": rgb("6b4320"),
    "Y": rgb("b07a45"),
    "d": rgb("4a2c14"),
    "t": rgb("d9b98a"),
}


def render_prop(frame: Frame, palette: dict) -> Image.Image:
    img = Image.new("RGBA", (len(frame[0]), len(frame)), CLEAR)
    for y, line in enumerate(frame):
        for x, ch in enumerate(line):
            img.putpixel((x, y), palette[ch])
    return img


BABI = Human(
    palette={
        "O": rgb("2e2a33"),
        "S": rgb("f1c5a3"),
        "E": rgb("1d1214"),
        "H": rgb("1c1418"),
        "h": rgb("3b2b33"),
        "p": rgb("eba3a0"),
        "m": rgb("7c3c3a"),  # dark lipstick
        "t": rgb("b98d7a"),  # fine-line tattoo
        "C": rgb("ece1ca"),  # cream blouse / skirt
        "c": rgb("cbbb9c"),
        "K": rgb("222027"),  # black corset
        "k": rgb("3c3943"),
        "1": rgb("ece1ca"),
        "g": rgb("cbbb9c"),
        "v": rgb("cbbb9c"),
        "2": rgb("f1c5a3"),
        "q": rgb("f1c5a3"),
        "3": rgb("1d1b21"),  # mid-calf boots
        "r": rgb("46424d"),
        "4": rgb("1d1b21"),
    },
    heads={
        "down": [
            "................",
            ".....OOOOOO.....",
            "....OHHHHHHO....",
            "...OHHhhHHHHO...",
            "...OHHHHHHHHO...",
            "..OHHHHHHHHHHO..",
            "..OHHSSSSSSHHO..",
            "..OHSESSSSESHO..",
            "..OHSpSSSSpSHO..",
            "..OHHSSmmSSHHO..",
            ".OHHHOSSSSOHHHO.",
        ],
        "up": [
            "................",
            ".....OOOOOO.....",
            "....OHHHHHHO....",
            "...OHHhhHHHHO...",
            "...OHHHHHHhHO...",
            "..OHHHHHHHHHHO..",
            "..OHhHHHHHHhHO..",
            "..OHHHHHHHHHHO..",
            "..OHHHHhHHHHHO..",
            "..OHHHHHHHHHHO..",
            ".OHHHHHHHHHHHHO.",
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
            "...OSpSHHHhHHO..",
            "...OmSSHHHHHHO..",
            "....OOSOHHHHHHO.",
        ],
    },
    bodies={
        "down": [
            ".OHHOCCccCCOHHO.",
            ".OHOCKKKKKKCOHO.",
            ".OHOSKKkKKKtOHO.",
            ".OHOSOKKKKOSOHO.",
            "..OOSOCCCCOSOO..",
            "..OCCCCCCCCCCO..",
        ],
        "up": [
            ".OHHHHHHHHHHHHO.",
            ".OHHHhHHHHhHHHO.",
            ".OSHHHHHHHHHHSO.",
            ".OSOHHHhHHHHOSO.",
            "..OOHOHHHHOHOO..",
            "..OCCCCCCCCCCO..",
        ],
        "left": [
            "....OCCOHHHHHHO.",
            "....OCKKKOHHHHO.",
            "....OSKKKOHHHHO.",
            "....OtKKKOHHHO..",
            "....OCCCCOOHHO..",
            "...OCCCCCCOO....",
        ],
    },
    skirt={
        "front": [
            "...OcCcCcCcCcO..",
            "....OOOOOOOOO...",
        ],
        "side": [
            "...OcCcCcCO.....",
            "....OOOOOO......",
        ],
    },
)

# --- Babi: pink gala gown (an outfit of her own) ----------------------------------------
# Same head, hair, skin and face as BABI; only the clothes change: a pink gown with puffed
# sleeves, a deeper pink sash and a knee-length skirt; her legs and pink shoes show below.
# Her crown (crown.png) works with it too. An original design for Babi, not any other character.


class Gown(Human):
    """A human whose skirt (and legs) come from `hem` per view and step."""

    def __init__(self, palette, heads, bodies, hem: dict[str, dict[str, Frame]]) -> None:
        super().__init__(palette, heads, bodies)
        self.hem = hem

    def legs(self, view: str, step: str) -> Frame:
        key = "side" if view == "left" else "front"
        if view == "up" and "back" in self.hem:
            key = "back"  # e.g. a costume beard only shows from the front
        return list(self.hem[key][step])


def _knee_length(front: Frame, side: Frame, back: Frame | None = None) -> dict[str, dict[str, Frame]]:
    """A knee-length skirt: its rows over the hips, then her legs and shoes (they walk)."""
    n = len(front)
    hem = {
        "front": {step: [*front, *LEGS_FRONT[step][n:]] for step in LEGS_FRONT},
        "side": {step: [*side, *LEGS_SIDE[step][len(side):]] for step in LEGS_SIDE},
    }
    if back is not None:
        hem["back"] = {step: [*back, *LEGS_FRONT[step][len(back):]] for step in LEGS_FRONT}
    return hem


_GOWN_FRONT = [
    "..OPPpPPPPpPPO..",
    ".OPPPpPPPPpPPPO.",
    ".OOOOOOOOOOOOOO.",
]
_GOWN_SIDE = [
    "...OPPpPPPO.....",
    "..OPPPPpPPPO....",
    "..OOOOOOOOOO....",
]


BABI_GOWN = Gown(
    palette={
        **BABI.palette,
        "P": rgb("f2a7c6"),  # pink gown
        "p": rgb("d986aa"),  # its folds
        "d": rgb("c2477e"),  # deeper pink sash
        "3": rgb("f1c5a3"),  # bare legs under the knee-length skirt
        "r": rgb("f1c5a3"),
        "4": rgb("c2477e"),  # pink shoes
    },
    heads=BABI.heads,
    bodies={
        "down": [
            ".OHHOPPSSPPOHHO.",
            ".OHPPpPPPPpPPHO.",
            ".OHPPPPPPPPPPHO.",
            ".OHOSPPPPPPSOHO.",
            "..OOSOddddOSOO..",
            "..OPPPPPPPPPPO..",
        ],
        "up": [
            ".OHHHHHHHHHHHHO.",
            ".OPHHHhHHHHhHPO.",
            ".OPHHHHHHHHHHPO.",
            ".OSOHHHhHHHHOSO.",
            "..OOHOddddOHOO..",
            "..OPPPPPPPPPPO..",
        ],
        "left": [
            "....OPPOHHHHHHO.",
            "....OPpPPOHHHHO.",
            "....OPPPPOHHHHO.",
            "....OSPPPOHHHO..",
            "....OddddOOHHO..",
            "...OPPPPPPOO....",
        ],
    },
    hem=_knee_length(_GOWN_FRONT, _GOWN_SIDE),
)


# --- Babi: frost-majesty costume (an outfit of her own) ---------------------------------
# A costume, not a transformation: her own hair, skin and eyes, with a knee-length royal-blue robe (legs and dark blue boots below),
# a fluffy white costume beard that reaches the waist and long white sleeve cuffs. Her crown
# in this outfit is a taller gold one with red gems (frost_crown.png, same "crown" toggle).
# An original design for Babi, not any other character.


def _with_beard(head: Frame, rows: dict[int, str]) -> Frame:
    out = list(head)
    for i, row in rows.items():
        out[i] = row
    return out


_ROBE_FRONT = [
    "..OBBBWWWWBBBO..",
    ".OBBbBBWWBBbBBO.",
    ".OOOOOOOOOOOOOO.",
]
_ROBE_BACK = [
    "..OBBBBBBBBBBO..",
    ".OBBbBBBBBBbBBO.",
    ".OOOOOOOOOOOOOO.",
]
_ROBE_SIDE = [
    "...OBBbBBBO.....",
    "..OBBBBbBBBO....",
    "..OOOOOOOOOO....",
]

BABI_FROST = Gown(
    palette={
        **BABI.palette,
        "B": rgb("2f5fd0"),  # royal-blue robe
        "b": rgb("2448a3"),  # its folds
        "W": rgb("f4f6fb"),  # costume beard / cuffs
        "w": rgb("c9d3e6"),  # beard shade
        "3": rgb("f1c5a3"),  # bare legs under the knee-length robe
        "r": rgb("f1c5a3"),
        "4": rgb("2448a3"),  # dark blue boots
    },
    heads={
        **BABI.heads,
        "down": _with_beard(
            BABI.heads["down"],
            {
                9: "..OHHWSmmSWHHO..",
                10: ".OHHWWWWWWWWHHO.",
            },
        ),
        "left": _with_beard(
            BABI.heads["left"],
            {
                9: "...OmWWHHHHHHO..",
                10: "...OWWWOHHHHHHO.",
            },
        ),
    },
    bodies={
        "down": [
            ".OHBBWWwWWWBBHO.",
            ".OHBBWWWWwWBBHO.",
            ".OHBBWwWWWWBBHO.",
            ".OHBBWWWWwWBBHO.",
            "..OWSBWWWWBSWO..",
            "..OBBBWWwWBBBO..",
        ],
        "up": [
            ".OHHHHHHHHHHHHO.",
            ".OBHHHhHHHHhHBO.",
            ".OBHHHHHHHHHHBO.",
            ".OBOHHHhHHHHOBO.",
            "..OWHOBBBBOHWO..",
            "..OBBBBBBBBBBO..",
        ],
        "left": [
            "...OWWWOHHHHHHO.",
            "...OWWwBOHHHHO..",
            "...OWWBBOHHHHO..",
            "....OwBBBOHHHO..",
            "....OWSBBOOHHO..",
            "...OBBBBBBOO....",
        ],
    },
    hem=_knee_length(_ROBE_FRONT, _ROBE_SIDE, _ROBE_BACK),
)


# --- Gi (Babi's flatmate) --------------------------------------------------------------
# From a photo the owner shared: short, straight dark brown hair (cut at the chin) with curtain
# bangs, a black halter crop top, dark wide jeans and red shoes. Only her look; nothing else
# about her.

GI = Human(
    palette={
        "O": rgb("2e2a33"),
        "S": rgb("eec2a2"),  # skin
        "E": rgb("2a1a16"),
        "H": rgb("2b1d1a"),  # dark brown hair
        "h": rgb("4a3229"),
        "p": rgb("e9a395"),
        "m": rgb("c0686a"),  # lips
        "K": rgb("1c1b21"),  # black halter top
        "k": rgb("3a3842"),
        "1": rgb("2c3140"),  # dark wide jeans, down to the shoes
        "g": rgb("20242f"),
        "v": rgb("20242f"),
        "2": rgb("2c3140"),
        "q": rgb("20242f"),
        "3": rgb("2c3140"),
        "r": rgb("20242f"),
        "4": rgb("d4282f"),  # red shoes
    },
    heads={
        "down": [
            "................",
            ".....OOOOOO.....",
            "....OHHHHHHO....",
            "...OHHhhHHHHO...",
            "...OHHHHHHHHO...",
            "..OHHHHHHHHHHO..",
            "..OHHHhSShHHHO..",
            "..OHSESSSSESHO..",
            "..OHSpSSSSpSHO..",
            "..OHHSSmmSSHHO..",
            "..OOOOSSSSOOOO..",
        ],
        "up": [
            "................",
            ".....OOOOOO.....",
            "....OHHHHHHO....",
            "...OHHhhHHHHO...",
            "...OHHHHHHhHO...",
            "..OHHHHHHHHHHO..",
            "..OHhHHHHHHhHO..",
            "..OHHHHHHHHHHO..",
            "..OHHHHhHHHHHO..",
            "..OHHHHHHHHHHO..",
            "...OOHHHHHHOO...",
        ],
        "left": [
            "................",
            ".....OOOOOO.....",
            "....OHHHHHHO....",
            "...OHHhHHHHHO...",
            "...OHHHHHHHHO...",
            "...OHHHHHHHHHO..",
            "...OHSSHHHHHHO..",
            "..OSESSHHHHHHO..",
            "...OSpSHHHhHHO..",
            "...OmSSHHHHHHO..",
            "....OOSOOOOOO...",
        ],
    },
    bodies={
        "down": [
            "...OSSKSSKSSO...",
            "..OSSKKSSKKSSO..",
            "..OSOKKKKKKOSO..",
            "..OSOKKkKKKOSO..",
            "..OSOSSSSSSOSO..",
            "...OO111111OO...",
        ],
        "up": [
            "...OSSSKKSSSO...",
            "..OSSSSSSSSSSO..",
            "..OSOSSSSSSOSO..",
            "..OSOSSSSSSOSO..",
            "..OSOKKKKKKOSO..",
            "...OO111111OO...",
        ],
        "left": [
            ".....OSKSO......",
            ".....OKKKKO.....",
            ".....OKSKKO.....",
            ".....OKSKKO.....",
            ".....OSSSSO.....",
            ".....O1111O.....",
        ],
    },
)


# Annie, a friend at the UBA, from a photo the owner shared: dark curly hair in a messy updo with
# lighter streaks and curly bangs, green eyeshadow, dark lips, silver hoops, a black choker, a
# yellow-green lace top over black, a denim mini skirt, and a can in her hand.
ANNIE = Human(
    palette={
        "O": rgb("2e2a33"),
        "H": rgb("2a1d19"),  # dark curls
        "h": rgb("a07850"),  # lighter streaks
        "S": rgb("f0c6a6"),
        "s": rgb("dcae8e"),
        "E": rgb("241816"),
        "Z": rgb("9cbf3a"),  # green eyeshadow
        "p": rgb("e9a395"),
        "m": rgb("7a2e34"),  # dark lips
        "e": rgb("d8dde3"),  # silver hoops
        "k": rgb("141217"),  # choker
        "Y": rgb("c9cf3c"),  # yellow-green lace
        "y": rgb("2a2430"),  # black under the lace
        "c": rgb("d8dde3"),  # the can
        "1": rgb("7f9fc4"),  # denim mini skirt
        "g": rgb("5f7fa6"),
        "v": rgb("5f7fa6"),
        "2": rgb("f0c6a6"),
        "q": rgb("dcae8e"),
        "3": rgb("f0c6a6"),
        "r": rgb("dcae8e"),
        "4": rgb("2b2930"),
    },
    heads={
        "down": [
            "....OhHHhHHO....",
            "...OHHhHHHhHO...",
            "..OHhHHHHHHHHO..",
            "..OHHHHhHHHHHO..",
            "..OHHSHHSHHSHO..",
            "..OHSZZSSZZSHO..",
            "..OHSESSSSESHO..",
            "..eHSpSSSSpSHe..",
            "..OHSSSmmSSSHO..",
            "...OHSSSSSSHO...",
            "....OOSSSSOO....",
        ],
        "up": [
            "....OhHHhHHO....",
            "...OHHhHHHhHO...",
            "..OHhHHHHHHHHO..",
            "..OHHHHhHHHHHO..",
            "..OHHhHHHHhHHO..",
            "..OHHHHHHHHHHO..",
            "..OHHHhHHHHHHO..",
            "..eHHHHHHHHHHe..",
            "..OHHHHHHhHHHO..",
            "...OHHHHHHHHO...",
            "....OOSSSSOO....",
        ],
        "left": [
            ".....OhHHhHO....",
            "....OHHhHHHhO...",
            "...OHhHHHHHHHO..",
            "...OHHHHhHHHHO..",
            "...OSHSHHHHhHO..",
            "...OZZSHHHHHHO..",
            "..OSESSHHHHHHO..",
            "...OSpSeHHhHHO..",
            "...OmSSHHHHHHO..",
            "....OSSOHHHHO...",
            ".....OSSOOO.....",
        ],
    },
    bodies={
        "down": [
            "....OSkkkkSO....",
            "...OYYyYYyYYO...",
            "..OYyYYyYYyYYO..",
            "..OYOyYYYYyOYO..",
            "..OSOYyYYyYOcO..",
            "...OO111111OO...",
        ],
        "up": [
            "....OSSkkSSO....",
            "...OYYyYYyYYO...",
            "..OYyYYyYYyYYO..",
            "..OYOYyYYyYOYO..",
            "..OcOyYYYYyOSO..",
            "...OO111111OO...",
        ],
        "left": [
            ".....OSkkO......",
            "....OYYyYYO.....",
            "....OYyYYyO.....",
            "....OYYyYyO.....",
            "....OYcyYYO.....",
            ".....O1111O.....",
        ],
    },
)


# --- Accessory overlays (head rows only; the rest of the frame stays transparent) -------

ACCESSORY_PALETTE = {
    ".": CLEAR,
    "O": rgb("0c0a10"),
    "K": rgb("22242d"),
    "k": rgb("3a3d4b"),
    "G": rgb("101118"),
    "g": rgb("5d6475"),
    "Y": rgb("f2c14e"),
    "y": rgb("c7902b"),
    "R": rgb("d6455a"),
}

CAP = {
    "down": [
        "................",
        ".....OOOOOO.....",
        "....OKKKKKKO....",
        "...OKKkkKKKKO...",
        "...OKKKKKKKKO...",
        "..OOOOOOOOOOOO..",
    ],
    "up": [
        "................",
        ".....OOOOOO.....",
        "....OKKKKKKO....",
        "...OKKKKKKKKO...",
        "...OKKKKKKKKO...",
        "...OKKOOOOKKO...",
    ],
    "left": [
        "................",
        ".....OOOOOO.....",
        "....OKKKKKKO....",
        "...OKKKKkkKKO...",
        "...OKKKKKKKKO...",
        "OOOOOOOOOKKKO...",
    ],
}
SUNGLASSES = {
    "down": ["................"] * 7 + ["....OGgOOGgO...."],
    "up": ["................"] * 8,
    "left": ["................"] * 7 + ["..OgGO.........."],
}
CROWN = {
    "down": [
        ".....Y.YY.Y.....",
        ".....YYRYYy.....",
    ],
    "up": [
        ".....Y.YY.Y.....",
        ".....YYYYYy.....",
    ],
    "left": [
        "....Y.YY.Y......",
        "....YYRYYy......",
    ],
}


# A taller gold crown with three red gems, worn with the frost costume.
FROST_CROWN = {
    "down": [
        "....Y..YY..Y....",
        "....YY.YY.YY....",
        "....YRYYRYRY....",
        "....yyyyyyyy....",
    ],
    "up": [
        "....Y..YY..Y....",
        "....YY.YY.YY....",
        "....YYYYYYYY....",
        "....yyyyyyyy....",
    ],
    "left": [
        "....Y..YY..Y....",
        "....YY.YY.YY....",
        "....YRYYRYYY....",
        "....yyyyyyyy....",
    ],
}


def overlay_frames(rows: dict[str, Frame]) -> dict[str, list[Frame]]:
    out: dict[str, list[Frame]] = {}
    for direction in ORDER:
        view = "left" if direction in ("left", "right") else direction
        top = rows[view]
        frame = check(top + ["." * HUMAN_W] * (HUMAN_H - len(top)), HUMAN_W, HUMAN_H)
        frame = mirror(frame) if direction == "right" else frame
        out[direction] = [frame] * 4  # the head never bobs, so every column is the same
    return out


# =========================================================================================
# Cats (16x16): one template, individual palettes and ears
# =========================================================================================

# Roles: C base  c shade  T stripes  W white/cream (muzzle, chest, paws)  i inner ear
#        Y iris  P pupil  N nose
CAT_HEAD_DOWN = [
    "................",
    "...O........O...",
    "..OCO......OCO..",
    "..OiCOOOOOOCiO..",
    "..OCCTCTTCTCCO..",
    "..OCCCCWWCCCCO..",
    "..OYPCCWWCCPYO..",
    "..OCCCWNNWCCCO..",
    "...OCWWWWWWCO...",
]
CAT_HEAD_DOWN_BIG_EARS = [
    "...O........O...",
    "..OCO......OCO..",
    "..OiCO....OCiO..",
    "..OiCCOOOOCCiO..",
] + CAT_HEAD_DOWN[4:]
CAT_BODY_DOWN = {
    "stand": [
        "....OCCWWCCO....",
        "...OCCWWWWCCO.O.",
        "...OCCWWWWCCOOCO",
        "...OTCWWWWCTOCO.",
        "...OCCWWWWCCCO..",
        "...OCWOOOOWCO...",
        "....OO....OO....",
    ],
    "a": [
        "....OCCWWCCO....",
        "...OCCWWWWCCO..O",
        "...OCCWWWWCCO.OC",
        "...OTCWWWWCTOOCO",
        "...OCCWWWWCCCO..",
        "....OOOOOOWCO...",
        "..........OO....",
    ],
    "b": [
        "....OCCWWCCO....",
        "...OCCWWWWCCO.O.",
        "...OCCWWWWCCOOCO",
        "...OTCWWWWCTOCO.",
        "...OCCWWWWCCCO..",
        "...OCWOOOOOO....",
        "....OO..........",
    ],
}
CAT_HEAD_UP = [
    "................",
    "...O........O...",
    "..OCO......OCO..",
    "..OcCOOOOOOCcO..",
    "..OCCTCTTCTCCO..",
    "..OCCCCCCCCCCO..",
    "..OCCTCCCCTCCO..",
    "..OCCCCCCCCCCO..",
    "...OCCOCCOCCO...",
]
CAT_HEAD_UP_BIG_EARS = [
    "...O........O...",
    "..OCO......OCO..",
    "..OcCO....OCcO..",
    "..OcCCOOOOCCcO..",
] + CAT_HEAD_UP[4:]
CAT_BODY_UP = {
    "stand": [
        "....OCOCCOCO....",
        "...OCTOCCOTCO...",
        "...OCCOCCOCCO...",
        "...OTCOCCOCTO...",
        "...OCCOCCOCCO...",
        "...OCCOOOOCCO...",
        "....OO....OO....",
    ],
    "a": [
        "....OCOCCOCO....",
        "...OCTOCCOTCO...",
        "...OCCOCCOCCO...",
        "...OTCOCCOCTO...",
        "...OCCOCCOCCO...",
        "....OOOOOOCCO...",
        "..........OO....",
    ],
    "b": [
        "....OCOCCOCO....",
        "...OCTOCCOTCO...",
        "...OCCOCCOCCO...",
        "...OTCOCCOCTO...",
        "...OCCOCCOCCO...",
        "...OCCOOOOOO....",
        "....OO..........",
    ],
}
CAT_LEFT_TOP = [
    "................",
    "..O..O..........",
    ".OCOOCO.........",
    ".OCTCTCO........",
    "OCCCCCCO......O.",
    "OCYPCCCO.....OCO",
    "ONCCCCCOOOOOOOCO",
    "OWWCCCCCCTCTCCO.",
    ".OWWCCCCCCCCCCO.",
    "..OWWCCTCCTCCCO.",
    "..OWWCCCCCCCCO..",
]
CAT_LEFT_TOP_BIG_EARS = [
    "..O..O..........",
    ".OCO.CO.........",
    ".OiCOCO.........",
] + CAT_LEFT_TOP[3:]
CAT_LEFT_LEGS = {
    "stand": [
        "..OCCOOOOOOCCO..",
        "..OCCO....OCCO..",
        "..OWWO....OWWO..",
        "...OO......OO...",
        "................",
    ],
    "a": [
        "..OCCOOOOOOCCO..",
        ".OCCO......OCCO.",
        ".OWWO......OWWO.",
        "..OO........OO..",
        "................",
    ],
    "b": [
        "..OCCOOOOOOCCO..",
        "...OCCO..OCCO...",
        "...OWWO..OWWO...",
        "....OO....OO....",
        "................",
    ],
}


class Cat:
    def __init__(self, palette: dict[str, tuple[int, int, int, int]], big_ears: bool = False) -> None:
        self.palette = {".": CLEAR, **palette}
        self.big_ears = big_ears

    def frames(self) -> dict[str, list[Frame]]:
        head_down = CAT_HEAD_DOWN_BIG_EARS if self.big_ears else CAT_HEAD_DOWN
        head_up = CAT_HEAD_UP_BIG_EARS if self.big_ears else CAT_HEAD_UP
        left_top = CAT_LEFT_TOP_BIG_EARS if self.big_ears else CAT_LEFT_TOP
        down = [check(head_down + CAT_BODY_DOWN[s], CAT_W, CAT_H) for s in CYCLE]
        up = [check(head_up + CAT_BODY_UP[s], CAT_W, CAT_H) for s in CYCLE]
        left = [check(left_top + CAT_LEFT_LEGS[s], CAT_W, CAT_H) for s in CYCLE]
        return {"down": down, "left": left, "right": [mirror(f) for f in left], "up": up}


SIRIUS = Cat(
    {
        "O": rgb("07060a"),
        "C": rgb("2a2631"),
        "c": rgb("19161e"),
        "T": rgb("3a3545"),  # charcoal highlights instead of stripes
        "W": rgb("2a2631"),
        "i": rgb("5c4552"),
        "Y": rgb("f2c84b"),
        "P": rgb("0d0b10"),
        "N": rgb("4d3a46"),
    }
)
TOCHECO = Cat(
    {
        "O": rgb("20170f"),
        "C": rgb("8c7966"),
        "c": rgb("65564a"),
        "T": rgb("3f342c"),
        "W": rgb("f6f3ec"),
        "i": rgb("e3a3a0"),
        "Y": rgb("c3cf3d"),  # yellow-green eyes
        "P": rgb("1f1a12"),
        "N": rgb("ef9a9e"),  # pink nose
    }
)
VIRGILIO = Cat(
    {
        "O": rgb("2a231d"),
        "C": rgb("bdb09c"),
        "c": rgb("958977"),
        "T": rgb("6f665a"),
        "W": rgb("efe6d4"),
        "i": rgb("e8b9b2"),
        "Y": rgb("5db8f2"),  # bright blue eyes
        "P": rgb("16232e"),
        "N": rgb("3b302c"),  # dark nose
    },
    big_ears=True,
)



class Calico(Cat):
    """A cat with patches: the template's colours plus per-view pixel overrides."""

    def __init__(self, palette, patches: dict[str, list[tuple[int, int, str]]], big_ears: bool = False) -> None:
        super().__init__(palette, big_ears)
        self.patches = patches

    def frames(self) -> dict[str, list[Frame]]:
        out = super().frames()
        for view in ("down", "up", "left"):
            painted = []
            for frame in out[view]:
                rows = [list(r) for r in frame]
                for y, x, ch in self.patches.get(view, []):
                    if rows[y][x] not in ".O":  # never paint outlines or the background
                        rows[y][x] = ch
                painted.append(["".join(r) for r in rows])
            out[view] = painted
        out["right"] = [mirror(f) for f in out["left"]]
        return out


def _cells(rows: range, cols: range, ch: str) -> list[tuple[int, int, str]]:
    return [(y, x, ch) for y in rows for x in cols]


# Siena (Gi's cat), from the owner's photo: calico. A black mask over the ears and eyes split
# by a white blaze, white muzzle with a little black spot under the pink nose, white chest and
# paws, black and orange patches on the back, green-yellow eyes.
SIENA = Calico(
    {
        "O": rgb("1b1512"),
        "C": rgb("27211f"),  # black
        "c": rgb("171312"),
        "T": rgb("27211f"),
        "W": rgb("f7f3ec"),  # white
        "i": rgb("e9a7a6"),
        "Y": rgb("c6cf6e"),  # green-yellow eyes
        "P": rgb("1a1a14"),
        "N": rgb("eba3a8"),  # pink nose
        "G": rgb("d98b3a"),  # orange patches
        "g": rgb("b06a2a"),
    },
    patches={
        "down": [
            # white blaze between the eyes, white muzzle, black spot under the nose
            *_cells(range(4, 6), range(7, 9), "W"),
            (6, 6, "W"), (6, 9, "W"),
            (8, 7, "P"),
            # body: orange patch on her left flank, white belly stays from the template
            *_cells(range(10, 13), range(4, 6), "G"),
            (12, 4, "g"),
            (11, 11, "G"), (12, 11, "G"), (12, 12, "G"),
        ],
        "up": [
            *_cells(range(10, 13), range(4, 6), "G"),
            *_cells(range(11, 14), range(10, 12), "G"),
            (12, 10, "g"),
            (5, 5, "G"), (6, 5, "G"),
        ],
        "left": [
            (4, 2, "W"), (5, 3, "C"),
            *_cells(range(7, 9), range(9, 13), "G"),
            (8, 10, "g"),
            (9, 6, "G"), (10, 6, "G"), (10, 7, "G"),
        ],
    },
)

# =========================================================================================


def render(frames: dict[str, list[Frame]], palette: dict, w: int, h: int) -> Image.Image:
    sheet = Image.new("RGBA", (w * 4, h * len(ORDER)), CLEAR)
    for row, direction in enumerate(ORDER):
        for col, frame in enumerate(frames[direction]):
            for y, line in enumerate(frame):
                for x, ch in enumerate(line):
                    sheet.putpixel((col * w + x, row * h + y), palette[ch])
    return sheet


SHEETS = {
    "luis/finn/walk.png": (FINN.frames(), FINN.palette, HUMAN_W, HUMAN_H),
    "luis/russian/walk.png": (RUSSIAN.frames(), RUSSIAN.palette, HUMAN_W, HUMAN_H),
    "luis/russian/cap.png": (overlay_frames(CAP), ACCESSORY_PALETTE, HUMAN_W, HUMAN_H),
    "luis/russian/sunglasses.png": (overlay_frames(SUNGLASSES), ACCESSORY_PALETTE, HUMAN_W, HUMAN_H),
    "luis/shower/walk.png": (LUIS_SHOWER.frames(), LUIS_SHOWER.palette, HUMAN_W, HUMAN_H),
    "babi/walk.png": (BABI.frames(), BABI.palette, HUMAN_W, HUMAN_H),
    "babi/crown.png": (overlay_frames(CROWN), ACCESSORY_PALETTE, HUMAN_W, HUMAN_H),
    "babi/gown/walk.png": (BABI_GOWN.frames(), BABI_GOWN.palette, HUMAN_W, HUMAN_H),
    "babi/frost/walk.png": (BABI_FROST.frames(), BABI_FROST.palette, HUMAN_W, HUMAN_H),
    "babi/frost/crown.png": (overlay_frames(FROST_CROWN), ACCESSORY_PALETTE, HUMAN_W, HUMAN_H),
    "gi/walk.png": (GI.frames(), GI.palette, HUMAN_W, HUMAN_H),
    "annie/walk.png": (ANNIE.frames(), ANNIE.palette, HUMAN_W, HUMAN_H),
    "cats/sirius/walk.png": (SIRIUS.frames(), SIRIUS.palette, CAT_W, CAT_H),
    "cats/tocheco/walk.png": (TOCHECO.frames(), TOCHECO.palette, CAT_W, CAT_H),
    "cats/virgilio/walk.png": (VIRGILIO.frames(), VIRGILIO.palette, CAT_W, CAT_H),
    "cats/siena/walk.png": (SIENA.frames(), SIENA.palette, CAT_W, CAT_H),
}


def build_cast(root: Path) -> list[Path]:
    written = []
    for rel, (frames, palette, w, h) in SHEETS.items():
        path = root / rel
        path.parent.mkdir(parents=True, exist_ok=True)
        render(frames, palette, w, h).save(path)
        written.append(path)
    bag = root / "luis" / "sleeping-bag.png"
    render_prop(_sleeping_bag(), SLEEPING_BAG_PALETTE).save(bag)
    written.append(bag)
    return written
