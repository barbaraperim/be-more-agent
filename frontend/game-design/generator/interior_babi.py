"""Princess Babi's apartment (`babi_apartment_interior`): tiles, furniture and the Tiled map.

The layout follows Bárbara's floor plan (docs/babi-apartment.md). Rooms are carved into a
grid of walls (one character per tile):

    #  wall              R  balcony railing     E  front door (right wall)
    .  living-room wood  h  bedroom herringbone o  light oak (office, Gi's bedroom)
    d  doorway (top/bottom wall)   D  doorway (side wall)
    g  glass door (horizontal)     G  glass door (vertical)
    b  balcony terracotta          t  Gi's bathroom tiles   u  Babi's bathroom tiles
    k  kitchen tiles               (space) outside

Reuses the Interior machinery and some furniture from interior.py (Luís's apartment); every
sprite drawn here is original pixel art in a warm, bohemian, slightly gothic palette.
"""

from __future__ import annotations

import math
import random

import interior as base
from interior import C, Interior, outlined_rect, shadow
from pixel import Canvas, Color, mix, rgb, shade
from sprites import OUT, Sprite
from tiled_io import TILE, TiledObject, TileMap

MAP_ID = "babi_apartment_interior"
LOCATION_ID = "babi_apartment"
T = TILE
W, H = 45, 37

# --- the plan --------------------------------------------------------------------------
# Room interiors, inclusive tile rectangles (x0, y0, x1, y1), in the order they are carved.
FLOOR_RECTS: list[tuple[str, tuple[int, int, int, int]]] = [
    ("b", (4, 1, 8, 9)),  # shared balcony (upper-left)
    (".", (10, 1, 43, 9)),  # living room
    (".", (20, 10, 34, 18)),  # living room, lower part (sofa, bookshelf)
    (".", (35, 10, 43, 12)),  # living room, by the entrance and the kitchen door
    (".", (10, 17, 24, 22)),  # hallway
    ("o", (10, 11, 18, 15)),  # Gi's bedroom
    ("o", (1, 17, 8, 22)),  # office
    ("t", (10, 24, 16, 29)),  # Gi's bathroom
    ("u", (18, 24, 24, 29)),  # Babi's bathroom (suite)
    ("h", (26, 20, 34, 29)),  # Babi's bedroom
    ("k", (36, 14, 43, 29)),  # kitchen
    ("b", (26, 31, 34, 35)),  # private balcony
]
OPENINGS: list[tuple[str, list[tuple[int, int]]]] = [
    ("G", [(9, y) for y in range(3, 7)]),  # living room ↔ shared balcony (sliding glass)
    ("d", [(12, 16), (13, 16)]),  # Gi's bedroom (bottom wall)
    ("D", [(9, 19), (9, 20)]),  # office (right wall)
    ("d", [(12, 23), (13, 23)]),  # Gi's bathroom (top wall)
    ("D", [(25, 20), (25, 21)]),  # Babi's bedroom (upper part of the left wall)
    ("D", [(25, 26), (25, 27)]),  # bedroom ↔ Babi's bathroom (lower part of the left wall)
    ("d", [(38, 13), (39, 13)]),  # kitchen (top wall)
    ("g", [(30, 30), (31, 30), (32, 30)]),  # bedroom ↔ private balcony
    ("E", [(44, 6), (44, 7)]),  # front door (right wall of the living room)
]
RAILINGS = (
    [(x, 0) for x in range(3, 9)]
    + [(3, y) for y in range(1, 10)]
    + [(x, 36) for x in range(25, 36)]
    + [(25, y) for y in range(31, 36)]
    + [(35, y) for y in range(31, 36)]
)


def make_plan() -> list[str]:
    grid = [[" "] * W for _ in range(H)]
    for _, (x0, y0, x1, y1) in FLOOR_RECTS:  # walls around every room
        for y in range(y0 - 1, y1 + 2):
            for x in range(x0 - 1, x1 + 2):
                grid[y][x] = "#"
    for ch, (x0, y0, x1, y1) in FLOOR_RECTS:
        for y in range(y0, y1 + 1):
            for x in range(x0, x1 + 1):
                grid[y][x] = ch
    for x, y in RAILINGS:
        grid[y][x] = "R"
    for ch, cells in OPENINGS:
        for x, y in cells:
            grid[y][x] = ch
    return ["".join(row) for row in grid]


PLAN = make_plan()
FLOORS = set(".hodDgGbtuk")

TILE_LAYERS = base.TILE_LAYERS
OBJECT_LAYERS = ["Rooms", "Interactive", "Entrances", "Transitions", "Spawns", "NPCs", "Seats", "CatSpots", "NpcSpots", "Privacy"]

# --- palette: warm orange, cream, dark brown, burgundy, muted green --------------------
P = {
    "honey": rgb("c98a52"),
    "honey_l": rgb("d99d63"),
    "honey_d": rgb("ab7140"),
    "honey_seam": rgb("98613a"),
    "oak": rgb("dcb88a"),
    "oak_l": rgb("e8c99d"),
    "oak_d": rgb("c6a074"),
    "oak_seam": rgb("b38d62"),
    "ebony": rgb("5a3a2c"),
    "ebony_l": rgb("6f4a37"),
    "ebony_d": rgb("442a20"),
    "cream": rgb("f4ead2"),
    "cream_d": rgb("e2d4b4"),
    "wall": rgb("f0e2c6"),
    "wall_d": rgb("dcc9a6"),
    "plum_wall": rgb("6e2f43"),
    "plum_wall_d": rgb("5a2537"),
    "plum_wall_l": rgb("84405a"),
    "cap": rgb("4e3a36"),
    "cap_l": rgb("6a524b"),
    "cap_d": rgb("372825"),
    "base": rgb("6b4a35"),
    "burgundy": rgb("7e2a3e"),
    "burgundy_l": rgb("9a3a52"),
    "burgundy_d": rgb("5e1e2e"),
    "orange": rgb("d9783a"),
    "orange_l": rgb("eb9655"),
    "orange_d": rgb("b25c28"),
    "sage": rgb("8a9a72"),
    "sage_l": rgb("a3b28a"),
    "sage_d": rgb("6c7a58"),
    "gray": rgb("8d8a8c"),
    "gray_l": rgb("a7a3a4"),
    "gray_d": rgb("6e6b6d"),
    "gold": rgb("e3b04b"),
    "gold_l": rgb("f4d27a"),
    "gold_d": rgb("b07f2a"),
    "black": rgb("231f25"),
    "ink": rgb("2c2630"),
    "vinyl": rgb("1b181d"),
    "pink": rgb("e0569a"),
    "navy": rgb("2e3a5e"),
    "screen": rgb("1e2633"),
    "glow": rgb("7fd3c4"),
}


def _rng(*key: object) -> random.Random:
    return random.Random("babi/" + "/".join(map(str, key)))


