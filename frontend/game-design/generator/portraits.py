"""Dialogue portraits: a 32x32 bust beside the dialogue box, one frame per expression.

Each sheet is a horizontal strip of 32x32 frames, in the order of its `EXPRESSIONS` entry (the
game reads the same order from `frontend/src/features/games/portraits/content.ts`).

- Babi: wavy dark-brown hair to the shoulders with short choppy bangs (from the owner's
  photo), dark lipstick, her sprite's cream blouse and black corset.
- Luís: dark curly hair with curls on the forehead, an eyebrow piercing and an earring (from
  the owner's photo); one sheet per outfit (the Finn hood, "Vampiro russo", Louis de Pointe du
  Lac, the shower's towel), the same face and expressions.
- BMO: the teal console from the Transit app's mini face, the face on its screen.

A base is a 32-row grid; an expression rewrites the face rows (10-17, columns 10-21) with a
12-wide patch, so every expression of a character keeps the same head.

Run `python3 frontend/game-design/generator/build_portraits.py` to regenerate the PNGs.
"""

from __future__ import annotations

from pathlib import Path

from PIL import Image

from cast import LUIS_SKIN
from pixel import rgb

SIZE = 32
CLEAR = (0, 0, 0, 0)
FACE_X = 10  # first column of the 12-wide face patch
FACE_Y = 10  # first row of the face patch

Grid = list[str]


def _check(grid: Grid) -> Grid:
    assert len(grid) == SIZE, len(grid)
    for i, row in enumerate(grid):
        assert len(row) == SIZE, (i, len(row), row)
    return grid


def _apply(base: Grid, patch: dict[int, str]) -> Grid:
    rows = list(base)
    for y, part in patch.items():
        assert len(part) == 12, (y, part)
        row = rows[y]
        rows[y] = row[:FACE_X] + part + row[FACE_X + 12 :]
    return _check(rows)


def _overlay(base: Grid, layer: dict[int, tuple[int, str]]) -> Grid:
    """Writes `text` at (x, y) for each row y: (x, text); '_' keeps the pixel below."""
    rows = list(base)
    for y, (x, text) in layer.items():
        row = list(rows[y])
        for i, ch in enumerate(text):
            if ch != "_":
                row[x + i] = ch
        rows[y] = "".join(row)
    return _check(rows)


def _face(rows: list[str]) -> dict[int, str]:
    # Patches of 7 rows start at the brows (row 11); 8 rows start one higher (raised brows).
    start = FACE_Y + (8 - len(rows))
    return {start + i: r for i, r in enumerate(rows) if r}


def render(grid: Grid, palette: dict[str, tuple[int, int, int, int]]) -> Image.Image:
    img = Image.new("RGBA", (SIZE, SIZE), CLEAR)
    px = img.load()
    for y, row in enumerate(grid):
        for x, ch in enumerate(row):
            if ch != ".":
                px[x, y] = palette[ch]
    return img


def strip(frames: list[Image.Image]) -> Image.Image:
    out = Image.new("RGBA", (SIZE * len(frames), SIZE), CLEAR)
    for i, f in enumerate(frames):
        out.paste(f, (i * SIZE, 0))
    return out


# --- Babi -----------------------------------------------------------------------------------

BABI_PALETTE = {
    "O": rgb("2e2a33"),
    "S": rgb("f1c5a3"),
    "s": rgb("d9a988"),
    "E": rgb("1d1214"),
    "W": rgb("ffffff"),
    "H": rgb("2b1e1c"),  # dark brown, wavy
    "h": rgb("4b3631"),
    "B": rgb("33221f"),  # brows
    "p": rgb("eba3a0"),
    "m": rgb("7c3c3a"),  # dark lipstick
    "t": rgb("b98d7a"),  # fine-line tattoo
    "C": rgb("ece1ca"),  # cream blouse
    "c": rgb("cbbb9c"),
    "K": rgb("222027"),  # black corset
    "k": rgb("3c3943"),
}

