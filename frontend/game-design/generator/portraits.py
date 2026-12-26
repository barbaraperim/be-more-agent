"""Dialogue portraits: a 32x32 bust beside the dialogue box, one frame per expression.

Each sheet is a horizontal strip of 32x32 frames, in the order of its `EXPRESSIONS` entry (the
game reads the same order from `frontend/src/features/games/portraits/content.ts`).

- Babi: wavy dark-brown hair to the shoulders with short choppy bangs (from the owner's
  photo), dark lipstick, her sprite's cream blouse and black corset.
- Luís: dark curly hair with curls on the forehead, an eyebrow piercing and an earring (from
  the owner's photo); one sheet per outfit (the Finn hood, "Vampiro russo", Louis de Pointe du
  Lac, the shower's towel), the same face and expressions.
- BMO: the teal console from the Transit app's mini face, the face on its screen.
- Their friends, from their sprites (which came from the owner's photos; only the look): Annie
  (a curly updo, green eyeshadow, silver hoops, the yellow-green lace top), Vic (long
  strawberry-blonde hair, round glasses, red lipstick, a black band tee), Belly (wavy burgundy
  hair with a lock over the forehead, pearl choker, white blouse with little stars) and Gi
  (short, straight dark brown hair with curtain bangs, a black halter top).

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


def _sym(half: str) -> str:
    """A 16-wide left half and its mirror: a symmetric 32-wide row."""
    assert len(half) == SIZE // 2, (len(half), half)
    return half + half[::-1]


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


def _curly_hair(
    head: list[str],
    back: list[tuple[float, float, float]] = _CURLS_BACK,
    front: list[tuple[float, float, float]] = _CURLS_FRONT,
) -> list[str]:
    """Paints each curl as a little ringlet, outlines the hair against the background, and
    keeps the rest of the head. `back` curls stay behind the face; `front` ones cover it."""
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

    paint(back, over_skin=False)
    paint(front, over_skin=True)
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


# --- Friends: Gi, Annie, Vic, Belly ---------------------------------------------------------
# Their looks come from their sprites (cast.py GI and ANNIE, town_cast.py vic and belly), which
# came from photos the owner shared: only the look.

# Gi: short, straight dark brown hair (cut just under the chin) with curtain bangs, a black
# halter crop top.
GI_PALETTE = {
    "O": rgb("2e2a33"),
    "S": rgb("eec2a2"),
    "s": rgb("d6a688"),
    "E": rgb("2a1a16"),
    "W": rgb("ffffff"),
    "H": rgb("2b1d1a"),
    "h": rgb("4a3229"),
    "B": rgb("3a2620"),
    "p": rgb("e9a395"),
    "m": rgb("c0686a"),
    "K": rgb("1c1b21"),  # black halter top
    "k": rgb("3a3842"),
}

GI_BASE = _check(
    [
        _sym(r)
        for r in [
            "................",
            "...........OOOOO",
            ".........OOHHHHH",
            "........OHHHHhhH",
            ".......OHHHhhHHH",
            "......OHHHHHHHHH",
            ".....OHHHHHHHHHH",
            ".....OHHHHHHHHHh",
            # curtain bangs: parted in the middle, the forehead an arch between them
            "....OHHHHHHHHHHS",
            "....OHHHHHHHHHSS",
            "....OHHhHHHHHSSS",
            "....OHHhHHHHSSSS",
            "....OHHhHHHSSSSS",
            "....OHHhHHSSSSSS",
            "....OHHhHHSSSSSS",
            "....OHHhHHSSSSSS",
            "....OHHhHHSSSSSS",
            "....OHHhHHSSSSSS",
            "....OHHhHHOSSSSS",
            "....OHHhHHHOSSSS",
            "....OHHhHHHHOSSS",
            # straight, cut just under the chin
            ".....OOOOOOOOsSS",
            "............OSSS",
            # bare shoulders; the halter's straps open from the neck
            "......OOOOOOSKSS",
            "....OOSSSSSSKSSS",
            "...OSSSSSSSKSSSS",
            "..OSSSSSSSSKKKSS",
            ".OSSSSSSSSKKKKKS",
            ".OSSSSSSSKKKKKKK",
            ".OSSSSSSOKKKKKKK",
            ".OSsSSSOKKkKKKKK",
            ".OSsSSSOKKkKKKKK",
        ]
    ]
)

# Gi's faces keep the ends of her bangs (H) on rows 11-12.
GI_FACES: dict[str, list[str]] = {
    "normal": [
        "HHBBSSSSBBHH",
        "HSSSSSSSSSSH",
        "SSEWSSSSEWSS",
        "SSEESSSSEESS",
        "SpSSSSSSSSpS",
        "SSSSSSSSSSSS",
        "SSSSSmmSSSSS",
    ],
    "feliz": [
        "HHBBSSSSBBHH",
        "HSSSSSSSSSSH",
        "SSESSSSSSESS",
        "SESESSSSESES",
        "SppSSSSSSppS",
        "SSSmSSSSmSSS",
        "SSSSmmmmSSSS",
    ],
    "surpresa": [
        "HBBSSSSSSBBH",
        "HSSSSSSSSSSH",
        "SSEWSSSSEWSS",
        "SSEESSSSEESS",
        "SpEESSSSEEpS",
        "SSSSSmmSSSSS",
        "SSSSSmmSSSSS",
    ],
    "brava": [
        "HBSSSSSSSSBH",
        "HSBBSSSSBBSH",
        "SSEESSSSEESS",
        "SSEESSSSEESS",
        "SpSSSSSSSSpS",
        "SSSSSmmSSSSS",
        "SSSSmSSmSSSS",
    ],
}

# Annie: dark curls in a messy updo with lighter streaks and curly bangs, green eyeshadow, dark
# lips, silver hoops, a black choker, a yellow-green lace top over black.
ANNIE_PALETTE = {
    "O": rgb("2e2a33"),
    "S": rgb("f0c6a6"),
    "s": rgb("dcae8e"),
    "E": rgb("241816"),
    "W": rgb("ffffff"),
    "H": rgb("2a1d19"),
    "h": rgb("5e4232"),
    "l": rgb("a07850"),  # lighter streaks
    "K": rgb("160f0d"),
    "B": rgb("2a1d19"),
    "Z": rgb("9cbf3a"),  # green eyeshadow
    "p": rgb("e9a395"),
    "m": rgb("7a2e34"),  # dark lips
    "e": rgb("b4bcc7"),  # silver hoops
    "k": rgb("141217"),  # choker
    "Y": rgb("c9cf3c"),  # yellow-green lace
    "y": rgb("2a2430"),  # black under the lace
}

_ANNIE_HEAD = [
    _sym(r)
    for r in [
        "................",
        "................",
        "................",
        "................",
        "................",
        "...........OOOOO",
        ".........OOHHHHH",
        "........OHHHhHHH",
        ".......OHHhHHHHH",
        ".......OHhHSSSSS",
        ".......OHHSSSSSS",
        ".......OHHSSSSSS",
        "........OHSSSSSS",
        ".......OsSSSSSSS",
        ".......OsSSSSSSS",
        ".......OsSSSSSSS",
        "........OSSSSSSS",
        "........OSSSSSSS",
        ".........OSSSSSS",
        "..........OSSSSS",
        "...........OOSSS",
        "............Okkk",
        "............OSSS",
    ]
]

# The updo: a bun of curls on top (behind), curly bangs and two loose curls in front.
_ANNIE_CURLS_BACK = [
    (16.0, 2.6, 2.5), (13.0, 3.6, 2.0), (19.0, 3.6, 2.0), (14.6, 1.4, 1.4), (17.6, 1.4, 1.4),
]
_ANNIE_CURLS_FRONT = [
    (10.8, 8.9, 1.5), (13.4, 8.4, 1.7), (16.0, 8.2, 1.7), (18.6, 8.4, 1.7), (21.2, 8.9, 1.5),
    (9.3, 11.6, 1.1), (22.7, 11.6, 1.1),
]

_ANNIE_BODY = [
    _sym(r)
    for r in [
        "......OOOOOOOSSS",
        "....OOLLLLLLLOSS",
        "...OLLLLLLLLLLOS",
        "..OLLLLLLLLLLLyy",
        ".OLLLLLLLLLLLLLy",
        ".OLLLLLLLLLLLLLL",
        ".OLLLLLLLLLLLLLL",
        ".OLLLLLLLLLLLLLL",
        ".OLLLLLLLLLLLLLL",
    ]
]


def _lace(rows: list[str]) -> list[str]:
    """'L' becomes the yellow-green lace, its holes showing the black top under it."""
    out = []
    for y, row in enumerate(rows):
        out.append(
            "".join(
                ("y" if y % 2 == 0 and (x + y) % 4 == 0 else "Y") if ch == "L" else ch
                for x, ch in enumerate(row)
            )
        )
    return out


ANNIE_BASE = _check(
    _overlay(
        _curly_hair(_ANNIE_HEAD, _ANNIE_CURLS_BACK, _ANNIE_CURLS_FRONT) + _lace(_ANNIE_BODY),
        # silver hoops under the ears, and a few lighter streaks in the curls
        {15: (7, "e________________e"), 16: (6, "e_e______________e_e"), 17: (7, "e________________e")}
        | {2: (14, "l"), 3: (18, "l"), 4: (12, "l"), 8: (15, "l"), 7: (20, "l")},
    )
)

ANNIE_FACES: dict[str, list[str]] = {
    "normal": [
        "SSBBSSSSBBSS",
        "SSZZSSSSZZSS",
        "SSEWSSSSEWSS",
        "SSEESSSSEESS",
        "SpSSSSSSSSpS",
        "SSSSSSSSSSSS",
        "SSSSSmmSSSSS",
    ],
    "feliz": [
        "SSBBSSSSBBSS",
        "SSZZSSSSZZSS",
        "SSESSSSSSESS",
        "SESESSSSESES",
        "SppSSSSSSppS",
        "SSSmSSSSmSSS",
        "SSSSmmmmSSSS",
    ],
    "sapeca": [
        "SSBBSSSSSSSS",
        "SSZZSSSSBBBS",
        "SSEWSSSSSSSS",
        "SSEESSSSEEES",
        "SpSSSSSSSSpS",
        "SSSSSSSSmSSS",
        "SSSSSmmmSSSS",
    ],
    "desconfiada": [
        "SSSSSSSSSSSS",
        "SBBBSSSSBBBS",
        "SSZZSSSSZZSS",
        "SSEESSSSEESS",
        "SpSSSSSSSSpS",
        "SSSSSSSSSSSS",
        "SSSSSSmmmSSS",
    ],
    "surpresa": [
        "SBBSSSSSSBBS",
        "SSZZSSSSZZSS",
        "SSEWSSSSEWSS",
        "SSEESSSSEESS",
        "SpSSSSSSSSpS",
        "SSSSSmmSSSSS",
        "SSSSSmmSSSSS",
    ],
}

# Vic: long strawberry-blonde hair with a side part, round glasses, red lipstick, a black band
# tee over a white shirt.
VIC_PALETTE = {
    "O": rgb("2e2a33"),
    "S": rgb("f3d0b8"),
    "s": rgb("dcae94"),
    "E": rgb("1d1214"),
    "W": rgb("ffffff"),
    "H": rgb("d39a5c"),
    "h": rgb("ecc38a"),
    "B": rgb("a8703e"),
    "p": rgb("f0a8a0"),
    "m": rgb("c0262e"),  # red lipstick
    "G": rgb("3a3036"),  # glasses
    "C": rgb("2f2e33"),  # black band tee
    "c": rgb("1f1e22"),
    "w": rgb("f2efe8"),  # white shirt under it
    "P": rgb("c9737a"),  # the band print
}

VIC_BASE = _check(
    _overlay(
        [
            _sym(r)
            for r in [
                "................",
                "...........OOOOO",
                ".........OOHHHHH",
                "........OHHHHHHH",
                ".......OHHHHhHHH",
                "......OHHHHhHHHH",
                "......OHHHhHHHHH",
                ".....OHHHhHHHHHH",
                ".....OHHhHHHHHHH",
                ".....OHHhHSSSSSS",
                "....OHHhHHSSSSSS",
                "....OHHhHHSSSSSS",
                "....OHhHHHSSSSSS",
                "....OHhHHHSSSSSS",
                "....OHhHHHSSSSSS",
                "....OHhHHHSSSSSS",
                "....OHhHHHSSSSSS",
                "....OhHHHHSSSSSS",
                "....OhHHHHOSSSSS",
                "....OhHHHHHOSSSS",
                "....OHhHHHHHOSSS",
                "....OHhHHHHHOsSS",
                "...OHHhHHHHHOSSS",
                "..OHHhHHHHHCwSSS",
                ".OCHHhHHHHHCCwwS",
                ".OCHHhHHHHHCCCww",
                "OCcHHhHHHHCCCCCC",
                "OCcCHhHHHOCCCCCC",
                "OCcCOhHHOCCCCCCC",
                "OCcCCOHOCCCCCCCC",
                "OCcCCCOCCCCCCCCC",
                "OCcCCCCCCCCCCCCC",
            ]
        ],
        # the side part: her hair sweeps to the right over the forehead; the band print
        {8: (12, "h"), 9: (16, "HHHhHH"), 27: (13, "PPPPPP"), 28: (13, "PCPPCP"), 29: (13, "PPPPPP"), 30: (14, "PCCP")},
    )
)

# Round glasses, drawn over the eyes of every face.
VIC_GLASSES = {
    12: (11, "GGGG__GGGG"),
    13: (10, "G____GG____G"),
    14: (10, "G____GG____G"),
    15: (11, "GGGG__GGGG"),
}

VIC_FACES: dict[str, list[str]] = {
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
        "SpSSSSSSSSpS",
        "SSSmSSSSmSSS",
        "SSSSmmmmSSSS",
    ],
    "desconfiada": [
        "SBBBSSSSBBBS",
        "SSSSSSSSSSSS",
        "SSSSSSSSSSSS",
        "SSEESSSSEESS",
        "SpSSSSSSSSpS",
        "SSSSSSSSSSSS",
        "SSSSSSmmmSSS",
    ],
    "surpresa": [
        "SSBBSSSSBBSS",
        "SSSSSSSSSSSS",
        "SSSSSSSSSSSS",
        "SSEWSSSSEWSS",
        "SSEESSSSEESS",
        "SpSSSSSSSSpS",
        "SSSSSmmSSSSS",
        "SSSSSmmSSSSS",
    ],
}

# Belly: wavy burgundy hair past the shoulders with a lock over the forehead and volume at the
# sides, a pearl choker, a white blouse with little red and lilac stars, a tattoo on her arm.
BELLY_PALETTE = {
    "O": rgb("2e2a33"),
    "S": rgb("deb08c"),
    "s": rgb("c08f6c"),
    "E": rgb("1d1214"),
    "W": rgb("ffffff"),
    "H": rgb("7a1f2e"),
    "h": rgb("a3364a"),
    "B": rgb("5a1a24"),
    "p": rgb("e0957f"),
    "m": rgb("a8645a"),
    "e": rgb("f3eee2"),  # pearls
    "f": rgb("cfc6b4"),
    "X": rgb("f4f2f0"),  # white blouse
    "x": rgb("d8d4d0"),
    "r": rgb("e0503c"),  # red stars
    "b": rgb("a99ad8"),  # lilac stars
    "t": rgb("5a4434"),  # tattoo
}

BELLY_BASE = _check(
    _overlay(
        [
            _sym(r)
            for r in [
                "................",
                "..........OOOOOO",
                "........OOHHHHHH",
                ".......OHHHHHHHH",
                "......OHHHHhHHHH",
                ".....OHHHhHHHHHH",
                "....OHHHhHHHHHHH",
                "...OHHHhHHHHHHHH",
                "...OHHhHHHHHHHHH",
                "...OHHhHHHSSSSSS",
                "..OHHhHHHHSSSSSS",
                "..OHHHhHHHSSSSSS",
                "..OHHHHhHHSSSSSS",
                ".OHHHHHhHHSSSSSS",
                ".OHHHHhHHHSSSSSS",
                "..OHHhHHHHSSSSSS",
                "..OHhHHHHHSSSSSS",
                ".OHHhHHHHHSSSSSS",
                ".OHHHhHHHHOSSSSS",
                "..OHHHhHHHHOSSSS",
                "..OHHHHhHHHHOSSS",
                ".OHHHHHhHHHHOefe",
                ".OHHHHhHHHHHOSSS",
                ".OHHHhHHHXXXXSSS",
                "OHHhHHHHXXXXXXSS",
                "OHhHHHHXXXXXXXXS",
                "OHHhHHHXXXXXXXXX",
                "OHHHhHOXXXXXXXXX",
                "OSOHhHOXXXXXXXXX",
                "OSSOHOXXXXXXXXXX",
                "OSSSOXXXXXXXXXXx",
                "OSSSOXXXXXXXXXXx",
            ]
        ],
        # the lock over her forehead, from the left; stars on the blouse; the tattoo
        {9: (10, "HHHhHH"), 10: (10, "HHhH")}
        | {25: (9, "r"), 26: (21, "b"), 27: (12, "b"), 28: (24, "r"), 29: (8, "b"), 30: (17, "r"), 31: (11, "r")},
    )
)
BELLY_BASE = _overlay(BELLY_BASE, {26: (25, "r"), 29: (20, "b"), 28: (1, "t"), 29: (2, "t"), 30: (1, "t")})

BELLY_FACES: dict[str, list[str]] = {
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
    "desconfiada": [
        "SSSSSSSSSSSS",
        "SBBBSSSSBBBS",
        "SSSSSSSSSSSS",
        "SSEESSSSEESS",
        "SpSSSSSSSSpS",
        "SSSSSSSSSSSS",
        "SSSSSSmmmSSS",
    ],
    "surpresa": [
        "SBBSSSSSSBBS",
        "SSSSSSSSSSSS",
        "SSEWSSSSEWSS",
        "SSEESSSSEESS",
        "SpEESSSSEEpS",
        "SSSSSmmSSSSS",
        "SSSSSmmSSSSS",
    ],
}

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
    "annie.png": (ANNIE_BASE, ANNIE_FACES, ANNIE_PALETTE, None),
    "vic.png": (VIC_BASE, VIC_FACES, VIC_PALETTE, VIC_GLASSES),
    "belly.png": (BELLY_BASE, BELLY_FACES, BELLY_PALETTE, None),
    "gi.png": (GI_BASE, GI_FACES, GI_PALETTE, None),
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
