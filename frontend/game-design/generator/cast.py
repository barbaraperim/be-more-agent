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
    "babi/walk.png": (BABI.frames(), BABI.palette, HUMAN_W, HUMAN_H),
    "babi/crown.png": (overlay_frames(CROWN), ACCESSORY_PALETTE, HUMAN_W, HUMAN_H),
    "cats/sirius/walk.png": (SIRIUS.frames(), SIRIUS.palette, CAT_W, CAT_H),
    "cats/tocheco/walk.png": (TOCHECO.frames(), TOCHECO.palette, CAT_W, CAT_H),
    "cats/virgilio/walk.png": (VIRGILIO.frames(), VIRGILIO.palette, CAT_W, CAT_H),
}


def build_cast(root: Path) -> list[Path]:
    written = []
    for rel, (frames, palette, w, h) in SHEETS.items():
        path = root / rel
        path.parent.mkdir(parents=True, exist_ok=True)
        render(frames, palette, w, h).save(path)
        written.append(path)
    return written