BABI_BASE = _check(
    [
        "................................",
        "..........OOOOOOOOOOO...........",
        "........OOHHHHHHHHHHHOO.........",
        ".......OHHHhhHHHHHHHHHHO........",
        "......OHHhHHHHHHhhHHHHHHO.......",
        ".....OHHHHHHhHHHHHHHHHHHHO......",
        ".....OHHhHHHHHHHHHHHHHHHHHO.....",
        "....OHHHHHHHHHHHHHHHHHHHHHHO....",
        "....OHHHhHHHHHHHHHHHHHHHHHHO....",
        # choppy short bangs, the forehead showing between the strands
        "....OHHHHHHSHHSHHHSHHSHHHHHO....",
        "....OHHHHHSHSSSSHSSSHSHHHHHO....",
        # waves down both sides (highlights in an S, the outline in and out)
        "....OHHhHHSSSSSSSSSSSSHHhHHO....",
        "...OHHhHHHSSSSSSSSSSSSHHHhHHO...",
        "...OHhHHHHSSSSSSSSSSSSHHHHhHO...",
        "....OhHHHHSSSSSSSSSSSSHHHHhO....",
        "....OHhHHHSSSSSSSSSSSSHHHhHO....",
        "...OHHhHHHSSSSSSSSSSSSHHHhHHO...",
        "...OHHHhHHSSSSSSSSSSSSHHhHHHO...",
        "....OHHhHHOSSSSSSSSSSOHHhHHO....",
        "...OHHHhHHHOSSSSSSSSOHHhHHHHO...",
        "...OHhHHHHHHOSSSSSSOHHHHHHhHO...",
        "...OHHHHhHHHOsSSSSsOHHHhHHHHO...",
        "..OHHhHHHHHHOSSSSSSOHHHHHHhHHO..",
        "..OHHhHHCCCCOSSSSSSOCCCCHHhHHO..",
        "..OCHHHHCCCCCOSSSSOCCCCCHHHHCO..",
        "..OCCHHHCCCCCCOSSOCCCCCCHHHCCO..",
        ".OCCCCHHCCCCCCKKKKCCCCCCHHCCCCO.",
        ".OCtCCCHCCCCCKKKKKKCCCCCHCCCCCO.",
        ".OCtCCCCCCCKKKKKKKKKKCCCCCCCcCO.",
        ".OCcCCCCCCKKKKkKKKKKKKCCCCCCcCO.",
        ".OCcCCCCCKKKKKKKKKKKKKKCCCCCcCO.",
        ".OCcCCCCCKKKKkKKKKKKkKKCCCCCcCO.",
    ]
)

BABI_FACES: dict[str, list[str]] = {
    "normal": [
        "SSBBSSSSBBSS",
        "SSSSSSSSSSSS",
        "SSEWSSSSEWSS",
        "SSEESSSSEESS",
        "SpSSSSSSSSpS",
        "SSSSSSSSSSSS",
        "SSSSSmmSSSSS",
    ],
    "feliz": [
        "SSBBSSSSBBSS",
        "SSSSSSSSSSSS",
        "SSESSSSSSESS",
        "SESESSSSESES",
        "SppSSSSSSppS",
        "SSSmSSSSmSSS",
        "SSSSmmmmSSSS",
    ],
    "sapeca": [
        "SSBBSSSSSSSS",
        "SSSSSSSSBBBS",
        "SSEWSSSSSSSS",
        "SSEESSSSEEES",
        "SpSSSSSSSSpS",
        "SSSSSSSSmSSS",
        "SSSSSmmmSSSS",
    ],
    "brava": [
        "SBSSSSSSSSBS",
        "SSBBSSSSBBSS",
        "SSEESSSSEESS",
        "SSEESSSSEESS",
        "SpSSSSSSSSpS",
        "SSSSSmmSSSSS",
        "SSSSmSSmSSSS",
    ],
    "carinho": [
        "SSBBSSSSBBSS",
        "SSSSSSSSSSSS",
        "SSSSSSSSSSSS",
        "SEEESSSSEEES",
        "SppSSSSSSppS",
        "SppSSSSSSppS",
        "SSSSmmmmSSSS",
    ],
    "nojo": [
        "SSBBSSSSBBSS",
        "SSSSSSSSSSSS",
        "SESSSSSSSSES",
        "SSEESSSSEESS",
        "SESSSSSSSSES",
        "SSSSSSSSSSSS",
        "SSSmSmSmSSSS",
    ],
}