# --- floors ----------------------------------------------------------------------------
def planks(x: int, y: int, tones: tuple[Color, Color, Color, Color]) -> Canvas:
    """Horizontal planks with staggered seams (same construction as Luís's floor)."""
    main, light, dark, seam_c = tones
    cv = Canvas(T, T, main)
    rng = _rng("planks", x, y, main)
    for row in range(4):
        py = row * 4
        tone = [main, light, dark, main][(row + y * 4 + (x // 3)) % 4]
        cv.rect(0, py, T, 4, tone)
        cv.hline(0, py + 3, T, seam_c)
        seam = (row * 7 + y * 13 + 5) % 24 - x * T % 24
        for sx in (seam % 24, seam % 24 + 24):
            if 0 <= sx < T:
                cv.vline(sx, py, 3, seam_c)
        for _ in range(2):
            cv.px(rng.randrange(T), py + rng.randrange(3), shade(tone, 0.92))
    return cv


def living_wood(x: int, y: int) -> Canvas:
    return planks(x, y, (P["honey"], P["honey_l"], P["honey_d"], P["honey_seam"]))


def light_oak(x: int, y: int) -> Canvas:
    return planks(x, y, (P["oak"], P["oak_l"], P["oak_d"], P["oak_seam"]))


def herringbone(x: int, y: int) -> Canvas:
    """Dark walnut herringbone (the bedroom): 8x4 blocks in a zigzag."""
    cv = Canvas(T, T, P["ebony_l"])
    tones = [P["ebony_l"], shade(P["ebony_l"], 1.12), P["ebony"], shade(P["ebony_l"], 0.94)]
    for by in range(-1, 5):
        for bx in range(-1, 3):
            gx = x * 2 + bx
            gy = y * 4 + by
            tone = tones[(gx + gy * 3) % 4]
            if (gx + gy) % 2 == 0:  # horizontal block
                px, py, w, h = bx * 8, by * 4, 8, 4
            else:  # vertical block, offset
                px, py, w, h = bx * 8 + 2, by * 4 - 2, 4, 8
            cv.rect(px, py, w, h, tone)
            cv.frame(px, py, w, h, P["ebony_d"])
    return cv


def threshold(x: int, y: int, vertical: bool, floor: Canvas) -> Canvas:
    cv = floor
    if vertical:
        cv.rect(6, 0, 4, T, P["ebony_l"])
        cv.vline(6, 0, T, P["ebony_d"])
        cv.vline(9, 0, T, P["ebony_d"])
    else:
        cv.rect(0, 6, T, 4, P["ebony_l"])
        cv.hline(0, 6, T, P["ebony_d"])
        cv.hline(0, 9, T, P["ebony_d"])
    return cv


def glass_track(x: int, y: int, vertical: bool, inside: Canvas) -> Canvas:
    cv = inside
    if vertical:  # balcony on the left
        cv.rect(0, 0, 5, T, C["terra"])
        for xx, col in ((5, C["steel_d"]), (6, C["steel_l"]), (7, C["steel_d"])):
            cv.vline(xx, 0, T, col)
    else:  # balcony below
        cv.rect(0, 11, T, 5, C["terra"])
        for yy, col in ((8, C["steel_d"]), (9, C["steel_l"]), (10, C["steel_d"])):
            cv.hline(0, yy, T, col)
    return cv


def gi_bath_tile(x: int, y: int) -> Canvas:
    """Plain white ceramic with a sage accent row (Gi's bathroom: neutral)."""
    cv = Canvas(T, T, rgb("eef0ea"))
    for yy in (7, 15):
        cv.hline(0, yy, T, rgb("cfd5cb"))
    for xx in (7, 15):
        cv.vline(xx, 0, T, rgb("cfd5cb"))
    if y % 4 == 0:
        cv.rect(0, 0, T, 7, P["sage_l"])
        cv.hline(0, 7, T, P["sage_d"])
    cv.px(2, 2, C["white"])
    return cv


def babi_bath_tile(x: int, y: int) -> Canvas:
    """Cream and burgundy checkerboard with tiny gold dots (Babi's suite)."""
    cv = Canvas(T, T, P["cream"])
    for gx in (0, 8):
        for gy in (0, 8):
            dark = ((x * 2 + gx // 8) + (y * 2 + gy // 8)) % 2 == 0
            cv.rect(gx, gy, 8, 8, P["burgundy"] if dark else P["cream"])
            if not dark:
                cv.px(gx + 3, gy + 3, P["gold_l"])
    cv.hline(0, 15, T, P["cream_d"])
    cv.vline(15, 0, T, P["cream_d"])
    return cv


def kitchen_tile(x: int, y: int) -> Canvas:
    """Ladrilho hidráulico in muted green, cream and terracotta (a different pattern from Luís's)."""
    cv = Canvas(T, T, P["cream"])
    cv.frame(0, 0, T, T, P["cream_d"])
    a = P["sage"] if (x + y) % 2 == 0 else P["sage_d"]
    for i in range(4):
        cv.hline(4 + i, 4 + i, 8 - 2 * i, a)
        cv.hline(4 + i, 11 - i, 8 - 2 * i, a)
    cv.rect(7, 7, 2, 2, C["terra"])
    for cx, cy in ((0, 0), (15, 0), (0, 15), (15, 15)):
        cv.px(cx, cy, C["terra"])
    cv.px(1, 0, C["terra_l"])
    cv.px(0, 1, C["terra_l"])
    return cv


# --- walls -----------------------------------------------------------------------------
def wall_face(x: int, y: int, plum: bool) -> Canvas:
    """Wall seen from the room below it. The bedroom gets deep plum paint with a damask dot."""
    paint, paint_d = (P["plum_wall"], P["plum_wall_d"]) if plum else (P["wall"], P["wall_d"])
    cv = Canvas(T, T, paint)
    cv.rect(0, 0, T, 4, P["cap"])
    cv.hline(0, 0, T, P["cap_l"])
    cv.hline(0, 4, T, paint_d)
    cv.rect(0, 13, T, 3, P["base"])
    cv.hline(0, 13, T, shade(P["base"], 1.2))
    if plum and x % 2 == 0:
        for px_, py_ in ((7, 7), (6, 8), (8, 8), (7, 9)):
            cv.px(px_, py_, P["plum_wall_l"])
    elif not plum and (x * 5 + y) % 7 == 0:
        cv.px(5, 8, paint_d)
    return cv


def wall_cap(edges: str) -> Canvas:
    cv = Canvas(T, T, P["cap"])
    if not edges:
        cv.rect(2, 2, T - 4, T - 4, P["cap_l"])
    if "u" not in edges:
        cv.hline(0, 0, T, P["cap_l"])
    for side in edges:
        if side == "l":
            cv.vline(0, 0, T, P["cap_d"])
            cv.vline(1, 0, T, P["cap_l"])
        if side == "r":
            cv.vline(T - 1, 0, T, P["cap_d"])
            cv.vline(T - 2, 0, T, P["cap_l"])
        if side == "u":
            cv.hline(0, 0, T, P["cap_d"])
            cv.hline(0, 1, T, P["cap_l"])
        if side == "d":
            cv.hline(0, T - 1, T, P["cap_d"])
    return cv


def railing(sides: str) -> Canvas:
    """Wrought-iron railing on terracotta. `sides` lists where the railing runs: t, b, l, r."""
    cv = Canvas(T, T, C["terra"])
    cv.hline(0, 15, T, C["terra_d"]) if "b" not in sides else None
    if "t" in sides:
        cv.rect(0, 0, T, 4, (0, 0, 0, 0))
        for bx in range(1, T, 4):
            cv.vline(bx, 3, 9, C["rail"])
            cv.px(bx, 7, C["rail_l"])
        cv.rect(0, 2, T, 2, C["rail"])
        cv.hline(0, 2, T, C["rail_l"])
        cv.hline(0, 11, T, C["rail"])
    if "b" in sides:
        cv.rect(0, 12, T, 4, (0, 0, 0, 0))
        for bx in range(1, T, 4):
            cv.vline(bx, 4, 9, C["rail"])
            cv.px(bx, 8, C["rail_l"])
        cv.rect(0, 11, T, 2, C["rail"])
        cv.hline(0, 11, T, C["rail_l"])
        cv.hline(0, 4, T, C["rail"])
    if "l" in sides:
        cv.rect(0, 0, 2, T, (0, 0, 0, 0))
        for by in range(1, T, 4):
            cv.hline(2, by, 6, C["rail"])
        cv.rect(2, 0, 2, T, C["rail"])
        cv.vline(2, 0, T, C["rail_l"])
        cv.vline(7, 0, T, C["rail"])
    if "r" in sides:
        cv.rect(14, 0, 2, T, (0, 0, 0, 0))
        for by in range(1, T, 4):
            cv.hline(8, by, 6, C["rail"])
        cv.rect(12, 0, 2, T, C["rail"])
        cv.vline(13, 0, T, C["rail_l"])
        cv.vline(8, 0, T, C["rail"])
    return cv


def front_door_side(half: int) -> Canvas:
    """The front door in the living room's right wall, seen from inside (two tiles tall)."""
    cv = Canvas(T, T, P["cap"])
    cv.rect(0, 0, 13, T, P["ebony"])
    cv.vline(0, 0, T, P["ebony_l"])
    for px_ in (3, 8):
        cv.rect(px_, 2 if half == 0 else 0, 3, 14, P["ebony_l"])
    cv.rect(13, 0, 3, T, P["cap_d"])
    if half == 0:
        cv.hline(0, 0, 13, OUT)
    else:
        cv.hline(0, T - 1, 13, OUT)
        cv.rect(1, 1, 2, 3, P["gold"])  # door handle
        cv.px(1, 1, P["gold_l"])
    return cv


class BabiInterior(Interior):
    floors = FLOORS
    object_layers = OBJECT_LAYERS

    def __init__(self) -> None:
        super().__init__(
            plan=PLAN,
            tileset="babi-interior-tiles",
            map_id=MAP_ID,
            title="Be More Affection — Apartamento da Princesa Babi",
        )

    def _room_floor(self, x: int, y: int) -> str:
        """The floor next to a doorway (to draw the threshold over the right material)."""
        for dx, dy in ((-1, 0), (1, 0), (0, -1), (0, 1)):
            ch = self.ch(x + dx, y + dy)
            if ch in ".ho":
                return ch
        return "."

    def floor_tile(self, ch: str, x: int, y: int) -> Canvas:
        def floor_of(c: str) -> Canvas:
            return {".": living_wood, "h": herringbone, "o": light_oak}[c](x, y)

        if ch in ".ho":
            return floor_of(ch)
        if ch == "d":
            return threshold(x, y, False, floor_of(self._room_floor(x, y)))
        if ch == "D":
            return threshold(x, y, True, floor_of(self._room_floor(x, y)))
        if ch == "G":
            return glass_track(x, y, True, living_wood(x, y))
        if ch == "g":
            return glass_track(x, y, False, herringbone(x, y))
        return {
            "b": lambda: base.terracotta(x, y),
            "t": lambda: gi_bath_tile(x, y),
            "u": lambda: babi_bath_tile(x, y),
            "k": lambda: kitchen_tile(x, y),
        }[ch]()

    def wall_tile(self, ch: str, x: int, y: int) -> Canvas:
        if ch == "R":
            # The railing runs along the side of the balcony floor it touches.
            sides = "".join(
                s for s, (dx, dy) in (("t", (0, 1)), ("b", (0, -1)), ("l", (1, 0)), ("r", (-1, 0)))
                if self.ch(x + dx, y + dy) == "b"
            )
            if not sides:  # a corner: the balcony is diagonal to it
                for dx, dy in ((1, 1), (-1, 1), (1, -1), (-1, -1)):
                    if self.ch(x + dx, y + dy) == "b":
                        sides = ("t" if dy == 1 else "b") + ("l" if dx == 1 else "r")
                        break
            return railing(sides or "t")
        if ch == "E":
            return front_door_side(0 if self.ch(x, y - 1) != "E" else 1)
        below = self.ch(x, y + 1)
        if below in self.floors and below not in "DG":
            return wall_face(x, y, plum=below in "hg")
        edges = "".join(
            side
            for side, (dx, dy) in (("l", (-1, 0)), ("r", (1, 0)), ("u", (0, -1)), ("d", (0, 1)))
            if self.ch(x + dx, y + dy) in self.floors
        )
        return wall_cap(edges)


# --- furniture: living room --------------------------------------------------------------
def record_console() -> Sprite:
    """Walnut sideboard against the top wall with the record player on it. 3x2 (top row on
    the wall: a small framed print and the speakers' tops)."""
    cv = Canvas(48, 32)
    # framed print on the wall (abstract warm shapes) and two little speakers
    outlined_rect(cv, 18, 3, 12, 9, P["gold_d"])
    cv.rect(19, 4, 10, 7, P["cream"])
    cv.ellipse(20, 5, 5, 5, P["orange"])
    cv.rect(24, 7, 4, 3, P["burgundy"])
    shadow(cv, 1, 27, 46, 5)
    outlined_rect(cv, 1, 14, 46, 16, P["ebony"], P["ebony_l"])
    cv.rect(2, 15, 44, 6, P["ebony_l"])  # top surface
    cv.hline(2, 21, 44, P["ebony_d"])
    for dx in (6, 24, 40):  # drawer knobs
        cv.px(dx, 25, P["gold"])
    cv.vline(16, 22, 7, P["ebony_d"])
    cv.vline(32, 22, 7, P["ebony_d"])
    # speakers at both ends
    for sx in (3, 39):
        outlined_rect(cv, sx, 8, 6, 12, P["black"])
        cv.ellipse(sx + 1, 10, 4, 4, P["gray_d"])
        cv.ellipse(sx + 1, 15, 4, 4, P["gray_d"])
    # the turntable: plinth, platter (an animated overlay spins a record on it), tonearm
    outlined_rect(cv, 14, 12, 20, 11, P["cream_d"])
    cv.rect(15, 13, 18, 9, P["cream"])
    cv.ellipse(16, 13, 10, 9, P["black"])
    cv.ellipse(17, 14, 8, 7, P["gray_d"])
    cv.px(21, 17, P["gray_l"])
    cv.vline(30, 14, 6, P["gray_d"])  # tonearm at rest
    cv.px(30, 13, P["gray_l"])
    cv.rect(29, 19, 3, 2, P["gray_d"])
    cv.px(28, 21, P["orange"])  # power light
    return Sprite(cv, collide=["...", "###"], layer="Furniture")


def vinyl_crate() -> Sprite:
    cv = Canvas(16, 16)
    shadow(cv, 1, 12, 14, 4)
    outlined_rect(cv, 1, 4, 14, 10, P["honey_d"], P["honey_l"])
    for i, col in enumerate((P["black"], P["burgundy"], P["black"], P["orange"], P["black"], P["sage"])):
        cv.rect(3 + i * 2, 2, 1, 6, col)
    cv.hline(2, 10, 12, P["honey_seam"])
    return Sprite(cv, collide=["#"], layer="Furniture")


def orange_sofa() -> Sprite:
    """Burnt-orange velvet sofa with its back against the bedroom wall, facing up. 4x2."""
    cv = Canvas(64, 32)
    o, ol, od = P["orange"], P["orange_l"], P["orange_d"]
    outlined_rect(cv, 1, 2, 62, 29, od)
    cv.rect(2, 20, 60, 10, o)  # backrest (bottom)
    cv.hline(2, 20, 60, ol)
    cv.hline(2, 29, 60, od)
    cv.rect(2, 3, 7, 26, o)  # arms
    cv.rect(55, 3, 7, 26, o)
    cv.vline(2, 3, 26, ol)
    cv.vline(55, 3, 26, ol)
    for i in range(3):  # seat cushions
        cx = 9 + i * 15 + (1 if i == 2 else 0)
        cv.rect(cx, 4, 15, 16, ol)
        cv.vline(cx + 14, 4, 16, od)
        cv.hline(cx, 4, 15, shade(ol, 1.08))
        cv.px(cx + 7, 11, od)
    # cushions: burgundy velvet and a cream crochet one, plus a sage throw over an arm
    outlined_rect(cv, 10, 15, 11, 9, P["burgundy"], P["burgundy_l"])
    outlined_rect(cv, 42, 15, 11, 9, P["cream"], C["white"])
    for xx in range(44, 52, 2):
        cv.px(xx, 19, P["gold"])
    cv.rect(55, 6, 7, 14, P["sage"])
    for yy in range(7, 20, 2):
        cv.hline(55, yy, 7, P["sage_l"])
    return Sprite(cv, collide=["####", "####"], layer="Furniture")


def coffee_table() -> Sprite:
    cv = Canvas(32, 16)
    shadow(cv, 2, 11, 28, 5)
    outlined_rect(cv, 2, 2, 28, 11, P["ebony"], P["ebony_l"])
    cv.rect(4, 4, 7, 5, P["burgundy"])  # art book
    cv.hline(4, 4, 7, P["burgundy_l"])
    cv.rect(14, 4, 3, 4, P["cream"])  # mug
    cv.px(17, 5, P["cream"])
    cv.px(15, 5, P["ebony_d"])
    cv.ellipse(21, 3, 7, 7, P["gold_d"])  # candle dish
    cv.rect(23, 4, 3, 4, P["cream"])
    cv.px(24, 3, P["orange_l"])
    return Sprite(cv, collide=["##"], layer="Furniture")


def bookshelf_tall() -> Sprite:
    """Tall shelf against the kitchen wall, front facing left. 1x4:
    two rows of books (Kundera, Sacks, Núñez, Skinner among them), the Cabaret record on
    display, and a row of vinyl records."""
    cv = Canvas(16, 64)
    shadow(cv, 0, 58, 16, 6)
    outlined_rect(cv, 3, 0, 13, 63, P["ebony"], None)
    cv.rect(13, 1, 2, 61, P["ebony_l"])  # side panel (depth)
    rng = _rng("bookshelf")
    for top in (2, 18):  # two rows of books, spines facing left
        y = top
        while y < top + 14:
            h = rng.choice((1, 2, 2, 3))
            col = rng.choice([P["burgundy"], P["sage"], P["orange"], P["cream"], P["navy"], P["gold_d"], P["black"]])
            w = rng.choice((7, 8, 9))
            cv.rect(4, y, w, min(h, top + 14 - y), col)
            y += h
        cv.hline(4, top + 14, 9, P["ebony_d"])
    # display ledge: the Cabaret sleeve standing face-forward (black, pink-and-orange title)
    cv.rect(4, 34, 9, 13, P["ebony_d"])
    outlined_rect(cv, 2, 33, 12, 13, P["black"])
    for i in range(8):  # diagonal title, dotted marquee letters
        cv.px(4 + i, 43 - i, P["pink"] if i < 4 else P["orange"])
        if i % 2 == 0:
            cv.px(5 + i, 43 - i, P["gold_l"])
    cv.hline(3, 35, 5, P["pink"])
    cv.px(12, 34, P["gold_l"])  # a glint: it is special
    cv.hline(2, 46, 12, P["gold_d"])  # little brass ledge
    # vinyl records (row 4)
    for i in range(6):
        cv.rect(4, 49 + i * 2, 9, 1, P["vinyl"])
        cv.px(8 + (i % 3), 49 + i * 2, [P["orange"], P["sage"], P["cream"]][i % 3])
    return Sprite(cv, collide=["#", "#", "#", "#"], layer="Furniture")


def floor_lamp_arc() -> Sprite:
    cv = Canvas(16, 32)
    shadow(cv, 4, 27, 8, 4)
    cv.rect(5, 28, 6, 2, P["gold_d"])
    cv.vline(8, 9, 20, P["gold_d"])
    cv.ellipse(2, 2, 12, 10, OUT)
    cv.ellipse(3, 3, 10, 8, P["cream"])
    cv.ellipse(5, 4, 5, 3, P["gold_l"])
    return Sprite(cv, above=1, collide=[".", "#"], layer="Furniture")


def plant(seed: int, tall: bool = True, pot: Color | None = None) -> Sprite:
    sp = base.floor_plant(seed, tall)
    if pot is not None:  # recolour the terracotta pot
        im = sp.cv.im
        px = im.load()
        for yy in range(im.height):
            for xx in range(im.width):
                if px[xx, yy] == C["pot"]:
                    px[xx, yy] = pot
                elif px[xx, yy] == shade(C["pot"], 1.2):
                    px[xx, yy] = shade(pot, 1.2)
    return sp


def hanging_plant() -> Sprite:
    """Macramé hanger on the wall with trailing leaves."""
    cv = Canvas(16, 16)
    cv.vline(8, 0, 4, P["cream_d"])
    cv.line(8, 4, 4, 8, P["cream_d"])
    cv.line(8, 4, 12, 8, P["cream_d"])
    cv.rect(4, 8, 9, 4, P["cream"])
    rng = _rng("hang")
    for _ in range(9):
        cv.px(rng.randrange(2, 14), rng.randrange(6, 16), rng.choice([C["leaf"], C["leaf_l"], C["leaf_d"]]))
    return Sprite(cv, collide=["."], layer="Decorations")


def framed_art(kind: str) -> Sprite:
    cv = Canvas(16, 16)
    frame = {"moon": P["gold"], "flower": P["ebony"], "wave": P["gold_d"], "eye": P["black"]}[kind]
    outlined_rect(cv, 2, 3, 12, 10, frame)
    cv.rect(4, 5, 8, 6, P["cream"])
    if kind == "moon":
        cv.rect(4, 5, 8, 6, P["navy"])
        cv.ellipse(6, 6, 4, 4, P["gold_l"])
        cv.ellipse(7, 6, 3, 3, P["navy"])
        cv.px(10, 9, P["cream"])
    elif kind == "flower":
        cv.px(7, 7, P["burgundy"])
        cv.px(8, 7, P["burgundy"])
        cv.px(7, 6, P["burgundy_l"])
        cv.px(8, 8, P["burgundy_l"])
        cv.vline(7, 8, 3, P["sage_d"])
    elif kind == "wave":
        for xx in range(4, 12):
            cv.px(xx, 8 + int(round(math.sin(xx) * 1.2)), P["orange"])
        cv.hline(4, 10, 8, P["sage"])
    elif kind == "eye":  # a little gothic eye sketch
        cv.ellipse(5, 6, 6, 4, P["ink"])
        cv.ellipse(6, 7, 4, 2, P["cream"])
        cv.px(8, 7, P["ink"])
    return Sprite(cv, collide=["."], layer="Decorations")


def window_side(seed: int) -> Sprite:
    """Window in a top wall with sheer cream curtains."""
    cv = Canvas(16, 16)
    cv.rect(1, 5, 14, 7, rgb("a9d3e3"))
    cv.hline(1, 5, 14, C["white"])
    cv.hline(1, 11, 14, C["white"])
    cv.vline(8, 5, 7, C["white"])
    cv.px(4, 7, C["white"])
    for cx in (0, 12):
        cv.rect(cx, 4, 4, 9, P["cream"])
        cv.vline(cx + 1, 4, 9, P["cream_d"])
    _ = seed
    return Sprite(cv, collide=["."], layer="Decorations")


def doormat_vertical() -> Sprite:
    cv = Canvas(16, 32)
    cv.rect(3, 2, 10, 28, P["honey_d"])
    cv.frame(3, 2, 10, 28, P["ebony_d"])
    for yy in range(5, 28, 4):
        cv.hline(5, yy, 6, P["honey_l"])
    cv.ellipse(6, 13, 4, 4, P["burgundy"])  # a little crown? no: a simple heart dot
    return Sprite(cv, collide=[".", "."], layer="Rugs")


def coat_rack() -> Sprite:
    cv = Canvas(16, 32)
    shadow(cv, 3, 27, 10, 4)
    cv.vline(8, 6, 22, P["ebony"])
    cv.rect(5, 28, 6, 2, P["ebony_d"])
    cv.hline(4, 6, 9, P["ebony"])
    cv.rect(3, 7, 4, 9, P["burgundy"])  # scarf
    cv.rect(10, 7, 3, 7, P["black"])  # tote bag
    cv.ellipse(5, 2, 7, 5, P["black"])  # hat
    return Sprite(cv, above=1, collide=[".", "#"], layer="Furniture")


def pouf(color: Color) -> Sprite:
    """Round floor cushion (walkable, drawn under the characters)."""
    cv = Canvas(16, 16)
    shadow(cv, 2, 10, 12, 5)
    cv.ellipse(2, 3, 12, 10, OUT)
    cv.ellipse(3, 4, 10, 8, color)
    cv.ellipse(5, 5, 6, 4, shade(color, 1.15))
    cv.px(8, 8, shade(color, 0.75))
    return Sprite(cv, collide=["."], layer="Furniture")


def dining_table() -> Sprite:
    """Small dark round table with a candle and a bowl of limes. 2x2."""
    cv = Canvas(32, 32)
    shadow(cv, 2, 22, 28, 9)
    cv.ellipse(1, 1, 30, 27, OUT)
    cv.ellipse(2, 2, 28, 25, P["ebony"])
    cv.ellipse(4, 3, 24, 21, P["ebony_l"])
    cv.ellipse(6, 9, 20, 8, P["cream"])  # runner
    cv.rect(10, 10, 3, 5, P["cream"])  # candle
    cv.px(11, 9, P["orange_l"])
    cv.ellipse(17, 10, 8, 6, P["sage_d"])
    cv.px(19, 11, rgb("8fc35a"))
    cv.px(21, 12, rgb("8fc35a"))
    return Sprite(cv, collide=["##", "##"], layer="Furniture")


def wall_shelf_plants() -> Sprite:
    cv = Canvas(32, 16)
    cv.hline(1, 10, 30, P["ebony"])
    cv.hline(1, 11, 30, P["ebony_d"])
    for x, col in ((3, P["burgundy"]), (12, P["cream"]), (22, P["sage"])):
        cv.rect(x, 6, 5, 4, col)
        cv.ellipse(x - 1, 2, 7, 5, C["leaf"])
        cv.px(x + 2, 3, C["leaf_l"])
    return Sprite(cv, collide=[".."], layer="Decorations")


# --- bedroom --------------------------------------------------------------------------------
def klimt_fan() -> Sprite:
    """An open folding fan (semicircle) hung on the bedroom wall, in gold with the mosaic of
    a famous embracing couple. 2x1, drawn over the plum wall."""
    cv = Canvas(32, 16)
    cx, cy, r = 16, 14, 13
    for y in range(cy - r, cy + 1):
        for x in range(cx - r, cx + r + 1):
            d = math.hypot(x - cx, y - cy)
            if d > r or y > cy:
                continue
            if d > r - 1:
                cv.px(x, y, P["gold_d"])
                continue
            if d < 3:
                continue
            ang = math.atan2(cy - y, x - cx)
            rib = int(ang / math.pi * 14)
            base_col = P["gold"] if rib % 2 else mix(P["gold"], P["gold_d"], 0.35)
            cv.px(x, y, base_col)
    # the mosaic: black/white squares on the man's robe, round flowers on hers, two heads
    for x, y, col in (
        (12, 8, P["black"]), (13, 9, C["white"]), (12, 10, P["black"]), (14, 7, P["black"]),
        (13, 11, P["black"]), (11, 9, C["white"]),
        (18, 9, P["navy"]), (19, 8, P["pink"]), (20, 10, P["navy"]), (18, 11, P["sage"]), (19, 11, P["pink"]),
    ):  # fmt: skip
        cv.px(x, y, col)
    cv.rect(14, 4, 3, 3, P["ink"])  # his dark hair, leaning in
    cv.px(17, 6, rgb("f0d6c0"))  # her cheek
    cv.px(17, 5, P["orange"])  # her red hair
    cv.px(18, 5, P["orange"])
    for x, y in ((6, 6), (25, 7), (9, 3), (22, 3)):
        cv.px(x, y, P["gold_l"])
    # ribs and the handle (cream sticks gathering at the pivot)
    for i in range(7):
        a = math.pi * (i + 0.5) / 7
        cv.line(cx, cy, cx + round(math.cos(a) * 5), cy - round(math.sin(a) * 5), P["cream"])
    cv.rect(cx - 1, cy - 1, 3, 2, P["cream_d"])
    cv.px(cx, cy, P["gold_d"])
    return Sprite(cv, collide=[".."], layer="Decorations")


def gothic_mirror() -> Sprite:
    """Arched mirror with an ornate dark frame (on a wall face)."""
    cv = Canvas(16, 16)
    cv.ellipse(3, 1, 10, 8, P["ebony_d"])
    cv.rect(3, 5, 10, 10, P["ebony_d"])
    cv.ellipse(4, 2, 8, 7, rgb("bcd3dc"))
    cv.rect(4, 5, 8, 9, rgb("bcd3dc"))
    cv.vline(6, 4, 8, C["white"])
    cv.px(8, 0, P["gold"])
    cv.px(3, 14, P["gold"])
    cv.px(12, 14, P["gold"])
    return Sprite(cv, collide=["."], layer="Decorations")


def babi_bed() -> Sprite:
    """Double bed with a carved dark headboard, burgundy velvet duvet with black lace trim and
    a cream throw. 2x4."""
    cv = Canvas(32, 64)
    shadow(cv, 1, 56, 31, 8)
    outlined_rect(cv, 0, 1, 32, 61, P["ebony"])
    cv.rect(1, 2, 30, 5, P["ebony_l"])  # headboard with little arches
    for ax in (4, 12, 20, 27):
        cv.px(ax, 3, P["gold_d"])
        cv.px(ax - 1, 4, P["ebony_d"])
        cv.px(ax + 1, 4, P["ebony_d"])
    cv.hline(1, 6, 30, P["ebony_d"])
    cv.rect(2, 7, 28, 53, P["cream"])
    for px_, col in ((3, C["white"]), (17, C["white"])):
        outlined_rect(cv, px_, 8, 12, 8, col)
        cv.hline(px_ + 1, 14, 10, P["cream_d"])
    outlined_rect(cv, 11, 12, 10, 6, P["burgundy"], P["burgundy_l"])  # velvet cushion
    cv.rect(2, 19, 28, 41, P["burgundy"])
    cv.hline(2, 19, 28, P["burgundy_l"])
    for xx in range(2, 30, 2):  # lace trim
        cv.px(xx, 20, P["black"])
        cv.px(xx + 1, 21, P["black"])
    for yy in range(26, 50, 6):  # velvet sheen
        for xx in range(5, 29, 6):
            cv.px(xx, yy, P["burgundy_l"])
            cv.px(xx + 1, yy + 1, P["burgundy_d"])
    cv.rect(2, 50, 28, 9, P["cream"])  # knitted throw at the foot
    for xx in range(3, 30, 3):
        cv.px(xx, 54, P["gold"])
        cv.px(xx + 1, 56, P["cream_d"])
    cv.vline(30, 19, 41, P["burgundy_d"])
    return Sprite(cv, collide=["##"] * 4, layer="Furniture")


def nightstand(kind: str) -> Sprite:
    cv = Canvas(16, 16)
    shadow(cv, 1, 12, 14, 4)
    outlined_rect(cv, 1, 2, 14, 12, P["ebony"], P["ebony_l"])
    if kind == "candles":
        for cx, h in ((4, 5), (7, 7), (10, 4)):
            cv.rect(cx, 10 - h, 2, h, P["cream"])
            cv.px(cx, 9 - h, P["orange_l"])
        cv.px(12, 7, P["burgundy"])  # a dried rose
        cv.px(12, 8, P["sage_d"])
    else:
        cv.ellipse(3, 3, 7, 6, P["burgundy"])  # lamp with a fringed shade
        cv.px(6, 5, P["burgundy_l"])
        for xx in range(3, 10, 2):
            cv.px(xx, 9, P["gold_d"])
        cv.rect(10, 8, 4, 4, P["sage"])
        cv.hline(10, 8, 4, P["sage_d"])
    return Sprite(cv, collide=["#"], layer="Furniture")


def babi_wardrobe() -> Sprite:
    """Dark wardrobe against the bedroom's left wall, doors facing right, with an oval mirror
    and brass handles. 2x2."""
    cv = Canvas(32, 32)
    shadow(cv, 4, 26, 28, 6)
    outlined_rect(cv, 1, 0, 30, 31, P["ebony"])
    cv.rect(2, 1, 6, 29, P["ebony_d"])
    cv.vline(8, 1, 29, OUT)
    outlined_rect(cv, 10, 2, 19, 27, P["ebony_l"])
    cv.ellipse(13, 6, 9, 13, P["gold_d"])
    cv.ellipse(14, 7, 7, 11, rgb("c6d6dc"))
    cv.vline(16, 9, 6, C["white"])
    cv.rect(10, 14, 2, 4, P["gold"])
    # the hem of a cream layered skirt peeking out
    cv.rect(26, 22, 3, 6, P["cream"])
    cv.px(27, 27, P["cream_d"])
    return Sprite(cv, collide=["##", "##"], layer="Furniture")


def star_bowl() -> Sprite:
    """Sirius's bowl: deep navy with a little gold star."""
    cv = Canvas(16, 16)
    shadow(cv, 2, 11, 12, 4)
    cv.ellipse(2, 6, 12, 8, OUT)
    cv.ellipse(3, 7, 10, 6, P["navy"])
    cv.ellipse(5, 8, 6, 3, shade(P["navy"], 0.7))
    for x, y in ((11, 8), (10, 9), (12, 9), (11, 10)):
        cv.px(x, y, P["gold_l"])
    return Sprite(cv, collide=["#"], layer="Furniture")


def round_rug(size: int, main: Color, border: Color, accent: Color) -> Sprite:
    cv = Canvas(size * T, size * T)
    cv.ellipse(0, 1, cv.w, cv.h - 2, border)
    cv.ellipse(2, 3, cv.w - 4, cv.h - 6, main)
    cv.ellipse(6, 7, cv.w - 12, cv.h - 14, accent)
    cv.ellipse(8, 9, cv.w - 16, cv.h - 18, main)
    for i in range(10):
        a = i / 10 * math.tau
        cv.px(cv.w // 2 + round(math.cos(a) * (cv.w / 2 - 5)), cv.h // 2 + round(math.sin(a) * (cv.h / 2 - 5)), P["gold"])
    return Sprite(cv, collide=["." * size] * size, layer="Rugs")


def gray_orange_rug(w: int, h: int) -> Sprite:
    """The living-room rug: soft gray field, orange border and a cream diamond pattern."""
    cv = Canvas(w * T, h * T)
    cv.rect(0, 0, cv.w, cv.h, P["orange"])
    cv.rect(3, 3, cv.w - 6, cv.h - 6, P["gray"])
    cv.frame(5, 5, cv.w - 10, cv.h - 10, P["orange_l"])
    for yy in range(10, cv.h - 8, 10):
        for xx in range(10 + (yy // 10 % 2) * 6, cv.w - 8, 12):
            for dx, dy in ((0, -2), (-2, 0), (2, 0), (0, 2), (0, 0)):
                cv.px(xx + dx, yy + dy, P["cream"] if (dx, dy) != (0, 0) else P["orange_d"])
    for xx in range(0, cv.w, 3):  # fringe
        cv.px(xx, 0, P["cream"])
        cv.px(xx, cv.h - 1, P["cream"])
    return Sprite(cv, collide=["." * w] * h, layer="Rugs")


def candle_cluster() -> Sprite:
    cv = Canvas(16, 16)
    for cx, h in ((4, 6), (8, 8), (11, 5)):
        cv.rect(cx, 13 - h, 3, h, P["cream"])
        cv.vline(cx + 2, 13 - h, h, P["cream_d"])
        cv.px(cx + 1, 12 - h, P["orange_l"])
        cv.px(cx + 1, 11 - h, P["gold_l"])
    cv.hline(3, 13, 12, P["gold_d"])
    return Sprite(cv, collide=["#"], layer="Furniture")


def fairy_lights() -> Sprite:
    cv = Canvas(16, 16)
    for x in range(16):
        cv.px(x, 3 + (1 if 4 <= x < 12 else 0), P["cap_l"])
    for x, col in ((2, P["gold_l"]), (7, P["orange_l"]), (12, P["gold_l"])):
        cv.px(x, 5, col)
        cv.px(x, 6, shade(col, 0.8))
    return Sprite(cv, collide=["."], layer="Decorations")


# --- office ------------------------------------------------------------------------------
def office_desk() -> Sprite:
    """Desk against the top wall (4x2: top row on the wall). Left half: the computer (a
    monitor glowing with an editor), keyboard and mouse. Right half: notebooks, sticky notes,
    two (!) coffee mugs and a little succulent."""
    cv = Canvas(64, 32)
    # cork board with notes on the wall (right half)
    outlined_rect(cv, 36, 2, 24, 11, rgb("b98e5e"))
    for x, y, col in ((38, 4, P["gold_l"]), (44, 5, P["pink"]), (50, 4, P["sage_l"]), (55, 6, P["cream"]), (40, 8, P["orange_l"])):
        cv.rect(x, y, 4, 4, col)
        cv.px(x + 1, y, P["burgundy"])
    shadow(cv, 1, 28, 62, 4)
    outlined_rect(cv, 0, 15, 64, 15, P["honey_d"], P["honey_l"])
    cv.rect(1, 16, 62, 8, P["honey"])
    cv.hline(1, 24, 62, P["honey_seam"])
    # monitor (seen from the front, standing on the desk) and its glow
    outlined_rect(cv, 6, 4, 24, 15, P["black"])
    cv.rect(7, 5, 22, 13, P["screen"])
    for i, (x, w, col) in enumerate(((9, 8, P["glow"]), (11, 10, P["orange_l"]), (11, 6, P["gold_l"]), (9, 12, P["sage_l"]), (11, 7, P["pink"]))):
        cv.hline(x, 7 + i * 2, w, col)
    cv.rect(16, 19, 4, 2, P["gray_d"])
    cv.rect(8, 21, 18, 3, P["gray_l"])  # keyboard
    for kx in range(9, 25, 2):
        cv.px(kx, 22, P["gray"])
    cv.ellipse(28, 21, 3, 3, P["gray_l"])  # mouse
    # notebooks, mugs, plant
    outlined_rect(cv, 36, 17, 9, 7, P["burgundy"], P["burgundy_l"])
    outlined_rect(cv, 39, 15, 9, 6, P["sage"], P["sage_l"])
    cv.hline(40, 17, 6, P["cream"])
    for mx in (51, 56):
        cv.rect(mx, 17, 4, 4, P["cream"])
        cv.px(mx + 4, 18, P["cream"])
        cv.rect(mx + 1, 17, 2, 1, P["ebony_d"])
    cv.rect(59, 21, 3, 2, C["pot"])
    cv.px(60, 20, C["leaf_l"])
    cv.px(59, 19, C["leaf"])
    return Sprite(cv, collide=["....", "####"], layer="Furniture")


def office_chair() -> Sprite:
    """Rolling chair seen from above, facing the desk (not solid: Luís can stand there)."""
    cv = Canvas(16, 16)
    shadow(cv, 2, 12, 12, 4)
    for a in range(5):
        ang = a / 5 * math.tau
        cv.px(8 + round(math.cos(ang) * 5), 12 + round(math.sin(ang) * 2), P["black"])
    cv.ellipse(3, 3, 10, 9, OUT)
    cv.ellipse(4, 4, 8, 7, P["sage_d"])
    cv.rect(3, 1, 10, 3, P["sage"])  # backrest
    cv.hline(3, 1, 10, OUT)
    return Sprite(cv, collide=["."], layer="Rugs")


def office_shelf() -> Sprite:
    """Bookcase against the top wall (1x2), psychology and programming books + a coffee bag."""
    cv = Canvas(16, 32)
    outlined_rect(cv, 1, 1, 14, 30, P["ebony"], P["ebony_l"])
    rng = _rng("office-books")
    for shelf_y in (3, 11, 19):
        x = 3
        while x < 13:
            w = rng.choice((1, 2, 2))
            col = rng.choice([P["navy"], P["sage"], P["orange"], P["cream"], P["burgundy"], P["gold_d"]])
            cv.rect(x, shelf_y, w, 7, col)
            x += w + (1 if rng.random() < 0.25 else 0)
        cv.hline(2, shelf_y + 7, 12, P["ebony_d"])
    cv.rect(4, 26, 5, 4, P["ebony_l"])  # coffee bag
    cv.rect(5, 27, 3, 2, P["orange"])
    return Sprite(cv, collide=["#", "#"], layer="Furniture")


# --- kitchen -------------------------------------------------------------------------------
def counter_v(kinds: list[str]) -> Sprite:
    """Counter along the kitchen's right wall (top view), one kind per tile:
    plain | coffee | stove (2 tiles: stove, stove) | sink (sink, sink) | fruit | rack."""
    cv = Canvas(16, len(kinds) * T)
    outlined_rect(cv, 0, 0, 16, cv.h, P["sage_d"])
    cv.rect(4, 1, 11, cv.h - 2, P["oak_l"])  # wooden top
    cv.vline(4, 1, cv.h - 2, P["oak_seam"])
    cv.rect(1, 1, 3, cv.h - 2, P["sage"])  # cabinet fronts below
    for i, kind in enumerate(kinds):
        y = i * T
        cv.px(2, y + 8, P["gold"])
        cv.hline(1, y + 15, 3, P["sage_d"])
        if kind == "coffee":  # moka pot and a small coffee machine
            outlined_rect(cv, 6, y + 2, 8, 10, P["black"])
            cv.rect(7, y + 3, 6, 3, P["gray_d"])
            cv.px(11, y + 4, P["orange_l"])
            cv.rect(8, y + 8, 4, 3, P["cream"])  # a cup under the spout
            cv.rect(9, y + 8, 2, 1, P["ebony_d"])
        elif kind == "stove":
            first = i == 0 or kinds[i - 1] != "stove"
            if first:
                cv.rect(5, y + 1, 10, 30, P["black"])
                for bx, by in ((6, 3), (6, 17), (10, 9), (10, 23)):
                    cv.ellipse(bx, y + by, 5, 6, P["gray_d"])
                    cv.px(bx + 2, y + by + 2, P["black"])
        elif kind == "sink":
            first = i == 0 or kinds[i - 1] != "sink"
            if first:
                cv.rect(6, y + 3, 7, 26, OUT)
                cv.rect(7, y + 4, 5, 24, C["steel"])
                cv.rect(8, y + 5, 3, 22, C["steel_l"])
                cv.rect(13, y + 14, 2, 4, C["steel_d"])
                cv.rect(7, y + 22, 3, 3, P["orange_l"])  # sponge
        elif kind == "fruit":  # sweet potatoes and limes in a bowl
            cv.ellipse(6, y + 3, 9, 10, P["honey_d"])
            cv.px(8, y + 6, P["burgundy_l"])
            cv.px(10, y + 8, P["burgundy_l"])
            cv.px(11, y + 5, C["leaf_l"])
        elif kind == "rack":
            for yy in range(y + 3, y + 13, 2):
                cv.hline(6, yy, 8, C["steel_d"])
            cv.rect(7, y + 4, 2, 7, P["cream"])
    return Sprite(cv, collide=["#"] * len(kinds), layer="Furniture")


def fridge_retro() -> Sprite:
    """Cream retro fridge against the kitchen's top wall (its top overlaps the wall). 2x2."""
    cv = Canvas(32, 32)
    outlined_rect(cv, 1, 0, 30, 31, P["cream"])
    cv.rect(2, 1, 28, 6, P["cream_d"])
    cv.hline(2, 7, 28, shade(P["cream_d"], 0.9))
    cv.hline(2, 17, 28, shade(P["cream_d"], 0.9))
    cv.rect(26, 10, 2, 5, C["steel_d"])
    cv.rect(26, 20, 2, 8, C["steel_d"])
    cv.rect(5, 10, 6, 6, P["sage_l"])  # a postcard
    cv.px(7, 12, P["orange"])
    cv.ellipse(14, 21, 4, 4, P["burgundy"])  # magnets
    cv.ellipse(19, 23, 3, 3, P["gold"])
    return Sprite(cv, collide=["##", "##"], layer="Furniture")


def upper_cabinet(w: int) -> Sprite:
    cv = Canvas(w * T, 16)
    outlined_rect(cv, 0, 2, cv.w, 10, P["sage"], P["sage_l"])
    for dx in range(T, cv.w, T):
        cv.vline(dx, 3, 8, P["sage_d"])
    for dx in range(T // 2, cv.w, T):
        cv.px(dx, 7, P["gold"])
    return Sprite(cv, collide=["." * w], layer="Decorations")


def counter_h(w: int) -> Sprite:
    """Horizontal counter (the prep counter for the future ceviche): cutting board, limes,
    a red onion and a knife."""
    cv = Canvas(w * T, T)
    outlined_rect(cv, 0, 0, cv.w, T, P["sage"])
    cv.rect(1, 1, cv.w - 2, 9, P["oak_l"])
    cv.hline(1, 10, cv.w - 2, P["oak_seam"])
    for dx in range(T // 2, cv.w, T):
        cv.px(dx, 13, P["gold"])
    outlined_rect(cv, 6, 2, 14, 7, P["honey_d"], P["honey_l"])
    cv.ellipse(8, 3, 4, 4, C["leaf_l"])
    cv.ellipse(13, 4, 4, 4, rgb("9b4a8a"))
    cv.hline(22, 5, 6, C["steel_l"])
    cv.hline(28, 5, 3, P["ebony"])
    return Sprite(cv, collide=["#" * w], layer="Furniture")


def bistro_table() -> Sprite:
    cv = Canvas(32, 32)
    shadow(cv, 4, 22, 24, 8)
    cv.ellipse(3, 3, 26, 22, OUT)
    cv.ellipse(4, 4, 24, 20, P["cream"])
    cv.ellipse(6, 5, 20, 16, C["white"])
    cv.rect(14, 10, 4, 5, P["sage"])  # little vase
    cv.px(15, 8, P["orange_l"])
    cv.px(16, 9, P["burgundy"])
    return Sprite(cv, collide=["##", "##"], layer="Furniture")


def bistro_chair(facing: str) -> Sprite:
    cv = Canvas(16, 16)
    shadow(cv, 3, 11, 10, 4)
    cv.ellipse(3, 4, 10, 10, OUT)
    cv.ellipse(4, 5, 8, 8, P["ebony_l"])
    if facing == "right":
        cv.rect(2, 3, 3, 11, P["ebony"])
    else:
        cv.rect(11, 3, 3, 11, P["ebony"])
    return Sprite(cv, collide=["#"], layer="Furniture")


# --- bathrooms, balconies, Gi's room ------------------------------------------------------
def litter_box_covered() -> Sprite:
    """Sirius's litter box: a hooded box with a little door. 2x1."""
    cv = Canvas(32, 16)
    shadow(cv, 1, 11, 30, 5)
    outlined_rect(cv, 2, 1, 22, 14, P["gray_l"])
    cv.rect(3, 2, 20, 4, C["white"])
    cv.ellipse(8, 6, 10, 9, P["gray_d"])
    cv.ellipse(9, 7, 8, 7, C["sand_d"])
    cv.rect(25, 9, 6, 5, C["sand"])  # a little mat with a scoop
    cv.rect(27, 4, 2, 6, C["steel_d"])
    return Sprite(cv, collide=["##"], layer="Furniture")


def vanity_dark() -> Sprite:
    cv = Canvas(16, 16)
    outlined_rect(cv, 1, 1, 14, 14, P["ebony"])
    cv.ellipse(3, 3, 10, 8, C["white"])
    cv.ellipse(5, 4, 6, 5, C["steel_l"])
    cv.rect(7, 1, 2, 3, P["gold_d"])
    cv.rect(11, 11, 2, 3, P["burgundy"])  # perfume
    cv.px(11, 10, P["gold"])
    cv.rect(3, 12, 3, 2, P["cream"])
    return Sprite(cv, collide=["#"], layer="Furniture")


def vanity_white() -> Sprite:
    cv = Canvas(16, 16)
    outlined_rect(cv, 1, 1, 14, 14, C["white"])
    cv.ellipse(3, 3, 10, 8, C["steel"])
    cv.ellipse(5, 4, 6, 5, C["steel_l"])
    cv.rect(7, 1, 2, 3, C["steel_d"])
    return Sprite(cv, collide=["#"], layer="Furniture")


def square_mirror() -> Sprite:
    cv = Canvas(16, 16)
    outlined_rect(cv, 3, 3, 10, 10, C["white"])
    cv.rect(4, 4, 8, 8, rgb("c6dde3"))
    cv.line(6, 10, 10, 6, C["white"])
    return Sprite(cv, collide=["."], layer="Decorations")


def bath_mat(color: Color) -> Sprite:
    cv = Canvas(16, 16)
    cv.rect(2, 4, 12, 9, color)
    for xx in range(3, 13, 2):
        cv.vline(xx, 5, 7, shade(color, 1.12))
    return Sprite(cv, collide=["."], layer="Rugs")


def neutral_bed() -> Sprite:
    """A plain bed (Gi's room): no personal details, just a made bed. 2x3."""
    cv = Canvas(32, 48)
    shadow(cv, 1, 41, 31, 7)
    outlined_rect(cv, 0, 0, 32, 46, P["oak_d"])
    cv.rect(1, 1, 30, 4, P["oak"])
    cv.rect(2, 5, 28, 39, C["white"])
    for px_ in (3, 17):
        outlined_rect(cv, px_, 6, 12, 7, C["white"])
    cv.rect(2, 15, 28, 29, P["gray_l"])
    cv.hline(2, 15, 28, C["white"])
    cv.vline(30, 15, 29, P["gray"])
    return Sprite(cv, collide=["##"] * 3, layer="Furniture")


def neutral_wardrobe() -> Sprite:
    cv = Canvas(32, 32)
    outlined_rect(cv, 0, 0, 32, 31, P["oak"])
    cv.rect(1, 1, 30, 5, P["oak_l"])
    cv.hline(1, 6, 30, P["oak_d"])
    cv.vline(16, 7, 23, P["oak_d"])
    cv.rect(13, 16, 2, 4, P["gray_d"])
    cv.rect(18, 16, 2, 4, P["gray_d"])
    return Sprite(cv, collide=["##", "##"], layer="Furniture")


def small_desk() -> Sprite:
    cv = Canvas(32, 16)
    shadow(cv, 1, 12, 30, 4)
    outlined_rect(cv, 1, 2, 30, 12, P["oak"], P["oak_l"])
    cv.rect(22, 4, 5, 6, P["gray_l"])  # a closed laptop, nothing on it
    return Sprite(cv, collide=["##"], layer="Furniture")


def balcony_chair() -> Sprite:
    cv = Canvas(16, 16)
    shadow(cv, 2, 11, 12, 4)
    outlined_rect(cv, 3, 4, 10, 10, P["ebony"])
    cv.rect(4, 5, 8, 8, P["orange_l"])
    cv.rect(2, 2, 12, 4, P["ebony"])
    cv.hline(2, 2, 12, OUT)
    return Sprite(cv, collide=["."], layer="Rugs")


def cat_cushion() -> Sprite:
    sp = base.cushion(P["navy"])
    sp.cv.px(8, 8, P["gold_l"])
    return sp


def telescope() -> Sprite:
    """A small telescope on a tripod for stargazing on the private balcony."""
    cv = Canvas(16, 32)
    shadow(cv, 3, 27, 10, 4)
    cv.line(8, 18, 4, 29, P["ebony"])
    cv.line(8, 18, 12, 29, P["ebony"])
    cv.vline(8, 18, 11, P["ebony_d"])
    cv.line(3, 16, 13, 10, P["navy"])
    cv.line(3, 17, 13, 11, P["navy"])
    cv.line(4, 17, 12, 12, shade(P["navy"], 1.3))
    cv.rect(12, 9, 3, 3, P["gold_d"])
    return Sprite(cv, above=1, collide=[".", "#"], layer="Furniture")


def planter_box(w: int, seed: int) -> Sprite:
    cv = Canvas(w * T, T)
    outlined_rect(cv, 0, 6, cv.w, 9, C["terra_d"], C["terra_l"])
    rng = _rng("planter", seed)
    for _ in range(w * 6):
        x = rng.randrange(1, cv.w - 4)
        cv.ellipse(x, rng.randrange(0, 8), 4, 4, rng.choice([C["leaf"], C["leaf_l"], C["leaf_d"], P["sage"]]))
    for _ in range(w * 2):
        cv.px(rng.randrange(2, cv.w - 2), rng.randrange(1, 7), rng.choice([P["orange_l"], P["pink"], P["cream"]]))
    return Sprite(cv, collide=["#" * w], layer="Furniture")


def gi_door_sign() -> Sprite:
    """A plain wooden 'do not disturb'-style hanger on Gi's door frame (neutral)."""
    cv = Canvas(16, 16)
    cv.rect(5, 6, 6, 7, P["oak_l"])
    cv.frame(5, 6, 6, 7, P["oak_seam"])
    cv.line(6, 6, 8, 3, P["oak_seam"])
    cv.line(10, 6, 8, 3, P["oak_seam"])
    return Sprite(cv, collide=["."], layer="Decorations")


# --- the map --------------------------------------------------------------------------------
INTERACTIONS: list[tuple[str, str, tuple[float, float, float, float], str]] = [
    # id, displayName, (x, y, w, h) in tiles, fallback dialogue
    ("babi_record_player", "Toca-discos", (27, 1, 3, 1), "Um toca-discos de madeira, esperando um disco."),
    ("babi_cabaret_vinyl", "Disco de Cabaret", (34, 15, 1, 1), "Um disco do musical Cabaret."),
    ("babi_bookshelf", "Estante", (34, 13, 1, 2), "Livros e discos, lado a lado."),
    ("babi_sofa", "Sofá laranja", (27, 17, 4, 2), "Um sofá laranja macio."),
    ("babi_living_room_balcony", "Sacada", (4, 0, 5, 1), "A sacada da sala."),
    ("babi_computer", "Computador", (2, 17, 2, 1), "O computador da princesa."),
    ("babi_office_notes", "Anotações", (4, 17, 2, 1), "Cadernos, post-its e canecas."),
    ("babi_klimt_fan", "Leque", (28, 19, 2, 1), "Um leque com a estampa de O Beijo, de Gustav Klimt."),
    ("babi_bed", "Cama", (32, 20, 2, 4), "A cama da princesa."),
    ("babi_wardrobe", "Guarda-roupa", (26, 28, 2, 2), "O guarda-roupa da princesa."),
    ("sirius_food_bowl", "Pote do Sirius", (34, 29, 1, 1), "O pote de ração do Sirius."),
    ("sirius_litter_box", "Caixa de areia", (21, 24, 2, 1), "A caixa de areia do Sirius."),
    ("babi_private_balcony", "Sacada do quarto", (27, 36, 7, 1), "A sacada do quarto."),
    ("babi_fridge", "Geladeira", (36, 14, 2, 1), "A geladeira da princesa."),
    ("babi_coffee", "Cafeteira", (43, 15, 1, 1), "A cafeteira. Coração da casa."),
    ("babi_stove", "Fogão", (43, 17, 1, 2), "Quatro bocas e um cheirinho bom."),
    ("babi_counter", "Bancada", (40, 14, 3, 1), "Uma bancada para preparar coisas gostosas."),
    ("gi_bedroom_door", "Quarto da Gi", (12, 16, 2, 1), "Melhor respeitar a privacidade deste quarto."),
    ("gi_bathroom_door", "Banheiro da Gi", (12, 23, 2, 1), "Melhor respeitar a privacidade deste quarto."),
]

ROOMS = [
    ("sala", "Sala", (10, 1, 34, 9)),
    ("sala", "Sala", (20, 10, 24, 9)),
    ("sacada_sala", "Sacada", (4, 1, 5, 9)),
    ("corredor", "Corredor", (10, 17, 10, 6)),
    ("quarto_gi", "Quarto da Gi", (10, 11, 9, 5)),
    ("escritorio", "Escritório", (1, 17, 8, 6)),
    ("banheiro_gi", "Banheiro da Gi", (10, 24, 7, 6)),
    ("banheiro_babi", "Banheiro da Babi", (18, 24, 7, 6)),
    ("quarto_babi", "Quarto da Babi", (26, 20, 9, 10)),
    ("sacada_quarto", "Sacada do quarto", (26, 31, 9, 5)),
    ("cozinha", "Cozinha", (36, 14, 8, 16)),
]

# Private rooms: the doorway zone, and the tile just outside it where Luís is sent back.
PRIVATE_ROOMS = [
    ("gi_bedroom", "Quarto da Gi", (12, 16, 2, 1), (12, 17)),
    ("gi_bathroom", "Banheiro da Gi", (12, 23, 2, 1), (12, 22)),
]


def build_interior() -> tuple[BabiInterior, TileMap]:
    it = BabiInterior()
    it.build_shell()

    # --- living room: record player on the top wall, rug in the middle, the orange sofa
    # against Babi's bedroom wall, the tall bookshelf against the kitchen wall.
    it.place(record_console(), 27, 0)
    it.place(vinyl_crate(), 30, 1)
    it.place(plant(11, pot=P["burgundy"]), 26, 1)
    it.place(floor_lamp_arc(), 31, 0)
    it.place(gray_orange_rug(6, 4), 23, 6)
    it.place(coffee_table(), 28, 15)
    it.place(orange_sofa(), 27, 17)
    it.place(bookshelf_tall(), 34, 13)
    it.place(plant(12), 33, 16)
    it.place(plant(13, pot=P["sage_d"]), 26, 17)
    it.place(plant(14, tall=False), 10, 1)
    it.place(framed_art("moon"), 14, 0)
    it.place(framed_art("wave"), 21, 0)
    it.place(window_side(0), 17, 0)
    it.place(window_side(1), 18, 0)
    it.place(window_side(2), 36, 0)
    it.place(window_side(3), 37, 0)
    it.place(hanging_plant(), 24, 0)
    it.place(framed_art("flower"), 40, 0)
    it.place(doormat_vertical(), 43, 6)
    it.place(coat_rack(), 43, 2)
    it.place(plant(15), 43, 10)
    for x in range(11, 24, 1):
        if x not in (14, 17, 18, 21):
            it.place(fairy_lights(), x, 0)
    # a seating corner around the rug and a little dining corner by the windows
    it.place(pouf(P["burgundy_l"]), 22, 7)
    it.place(pouf(P["sage"]), 29, 8)
    it.place(dining_table(), 38, 3)
    it.place(bistro_chair("right"), 37, 3)
    it.place(bistro_chair("left"), 40, 4)
    it.place(wall_shelf_plants(), 33, 0)
    it.place(plant(24), 10, 7)
    it.place(plant(25, tall=False, pot=P["burgundy"]), 11, 9)
    it.place(base.rug(3, 2, P["cream"], P["orange_d"], P["sage"], "entry"), 39, 8)

    # --- shared balcony: plants along the railing, two chairs, a little table
    it.place(planter_box(2, 1), 4, 1)
    it.place(plant(16, tall=False, pot=P["orange_d"]), 8, 1)
    it.place(balcony_chair(), 5, 5)
    it.place(balcony_chair(), 7, 5)
    it.place(plant(17), 4, 8)
    it.place(base.cushion(P["orange_l"]), 6, 8)

    # --- Gi's bedroom: neutral and tidy (no personal details)
    it.place(neutral_bed(), 16, 11)
    it.place(base.nightstand(), 15, 11)
    it.place(neutral_wardrobe(), 10, 11)
    it.place(small_desk(), 12, 11)
    it.place(plant(18, tall=False), 18, 15)
    it.place(window_side(4), 13, 10)
    it.place(gi_door_sign(), 14, 16)

    # --- office: desk with the computer, bookcase, chair, rug
    it.place(office_desk(), 2, 16)
    it.place(office_chair(), 3, 18)
    it.place(office_shelf(), 7, 16)
    it.place(base.rug(4, 2, P["sage"], P["cream"], P["orange"], "office"), 2, 20)
    it.place(plant(19), 1, 21)

    # --- hallway
    it.place(base.rug(5, 2, P["burgundy"], P["orange"], P["cream"], "hall"), 15, 19)
    it.place(framed_art("eye"), 16, 16)
    it.place(plant(20, tall=False), 24, 17)

    # --- Gi's bathroom: white tiles, shower, toilet, sink and mirror
    it.place(base.shower(), 15, 26)
    it.place(base.toilet(), 16, 24)
    it.place(vanity_white(), 10, 24)
    it.place(square_mirror(), 10, 23)
    it.place(bath_mat(P["sage_l"]), 13, 27)

    # --- Babi's bathroom (suite): litter box at the top, shower, toilet, vanity
    it.place(litter_box_covered(), 21, 24)
    shower = base.shower()
    it.place(Sprite(shower.cv.flipped(), collide=shower.collide, layer=shower.layer), 18, 26)
    it.place(base.toilet(), 24, 29)
    it.place(vanity_dark(), 18, 24)
    it.place(gothic_mirror(), 18, 23)
    it.place(bath_mat(P["burgundy_l"]), 22, 27)
    it.place(plant(21, tall=False, pot=P["ebony"]), 24, 24)

    # --- Babi's bedroom: bed upper-right, wardrobe lower-left, Sirius's bowl lower-right,
    # the Klimt fan on the wall
    it.place(babi_bed(), 32, 20)
    it.place(nightstand("candles"), 31, 20)
    it.place(nightstand("lamp"), 34, 20)
    it.place(klimt_fan(), 28, 19)
    it.place(gothic_mirror(), 26, 19)
    it.place(framed_art("moon"), 33, 19)
    it.place(fairy_lights(), 31, 19)
    it.place(fairy_lights(), 32, 19)
    it.place(babi_wardrobe(), 26, 28)
    it.place(star_bowl(), 34, 29)
    it.place(round_rug(3, P["burgundy"], P["ebony_d"], P["gold_d"]), 28, 23)
    it.place(candle_cluster(), 34, 25)
    it.place(plant(22, pot=P["ebony"]), 26, 22)

    # --- private balcony: telescope, cushion for Sirius, planters, string of lights
    it.place(telescope(), 33, 31)
    it.place(cat_cushion(), 27, 32)
    it.place(planter_box(2, 2), 26, 34)
    it.place(planter_box(2, 3), 33, 34)
    it.place(balcony_chair(), 30, 33)

    # --- kitchen: fridge by the door, prep counter, long counter on the right wall
    it.place(fridge_retro(), 36, 13)
    it.place(counter_h(3), 40, 14)
    it.place(upper_cabinet(3), 40, 13)
    it.place(counter_v(["plain", "coffee", "plain", "stove", "stove", "plain", "sink", "sink", "fruit", "rack"]), 43, 14)
    it.place(bistro_table(), 37, 25)
    it.place(bistro_chair("right"), 36, 25)
    it.place(bistro_chair("left"), 39, 26)
    it.place(base.trash_can(), 36, 29)
    it.place(plant(23, pot=P["sage_d"]), 43, 28)
    it.place(base.rug(2, 3, P["sage"], P["cream"], P["orange"], "kitchen"), 41, 18)

    # --- objects ----------------------------------------------------------------------------
    for room_id, name, (x, y, w, h) in ROOMS:
        it.zone("Rooms", name, "location", x, y, w, h, locationId=room_id, displayName=name, subtitle="")
    for iid, name, (x, y, w, h), dialogue in INTERACTIONS:
        it.zone("Interactive", iid, "interactable", x, y, w, h, interactionId=iid, locationId=LOCATION_ID, displayName=name, dialogue=dialogue)
    for room_id, name, (x, y, w, h), (bx, by) in PRIVATE_ROOMS:
        it.zone("Privacy", room_id, "private_room", x, y, w, h, roomId=room_id, displayName=name, backX=bx, backY=by)

    it.zone(
        "Entrances",
        "babi_apartment_exit",
        "entrance",
        44,
        6,
        1,
        2,
        locationId=LOCATION_ID,
        displayName="Porta de entrada",
        dialogue="De volta para o Golden Park.",
        targetScene="overworld",
        targetSpawn="babi_apartment",
    )
    # Starts half a tile inside the room: Luís's body stops at the door wall, and the probe
    # in front of his feet must still reach the zone (the spawn at 42.5 stays outside it).
    it.zone("Transitions", "to_overworld", "scene_transition", 43.5, 6, 1.5, 2, locationId=LOCATION_ID, targetScene="overworld", targetSpawn="babi_apartment", enabled=True)
    # Between the two door tiles (spawn points are tile centres; the feet go 4 px lower).
    it.objects["Spawns"].append(
        TiledObject("entrance", "spawn", 42 * T + T / 2, 7 * T, point=True, properties={"locationId": LOCATION_ID, "facing": "left", "default": True})
    )
    it.point("Spawns", "bedroom", "spawn", 29, 26, locationId=LOCATION_ID, facing="down", default=False)

    it.point("NPCs", "sirius", "npc", 30, 12, characterId="sirius", facing="left", behavior="cat", wanderRadius=80)
    # Siena, Gi's cat: the calmest of them all, usually somewhere quiet in the living room.
    it.point("NPCs", "siena", "npc", 36, 8, characterId="siena", facing="down", behavior="cat", wanderRadius=64)
    it.point("NPCs", "babi", "npc", 25, 10, characterId="babi", facing="down", behavior="resident", wanderRadius=0)

    seats = [
        ("sofa_luis", 28, 17, "up", "sit", "luis", "babi_sofa"),
        ("sofa_babi", 29, 17, "up", "sit", "babi", "babi_sofa"),
        ("bed_luis", 32, 20, "down", "lie", "luis", "babi_bed"),
        ("bed_babi", 33, 20, "down", "lie", "babi", "babi_bed"),
        ("balcony_luis", 5, 4, "up", "stand", "luis", "babi_living_room_balcony"),
        ("balcony_babi", 7, 4, "up", "stand", "babi", "babi_living_room_balcony"),
        ("private_balcony_luis", 29, 34, "down", "stand", "luis", "babi_private_balcony"),
        ("private_balcony_babi", 31, 34, "down", "stand", "babi", "babi_private_balcony"),
    ]
    for seat_id, x, y, facing, pose, occupant, furniture in seats:
        it.point("Seats", seat_id, "seat", x, y, seatId=seat_id, facing=facing, pose=pose, occupant=occupant, interactionId=furniture)

    cat_spots = [
        ("sofa_cat", 30, 17, "rest", "sofa", True),
        ("bed_cat", 33, 22, "sleep", "bed", True),
        ("balcony_cushion", 27, 32, "sleep", "private_balcony", False),
        ("bowl", 33, 29, "eat", "bowl", False),
        ("living_rug", 26, 8, "rest", "rug", False),
        ("bookshelf_watch", 33, 12, "rest", "bookshelf", False),
        ("record_player", 30, 3, "rest", "record_player", False),
        ("bedroom_rug", 29, 24, "rest", "bed", False),
        ("litter", 21, 25, "rest", "litter", False),
    ]
    for spot_id, x, y, kind, near, on_furniture in cat_spots:
        it.point("CatSpots", spot_id, "cat_spot", x, y, spotId=spot_id, kind=kind, near=near, onFurniture=on_furniture)

    # Babi's resting points (configurable in Tiled): where she spends time, and how.
    npc_spots = [
        ("sofa", 29, 17, "up", "sit", "babi_sofa"),
        ("bookshelf", 33, 14, "right", "stand", "babi_bookshelf"),
        ("record_player", 29, 2, "up", "stand", "babi_record_player"),
        ("office_desk", 3, 18, "up", "stand", "babi_computer"),
        ("bedroom", 30, 25, "down", "stand", "babi_bed"),
        ("private_balcony", 31, 34, "down", "stand", "babi_private_balcony"),
        ("kitchen", 42, 16, "right", "stand", "babi_coffee"),
        ("living_room", 25, 10, "down", "stand", ""),
    ]
    for spot_id, x, y, facing, pose, near in npc_spots:
        it.point("NpcSpots", spot_id, "npc_spot", x, y, spotId=spot_id, characterId="babi", facing=facing, pose=pose, near=near)

    return it, it.finalize()
