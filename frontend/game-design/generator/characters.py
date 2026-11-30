"""Player character spritesheet (Warrior Luís), 16x24 frames.

Layout: rows = down, left, right, up; columns = stand, step A, step B.
Phaser loads it with `load.spritesheet(key, url, { frameWidth: 16, frameHeight: 24 })`.
"""

from __future__ import annotations

from pathlib import Path

from PIL import Image

from pixel import rgb

FRAME_W, FRAME_H = 16, 24

PALETTE = {
    ".": (0, 0, 0, 0),
    "O": rgb("2e2a33"),
    "H": rgb("4a2c1e"),
    "h": rgb("6b4330"),
    "S": rgb("f2c9a0"),
    "s": rgb("d9a77e"),
    "E": rgb("2e2a33"),
    "R": rgb("d6453a"),
    "r": rgb("a8322b"),
    "W": rgb("f4f1e8"),
    "B": rgb("3b5ea8"),
    "b": rgb("2c4680"),
    "K": rgb("5a3a2a"),
}

HEAD_DOWN = [
    "................",
    ".....OOOOOO.....",
    "....OHHHHHHO....",
    "...OHHhHHHHHO...",
    "...OHHHHHHHhO...",
    "...OHhSSSShHO...",
    "...OhSSSSSShO...",
    "...OSESSSSESO...",
    "...OSSSSSSSSO...",
    "....OSSssSSO....",
    ".....OOSSOO.....",
]
HEAD_UP = [
    "................",
    ".....OOOOOO.....",
    "....OHHHHHHO....",
    "...OHHHHhHHHO...",
    "...OHHhHHHHHO...",
    "...OHHHHHHhHO...",
    "...OHhHHHHHHO...",
    "...OHHHHHhHHO...",
    "...OSHHHHHHSO...",
    "....OHHHHHHO....",
    ".....OOSSOO.....",
]
HEAD_LEFT = [
    "................",
    ".....OOOOOO.....",
    "....OHHHHHHO....",
    "...OHHHHHhHHO...",
    "...OHHHHHHHHO...",
    "...OSSHHHHHhO...",
    "...OSSSShHHHO...",
    "...OESSShHHHO...",
    "..OSSSSSSShHO...",
    "...OSSSSSSSO....",
    "....OOSSSOO.....",
]
BODY_FRONT = [
    "....ORRWWRRO....",
    "...ORRRRRRRRO...",
    "..ORrRRRRRRrRO..",
    "..OSOrRRRRrOSO..",
    "..OSORRRRRROSO..",
    "...OObBBBBbOO...",
]
BODY_BACK = [
    "....ORRRRRRO....",
    "...ORRRRRRRRO...",
    "..ORrRRRRRRrRO..",
    "..OSOrRRRRrOSO..",
    "..OSORRRRRROSO..",
    "...OObBBBBbOO...",
]
BODY_LEFT = [
    ".....ORRRRO.....",
    "....ORRRRRRO....",
    "....ORRRRRrO....",
    "....ORSSRRrO....",
    "....ORSSRRrO....",
    ".....OBBBBO.....",
]
LEGS_FRONT = {
    "stand": [
        "....OBBBBBBO....",
        "....OBBbbBBO....",
        "....OBBOOBBO....",
        "....OBBOOBBO....",
        "....OKKOOKKO....",
        "....OKKOOKKO....",
        ".....OO..OO.....",
    ],
    "a": [
        "....OBBBBBBO....",
        "....OBBbbBBO....",
        "....OBBOOBBO....",
        "....OBBO.OKKO...",
        "....OKKO.OOO....",
        "....OKKO........",
        ".....OO.........",
    ],
    "b": [
        "....OBBBBBBO....",
        "....OBBbbBBO....",
        "....OBBOOBBO....",
        "...OKKO.OBBO....",
        "....OOO.OKKO....",
        "........OKKO....",
        ".........OO.....",
    ],
}
LEGS_SIDE = {
    "stand": [
        ".....OBBBBO.....",
        ".....OBBbBO.....",
        ".....OBBbBO.....",
        ".....OBBbBO.....",
        ".....OKKKKO.....",
        "....OKKKKKO.....",
        ".....OOOOO......",
    ],
    "a": [
        ".....OBBBBO.....",
        "....OBBOBBO.....",
        "...OBBO.OBBO....",
        "...OBBO.OBBO....",
        "..OKKKO.OKKO....",
        "..OOOO..OOOO....",
        "................",
    ],
    "b": [
        ".....OBBBBO.....",
        ".....OBBBBO.....",
        "....OBBOBBO.....",
        "....OBBOOBBO....",
        "...OKKKOOKKO....",
        "...OOOO.OOOO....",
        "................",
    ],
}


def _frame(head: list[str], body: list[str], legs: list[str]) -> list[str]:
    rows = head + body + legs
    assert len(rows) == FRAME_H, len(rows)
    for r in rows:
        assert len(r) == FRAME_W, r
    return rows


def frames() -> dict[str, list[list[str]]]:
    down = [_frame(HEAD_DOWN, BODY_FRONT, LEGS_FRONT[k]) for k in ("stand", "a", "b")]
    up = [_frame(HEAD_UP, BODY_BACK, LEGS_FRONT[k]) for k in ("stand", "b", "a")]
    left = [_frame(HEAD_LEFT, BODY_LEFT, LEGS_SIDE[k]) for k in ("stand", "a", "b")]
    right = [[row[::-1] for row in f] for f in left]
    return {"down": down, "left": left, "right": right, "up": up}


def build_spritesheet(path: Path) -> None:
    order = ["down", "left", "right", "up"]
    fr = frames()
    sheet = Image.new("RGBA", (FRAME_W * 3, FRAME_H * len(order)), (0, 0, 0, 0))
    for row, direction in enumerate(order):
        for col, frame in enumerate(fr[direction]):
            for y, line in enumerate(frame):
                for x, ch in enumerate(line):
                    sheet.putpixel((col * FRAME_W + x, row * FRAME_H + y), PALETTE[ch])
    path.parent.mkdir(parents=True, exist_ok=True)
    sheet.save(path)