# --- Luís -----------------------------------------------------------------------------------

LUIS_PALETTE = {
    **LUIS_SKIN,
    "W": rgb("f6f6f2"),  # Finn hood
    "w": rgb("cfd6df"),
    "C": rgb("2aa7df"),  # Finn shirt
    "c": rgb("1b82b8"),
    "G": rgb("62b545"),  # backpack straps
    "g": rgb("3f8a2c"),
    "D": rgb("272a36"),  # tracksuit
    "d": rgb("1a1c25"),
    "L": rgb("3d4152"),  # high collar
    "z": rgb("a3a9b6"),  # zip
    "Z": rgb("eef0f4"),  # white stripes
    "R": rgb("6e1f2e"),  # Louis's burgundy suit
    "r": rgb("8e4a58"),
    "Y": rgb("f2eee6"),  # white collar
    "T": rgb("a3182a"),  # red tie
    "J": rgb("c9a24e"),  # gold frame
    "j": rgb("b0323c"),  # red lenses
    "e": rgb("f4f4f4"),  # eye highlight
    "u": rgb("5fb3ea"),  # sweat drop
    "X": rgb("e9e4f2"),  # towel
    "x": rgb("c4bdd3"),
    "H": rgb("2a1d18"),  # dark curly hair
    "h": rgb("4a352c"),
    "K": rgb("17100d"),
    "P": rgb("8d939f"),  # piercings (steel, darker than the sweat drop)
}

# The face (rows 9-19) shared by the hood and the hair bases.
_LUIS_FACE_ROWS = [
    "SSSSSSSSSSSS",  # 9
    "SSSSSSSSSSSS",  # 10
]

LUIS_FINN = _check(
    [
        "................................",
        ".......OOO............OOO.......",
        "......OWWWO..........OWWWO......",
        "......OWWWWOOOOOOOOOOWWWWO......",
        "......OWWWWWWWWWWWWWWWWWWO......",
        ".....OWWWWWWWWWWWWWWWWWWWwO.....",
        ".....OWWWWWWWWWWWWWWWWWWWwO.....",
        ".....OWWWWWWWWWWWWWWWWWWWwO.....",
        ".....OWWWHhHHSHhHSHHhHWWWwO.....",
        ".....OWWWSHSSSSSSHSSSSSWWwO.....",
        ".....OWWWSSSSSSSSSSSSSSWWwO.....",
        ".....OWWWSSSSSSSSSSSSSSWWwO.....",
        ".....OWWWSSSSSSSSSSSSSSWWwO.....",
        ".....OWWWSSSSSSSSSSSSSSWWwO.....",
        ".....OWWWSSSSSSSSSSSSSSWWwO.....",
        ".....OWWWSSSSSSSSSSSSSSWWwO.....",
        ".....OWWWSSSSSSSSSSSSSSWWwO.....",
        ".....OWWWSSSSSSSSSSSSSSWWwO.....",
        ".....OWWWWSSSSSSSSSSSSWWWwO.....",
        "......OWWWWSSSSSSSSSSWWWwO......",
        "......OwWWWWOSSSSSSOWWWwwO......",
        ".......OOwwwOsSSSSsOwwwOO.......",
        ".........OOOOSSSSSSOOOO.........",
        "......OOOCCCOSSSSSSOCCCOOO......",
        "....OOCCGGCCCOSSSSOCCCGGCCOO....",
        "...OCCCCGGCCCCOSSOCCCCGGCCCCO...",
        "..OCcCCCGGCCCCCCCCCCCCGGCCCcCO..",
        "..OCcCCCGGCCCCCCCCCCCCGGCCCcCO..",
        ".OCCcCCCGgCCCCCCCCCCCCgGCCCcCCO.",
        ".OCCcCCCGgCCCCCCCCCCCCgGCCCcCCO.",
        ".OCCcCCCGGCCCCCCCCCCCCGGCCCcCCO.",
        ".OCCcCCCGGCCCCCCCCCCCCGGCCCcCCO.",
    ]
)

# Luís's bare head (face, ears, neck): his hair is drawn over it by `_curly_hair`.
_LUIS_HEAD = [
    "................................",
    "................................",
    "................................",
    "................................",
    "................................",
    "................................",
    "................................",
    "................................",
    "........OSSSSSSSSSSSSSSO........",
    ".......OSSSSSSSSSSSSSSSSO.......",
    ".......OSSSSSSSSSSSSSSSSO.......",
    "......OsSSSSSSSSSSSSSSSSsO......",
    "......OssSSSSSSSSSSSSSSssO......",
    "......OssSSSSSSSSSSSSSSssO......",
    "......OsSSSSSSSSSSSSSSSSsO......",
    ".......OSSSSSSSSSSSSSSSSO.......",
    ".......OSSSSSSSSSSSSSSSSO.......",
    ".......OSSSSSSSSSSSSSSSSO.......",
    "........OSSSSSSSSSSSSSSO........",
    ".........OSSSSSSSSSSSSO.........",
    "..........OOSSSSSSSSOO..........",
    "............OsSSSSsO............",
]

# His curls (from the owner's photo): (x, y, radius). The back ones make the round, bumpy mass
# over the head; the last ones fall on the forehead and are drawn over the skin.
_CURLS_BACK = [
    (10.6, 3.4, 2.0), (13.6, 2.6, 2.0), (16.8, 2.4, 2.0), (19.8, 2.9, 2.0), (22.4, 4.0, 1.9),
    (8.4, 5.0, 2.0), (11.6, 5.4, 2.1), (14.9, 5.0, 2.1), (18.2, 5.2, 2.1), (21.4, 5.6, 2.0),
    (24.0, 6.4, 1.8), (7.8, 7.6, 1.8), (24.4, 8.4, 1.8), (7.2, 9.8, 1.5), (24.9, 10.2, 1.4),
]
_CURLS_FRONT = [
    (10.2, 7.9, 1.8), (13.4, 7.8, 1.9), (16.8, 7.6, 1.9), (20.2, 7.9, 1.8), (22.8, 8.2, 1.5),
    (15.0, 9.3, 1.2), (18.6, 9.4, 1.1),
]


def _curly_hair(head: list[str]) -> list[str]:
    """Paints each curl as a little ringlet, outlines the hair against the background, and
    keeps the rest of the head."""
    grid = [list(r) for r in head]
    rows = len(grid)
    hair = [[False] * SIZE for _ in range(rows)]

    def paint(curls: list[tuple[float, float, float]], over_skin: bool) -> None:
        for cx, cy, r in curls:
            for y in range(rows):
                for x in range(SIZE):
                    dx, dy = x + 0.5 - cx, y + 0.5 - cy
                    if dx * dx + dy * dy > r * r:
                        continue
                    if not over_skin and grid[y][x] not in ".O" and not hair[y][x]:
                        continue  # behind the face
                    # a ringlet seen from the front: a dark hole in the middle, light on its
                    # upper-left rim, dark on its lower-right rim
                    q = (dx * dx + dy * dy) ** 0.5 / r
                    d = (dx + dy) / r
                    if q < 0.3:
                        grid[y][x] = "K"
                    elif q > 0.45 and d < -0.4:
                        grid[y][x] = "h"
                    elif q > 0.6 and d > 0.4:
                        grid[y][x] = "K"
                    else:
                        grid[y][x] = "H"
                    hair[y][x] = True

    paint(_CURLS_BACK, over_skin=False)
    paint(_CURLS_FRONT, over_skin=True)
    for y in range(rows):
        for x in range(SIZE):
            if grid[y][x] != ".":
                continue
            near = any(
                0 <= x + ox < SIZE and 0 <= y + oy < rows and hair[y + oy][x + ox]
                for ox, oy in ((1, 0), (-1, 0), (0, 1), (0, -1))
            )
            if near:
                grid[y][x] = "O"
    return ["".join(r) for r in grid]


_LUIS_HAIR_HEAD = _curly_hair(_LUIS_HEAD)

LUIS_RUSSIAN = _check(
    _LUIS_HAIR_HEAD
    + [
        "..........OLLSSSSSSLLO..........",
        "......OOOOLLLOSSSSOLLLOOOO......",
        "....OODDDDDLLLOzzOLLLDDDDDOO....",
        "...ODDDDDDDDLLLzzLLLDDDDDDDDO...",
        "..OZDDDDDDDDDDDzzDDDDDDDDDDZDO..",
        "..OZdDDDDDDDDDDzzDDDDDDDDDDZdO..",
        ".OZZdDDDDDDDDDDzzDDDDDDDDDDZZdO.",
        ".OZDdDDDDDDDDDDzzDDDDDDDDDDZDdO.",
        ".OZDdDDDDDDDDDDzzDDDDDDDDDDZDdO.",
        ".OZDdDDDDDDDDDDzzDDDDDDDDDDZDdO.",
    ]
)

LUIS_LOUIS = _check(
    _LUIS_HAIR_HEAD
    + [
        "...........OYYSSSSYYO...........",
        "......OOOOORYYYTTYYYROOOOO......",
        "....OORRRRRRYYTTTTYYRRRRRROO....",
        "...ORRrRRrRRRYTTTTYRRRrRRrRRO...",
        "..ORRRrRRrRRRRTTTTRRRRrRRrRRRO..",
        "..ORrRrRRrRRRRRTTRRRRRrRRrRrRO..",
        ".ORRrRrRRrRRRRRTTRRRRRrRRrRrRRO.",
        ".ORRrRrRRrRRRRRRRRRRRRrRRrRrRRO.",
        ".ORRrRrRRrRRRRRRRRRRRRrRRrRrRRO.",
        ".ORRrRrRRrRRRRRRRRRRRRrRRrRrRRO.",
    ]
)

LUIS_SHOWER = _check(
    _LUIS_HAIR_HEAD
    + [
        "............OSSSSSSO............",
        "......OOOOOOSSSSSSSSOOOOOO......",
        "....OOXXXXXXSSSSSSSSXXXXXXOO....",
        "...OXXXXXXXXXSSSSSSXXXXXXXXXO...",
        "..OXXxXXXXXXXXSSSSXXXXXXXXxXXO..",
        "..OSXxXXXXXXXXXSSXXXXXXXXXxXSO..",
        ".OSSSxXXXXXXXXXXXXXXXXXXXXxSSSO.",
        ".OSSSSxXXXXXXXXXXXXXXXXXXxSSSSO.",
        ".OSSSSSxxXXXXXXXXXXXXXXxxSSSSSO.",
        ".OSSSSSSSxxxxxxxxxxxxxxSSSSSSSO.",
    ]
)

# Face patches (rows 11-17, columns 10-21): thick brows, then eyes, blush, mouth.
LUIS_FACES: dict[str, list[str]] = {
    "normal": [
        "SBBBSSSSBBBS",
        "SSSSSSSSSSSS",
        "SSEeSSSSEeSS",
        "SSEESSSSEESS",
        "SpSSSSSSSSpS",
        "SSSSSSSSSSSS",
        "SSSSmmmmSSSS",
    ],
    "feliz": [
        "SBBBSSSSBBBS",
        "SSSSSSSSSSSS",
        "SSESSSSSSESS",
        "SESESSSSESES",
        "SpSSSSSSSSpS",
        "SSSmSSSSmSSS",
        "SSSSmmmmSSSS",
    ],
    "sem_graca": [
        "uSBBBSSBBBSS",
        "uSSSSSSSSSSS",
        "SSEeSSSSEeSS",
        "SSEESSSSEESS",
        "SppSSSSSSppS",
        "SppSSSSSSppS",
        "SSSmSmmSmSSS",
    ],
    "surpreso": [
        "SBBBSSSSBBBS",
        "SSSSSSSSSSSS",
        "SSEeSSSSEeSS",
        "SSEESSSSEESS",
        "SSEESSSSEESS",
        "SSSSSmmSSSSS",
        "SSSSSmmSSSSS",
    ],
}

# Louis's small oval glasses: red lenses in a thin gold frame, over the eye rows.
LOUIS_GLASSES = {
    12: (11, "_JJ____JJ"),
    13: (11, "JjjJJJJjjJ"),
    14: (11, "_JJ____JJ"),
}

# "Vampiro russo" and Louis: Luís's fangs under the lip (his sprite has them too).
FANGS = {18: (14, "F__F")}

# His piercings: a bar at the end of his left eyebrow (the right side of the portrait), and a
# small earring (only where his ear shows: not under the Finn hood).
BROW_PIERCING = {10: (21, "P"), 12: (21, "P")}
EARRING = {15: (7, "P")}
HAIR_EXTRAS = {**BROW_PIERCING, **EARRING}

# --- BMO ------------------------------------------------------------------------------------

BMO_PALETTE = {
    "O": rgb("2e2a33"),
    "B": rgb("63c5b5"),
    "b": rgb("3e9384"),
    "M": rgb("d2f5dc"),  # screen
    "m": rgb("a9dcc0"),
    "E": rgb("2e2a33"),  # face on the screen
    "Y": rgb("f2c94c"),  # d-pad
    "R": rgb("e05a5a"),
    "G": rgb("6cc070"),
    "U": rgb("4f8fd8"),
    "#": rgb("8bd36a"),  # the Lich's green, for the confused face
    "p": rgb("f2a7b5"),
}

BMO_BASE = _check(
    [
        "................................",
        "................................",
        "....OOOOOOOOOOOOOOOOOOOOOOOO....",
        "...OBBBBBBBBBBBBBBBBBBBBBBBBO...",
        "...OBBBBBBBBBBBBBBBBBBBBBBBbO...",
        "...OBBOOOOOOOOOOOOOOOOOOOOBbO...",
        "...OBOMMMMMMMMMMMMMMMMMMMMObO...",
        "...OBOMMMMMMMMMMMMMMMMMMMMObO...",
        "...OBOMMMMMMMMMMMMMMMMMMMMObO...",
        "...OBOMMMMMMMMMMMMMMMMMMMMObO...",
        "...OBOMMMMMMMMMMMMMMMMMMMMObO...",
        "...OBOMMMMMMMMMMMMMMMMMMMMObO...",
        "...OBOMMMMMMMMMMMMMMMMMMMMObO...",
        "...OBOMMMMMMMMMMMMMMMMMMMMObO...",
        "...OBOMMMMMMMMMMMMMMMMMMMMObO...",
        "...OBOMMMMMMMMMMMMMMMMMMMMObO...",
        "...OBOMMMMMMMMMMMMMMMMMMMMObO...",
        "...OBOMMMMMMMMMMMMMMMMMMMMObO...",
        "...OBOmmmmmmmmmmmmmmmmmmmmObO...",
        "...OBBOOOOOOOOOOOOOOOOOOOOBbO...",
        "...OBBBBBBBBBBBBBBBBBBBBBBBbO...",
        "...OBBBBBBBBBBBBBBBBBBBBBBBbO...",
        "...OBBBBYYBBBBBBBBBBBBBUUBBbO...",
        "...OBBBBYYBBBBBBBBBBBBUUUUBbO...",
        "...OBBYYYYYYBBBBBBBBBBBUUBBbO...",
        "...OBBYYYYYYBBBBBBBGGBBBBBBbO...",
        "...OBBBBYYBBBBBBBBGGGGBRRBBbO...",
        "...OBBBBYYBBBBBBBBBGGBRRRRBbO...",
        "...OBBBBBBBBBBBBBBBBBBBRRBBbO...",
        "...ObBBBBBBBBBBBBBBBBBBBBBbbO...",
        "....ObbbbbbbbbbbbbbbbbbbbbbO....",
        ".....OOOOOOOOOOOOOOOOOOOOOO.....",
    ]
)

# BMO's face patches (rows 11-17, columns 10-21), on the screen.
BMO_FACES: dict[str, list[str]] = {
    "normal": [
        "SSEESSSSEESS",
        "SSEESSSSEESS",
        "SSSSSSSSSSSS",
        "SSSSSSSSSSSS",
        "SSSEEEEEESSS",
        "SSSSSSSSSSSS",
        "SSSSSSSSSSSS",
    ],
    "feliz": [
        "SSSESSSSESSS",
        "SSESESSESESS",
        "SSSSSSSSSSSS",
        "SpSSSSSSSSpS",
        "SSEEEEEEEESS",
        "SSSEEEEEESSS",
        "SSSSSSSSSSSS",
    ],
    "surpreso": [
        "SEEESSSSEEES",
        "SEEESSSSEEES",
        "SSSSSSSSSSSS",
        "SSSSSEESSSSS",
        "SSSSESSESSSS",
        "SSSSSEESSSSS",
        "SSSSSSSSSSSS",
    ],
    "confuso": [
        "SSEESSSSESES",
        "SSEESSSSSESS",
        "SSSSSSSSESES",
        "SSSSSSSSSSSS",
        "SSSEESEESSSS",
        "SSSSES#ESSSS",
        "SSSSSSSSSSSS",
    ],
}


def _bmo_face(rows: list[str]) -> list[str]:
    # 'S' in BMO's patches is the screen.
    return [r.replace("S", "M") for r in rows]


# --- sheets ---------------------------------------------------------------------------------

#: file → (base, faces, palette, layer drawn over the face). The order of `faces` is the order
#: of the frames, and must match `portraits/content.ts`.
SHEETS: dict[str, tuple[Grid, dict[str, list[str]], dict, dict | None]] = {
    "babi.png": (BABI_BASE, BABI_FACES, BABI_PALETTE, None),
    "luis-finn.png": (LUIS_FINN, LUIS_FACES, LUIS_PALETTE, BROW_PIERCING),
    "luis-russian.png": (LUIS_RUSSIAN, LUIS_FACES, LUIS_PALETTE, {**HAIR_EXTRAS, **FANGS}),
    "luis-louis.png": (
        LUIS_LOUIS,
        LUIS_FACES,
        LUIS_PALETTE,
        {**LOUIS_GLASSES, **FANGS, **HAIR_EXTRAS},
    ),
    "luis-shower.png": (LUIS_SHOWER, LUIS_FACES, LUIS_PALETTE, HAIR_EXTRAS),
    "bmo.png": (BMO_BASE, {k: _bmo_face(v) for k, v in BMO_FACES.items()}, BMO_PALETTE, None),
}

EXPRESSIONS = {name: list(faces) for name, (_, faces, _, _) in SHEETS.items()}


def frames_of(name: str) -> list[Image.Image]:
    base, faces, palette, layer = SHEETS[name]
    out = []
    for rows in faces.values():
        grid = _apply(base, _face(rows))
        if layer:
            grid = _overlay(grid, layer)
        out.append(render(grid, palette))
    return out


def build(root: Path) -> list[Path]:
    root.mkdir(parents=True, exist_ok=True)
    written = []
    for name in SHEETS:
        path = root / name
        strip(frames_of(name)).save(path)
        written.append(path)
    return written
