"""Restaurante Peruano (`peruvian_restaurant`): tiles, furniture and the Tiled map.

A cozy pixel-art Peruvian restaurant, from the owner's brief and floor-plan sketch: exposed
wooden beams, orange brick under white plaster, an irregular grey stone floor, dark wooden
folding chairs, tables dressed in red/orange/beige Andean cloths with small flowers, hanging
plants, warm wall lanterns, red-and-white ribbons, bottle shelves, textiles, a llama, framed
landscapes (Machu Picchu, Vinicunca, a city panorama), a TV and a black metal entrance gate
under a terracotta eave. It is an adaptation, not a floor plan, and it is not Mexican, luxury
or medieval: plain wood, clay, stone and textiles.

    north   kitchen (fridge, pantry, sink, prep counter, stove, plating, spices, recipe book),
            reached by a door that stays closed until Luís talks to the chef, and a service
            window onto the dining room
    west    bottle shelf, textile, the pass (service counter), llama, TV, menu stand
    centre  dining room: six tables (one is the date table for Luís and Babi), a clear aisle
    east    landscapes and more tables
    south   covered entrance, welcome sign, plants, the gate and the sidewalk (exit)

Layers: Ground, StoneFloor, Walls, Furniture, Kitchen, Decorations, Plants, Overhead (beams,
hanging plants, lanterns, the eave) and Collisions; object layers for areas, interactions,
transitions, spawns, NPCs and their routes, seats, Babi's spots, cooking stations and light
sources (lights are drawn at runtime as static glows, see peru_fx.light).

Every sprite is original pixel art. The chef, the waiter and the customers are fictional.
"""

from __future__ import annotations

import math
import random

from interior import Interior, outlined_rect, shadow
from pixel import Canvas, Color, rgb, shade
from sprites import OUT, Sprite, ui_text, ui_text_width
from tiled_io import TILE, TiledObject, TileMap

MAP_ID = "peruvian_restaurant"
LOCATION_ID = "peruvian_restaurant"
T = TILE
W, H = 30, 28

TILE_LAYERS = ["Ground", "StoneFloor", "Walls", "Furniture", "Kitchen", "Decorations", "Plants", "Overhead", "Collisions"]
OBJECT_LAYERS = [
    "Areas",
    "Interactive",
    "Entrances",
    "Transitions",
    "Spawns",
    "NPCs",
    "NpcRoutes",
    "Seats",
    "NpcSpots",
    "CookingStations",
    "Lighting",
]

# --- palette: terracotta, deep red, cream, dark brown, muted green ------------------------
P = {
    "terra": rgb("c4673f"),
    "terra_l": rgb("d98457"),
    "terra_d": rgb("9a4a2c"),
    "red": rgb("a8322c"),
    "red_d": rgb("7e2420"),
    "red_l": rgb("c94a3c"),
    "cream": rgb("f3e6cc"),
    "cream_d": rgb("dccaa6"),
    "plaster": rgb("f1e9d8"),
    "plaster_d": rgb("ddd2bb"),
    "brick": rgb("c8683c"),
    "brick_d": rgb("a2502c"),
    "brick_l": rgb("dc8350"),
    "mortar": rgb("e2c7a4"),
    "wood": rgb("6b4530"),
    "wood_d": rgb("4a2e20"),
    "wood_l": rgb("8c5e40"),
    "beam": rgb("5a3a28"),
    "green": rgb("6f8a5a"),
    "green_d": rgb("53704a"),
    "green_l": rgb("8fa86f"),
    "stone": rgb("96958a"),
    "stone_l": rgb("a9a89c"),
    "stone_d": rgb("77796f"),
    "grout": rgb("6a6b62"),
    "ktile": rgb("e9e4d8"),
    "ktile_d": rgb("c9c3b4"),
    "kfloor": rgb("b9603c"),
    "kfloor_d": rgb("9a4c2e"),
    "steel": rgb("c9d0d6"),
    "steel_d": rgb("98a2ab"),
    "steel_l": rgb("e6ebef"),
    "iron": rgb("2a2a2e"),
    "iron_l": rgb("4a4a52"),
    "orange": rgb("e0873a"),
    "beige": rgb("d8b98a"),
    "gold": rgb("e8c15a"),
    "amber_l": rgb("ffe3a5"),
    "sky": rgb("9cc3d8"),
    "white": rgb("fbf7ee"),
}

# --- the plan --------------------------------------------------------------------------
#   C wall top (cap)   K kitchen wall face (white tiles)   U plaster   B brick (lower wall)
#   F the front wall under the terracotta eave
#   k kitchen floor   s stone floor   d doorway (stone)   g gate threshold   w sidewalk
SOLID = set("CKUBF")
FLOORS = set("ksdgw")

KITCHEN_DOOR = (14, 15)  # x columns of the doorway (rows 9-11)
WINDOW = (5, 9)  # service window x0..x1 (rows 9-11 open to the kitchen; counter on row 11)
GATE = (13, 16)  # gate opening x0..x1 on row 26


def make_plan() -> list[str]:
    grid = [["C"] * W for _ in range(H)]

    def fill(ch: str, x0: int, y0: int, x1: int, y1: int) -> None:
        for y in range(y0, y1 + 1):
            for x in range(x0, x1 + 1):
                grid[y][x] = ch

    fill("K", 1, 1, W - 2, 1)
    fill("k", 1, 2, W - 2, 8)
    # the dining room's north wall: plaster above, exposed brick below
    fill("U", 1, 10, W - 2, 10)
    fill("B", 1, 11, W - 2, 11)
    fill("k", WINDOW[0], 9, WINDOW[1], 11)  # the pass: open, the counter sits on row 11
    fill("k", KITCHEN_DOOR[0], 9, KITCHEN_DOOR[1], 9)
    fill("d", KITCHEN_DOOR[0], 10, KITCHEN_DOOR[1], 11)
    fill("s", 1, 12, W - 2, 25)
    fill("F", 0, 26, W - 1, 26)
    fill("g", GATE[0], 26, GATE[1], 26)
    fill("w", 0, 27, W - 1, 27)
    return ["".join(row) for row in grid]


PLAN = make_plan()


def _rng(*key: object) -> random.Random:
    return random.Random("/".join(map(str, key)))


# --- floors -------------------------------------------------------------------------
STONE_PERIOD = (4, 3)  # the flagstone pattern repeats every 4x3 tiles (12 unique tiles)


def _stone_seeds() -> list[tuple[float, float, Color]]:
    rng = _rng("stones")
    pw, ph = STONE_PERIOD[0] * T, STONE_PERIOD[1] * T
    seeds = []
    for gy in range(5):
        for gx in range(7):
            x = (gx + 0.5) * pw / 7 + rng.uniform(-3, 3)
            y = (gy + 0.5) * ph / 5 + rng.uniform(-2, 2)
            seeds.append((x, y, rng.choice([P["stone"], P["stone"], P["stone_l"], shade(P["stone"], 0.94), rgb("9c998a")])))
    return seeds


STONE_SEEDS = _stone_seeds()


def stone_floor(x: int, y: int) -> Canvas:
    """Irregular grey flagstones with dark joints (a periodic Voronoi pattern)."""
    pw, ph = STONE_PERIOD[0] * T, STONE_PERIOD[1] * T
    ox, oy = (x % STONE_PERIOD[0]) * T, (y % STONE_PERIOD[1]) * T
    cv = Canvas(T, T, P["grout"])
    for yy in range(T):
        for xx in range(T):
            gx, gy = ox + xx, oy + yy
            best = second = 1e9
            col = P["stone"]
            for sx, sy, c in STONE_SEEDS:
                dx = min(abs(gx - sx), pw - abs(gx - sx))
                dy = min(abs(gy - sy), ph - abs(gy - sy))
                d = math.hypot(dx, dy)
                if d < best:
                    best, second, col = d, best, c
                elif d < second:
                    second = d
            if second - best < 1.1:
                cv.px(xx, yy, P["grout"])
            elif second - best < 2.0:
                cv.px(xx, yy, shade(col, 0.86))
            else:
                cv.px(xx, yy, col)
    rng = _rng("stone", x % STONE_PERIOD[0], y % STONE_PERIOD[1])
    cv.speckle(rng, 0, 0, T, T, [P["stone_d"], P["stone_l"]], 5)
    return cv


def kitchen_floor(x: int, y: int) -> Canvas:
    """Square terracotta tiles (easy to clean, warm)."""
    cv = Canvas(T, T, P["kfloor"])
    cv.hline(0, 0, T, P["kfloor_d"])
    cv.vline(0, 0, T, P["kfloor_d"])
    cv.hline(0, 8, T, P["kfloor_d"])
    cv.vline(8, 0, T, P["kfloor_d"])
    cv.speckle(_rng("kf", x % 3, y % 2), 1, 1, T - 2, T - 2, [shade(P["kfloor"], 1.08)], 4)
    return cv


def threshold(x: int, y: int) -> Canvas:
    cv = stone_floor(x, y)
    cv.hline(0, T - 2, T, P["wood_d"])
    cv.hline(0, T - 1, T, P["wood"])
    return cv


def gate_floor(x: int) -> Canvas:
    """The threshold under the open gate: stone with the gate's rail."""
    cv = Canvas(T, T, P["stone_d"])
    cv.hline(0, 7, T, P["iron"])
    cv.hline(0, 8, T, P["iron_l"])
    cv.speckle(_rng("gate", x), 0, 0, T, T, [P["stone"]], 6)
    return cv


def sidewalk(x: int) -> Canvas:
    cv = Canvas(T, T, rgb("b8b2a4"))
    cv.hline(0, 0, T, rgb("9c968a"))
    cv.vline(0 if x % 2 else 8, 0, T, rgb("a49e92"))
    cv.speckle(_rng("walk", x % 4), 0, 1, T, T - 1, [rgb("a8a294")], 5)
    return cv


# --- walls --------------------------------------------------------------------------
def wall_cap(x: int, y: int, plan: list[str]) -> Canvas:
    """Top of a wall seen from above: dark wood trim over clay."""
    cv = Canvas(T, T, P["terra_d"])
    for side, (dx, dy) in (("l", (-1, 0)), ("r", (1, 0)), ("u", (0, -1)), ("d", (0, 1))):
        n = plan[y + dy][x + dx] if 0 <= y + dy < H and 0 <= x + dx < W else "C"
        if n in SOLID:
            continue
        if side == "l":
            cv.vline(0, 0, T, P["terra"])
        elif side == "r":
            cv.vline(T - 1, 0, T, P["wood_d"])
        elif side == "u":
            cv.hline(0, 0, T, P["terra"])
        else:
            cv.rect(0, T - 2, T, 2, P["wood_d"])
    cv.speckle(_rng("cap", x, y), 1, 1, T - 2, T - 2, [shade(P["terra_d"], 0.88)], 4)
    return cv


def kitchen_wall(x: int) -> Canvas:
    """White kitchen tiles with a terracotta border at the bottom."""
    cv = Canvas(T, T, P["ktile"])
    for k in (0, 5, 10):
        cv.hline(0, k, T, P["ktile_d"])
    cv.vline(0 if x % 2 else 8, 0, 15, P["ktile_d"])
    cv.rect(0, 13, T, 3, P["terra"])
    cv.hline(0, 13, T, P["terra_d"])
    return cv


def plaster_wall(x: int) -> Canvas:
    """White plaster under an exposed wooden beam, with red-and-white ribbons (pennants)."""
    cv = Canvas(T, T, P["plaster"])
    cv.speckle(_rng("plaster", x), 0, 5, T, T - 5, [P["plaster_d"]], 5)
    cv.rect(0, 0, T, 3, P["beam"])
    cv.hline(0, 3, T, P["wood_d"])
    # the ribbon string sags a little per tile; triangles alternate red / white
    for k in range(4):
        px = k * 4
        col = P["red"] if (x * 4 + k) % 2 == 0 else P["white"]
        sag = 1 if k in (1, 2) else 0
        cv.hline(px, 4 + sag, 4, rgb("8a7a6a"))
        cv.hline(px, 5 + sag, 3, col)
        cv.hline(px + 1, 6 + sag, 1, col)
        cv.px(px + 1, 7 + sag, col)
        if col == P["white"]:
            cv.px(px, 5 + sag, P["plaster_d"])
    return cv


def brick_wall(x: int) -> Canvas:
    """Exposed orange brick (the lower half of the dining room's wall)."""
    cv = Canvas(T, T, P["mortar"])
    rng = _rng("brick", x)
    for row in range(4):
        y0 = row * 4
        off = 0 if row % 2 == 0 else 4
        for bx in range(-8, T, 8):
            x0 = bx + off
            col = rng.choice([P["brick"], P["brick"], P["brick_d"], P["brick_l"]])
            for xx in range(max(0, x0), min(T, x0 + 7)):
                for yy in range(y0, y0 + 3):
                    cv.px(xx, yy, col)
    cv.hline(0, T - 1, T, P["wood_d"])  # skirting
    return cv


def front_wall(x: int) -> Canvas:
    """The front wall seen from inside: terracotta roof tiles of the low eave."""
    cv = Canvas(T, T, P["terra"])
    for row in range(4):
        y0 = row * 4
        off = 0 if row % 2 == 0 else 2
        cv.hline(0, y0 + 3, T, P["terra_d"])
        for bx in range(off, T, 4):
            cv.vline(bx, y0, 3, P["terra_d"])
            cv.px(bx + 1, y0, P["terra_l"])
    cv.hline(0, 0, T, P["wood_d"])
    return cv


# --- dining furniture ------------------------------------------------------------------
CLOTHS = {
    "red": (P["red"], P["orange"], P["beige"]),
    "orange": (P["orange"], P["red"], P["cream"]),
    "beige": (P["beige"], P["red"], P["orange"]),
}


def andean_band(cv: Canvas, x: int, y: int, w: int, base: Color, a: Color, b: Color) -> None:
    """A woven Andean band: stripes and little diamonds."""
    cv.rect(x, y, w, 5, base)
    cv.hline(x, y, w, a)
    cv.hline(x, y + 4, w, a)
    for k in range(x + 1, x + w - 2, 4):
        cv.px(k + 1, y + 1, b)
        cv.hline(k, y + 2, 3, b)
        cv.px(k + 1, y + 3, b)


def flowers(cv: Canvas, cx: int, cy: int, seed: int) -> None:
    rng = _rng("flowers", seed)
    cv.rect(cx - 1, cy, 3, 4, rgb("c9d7d0"))  # small glass vase
    cv.px(cx, cy + 1, rgb("eef5f2"))
    cv.vline(cx, cy - 3, 3, P["green_d"])
    for dx, dy in ((-2, -4), (2, -4), (0, -6), (-1, -2), (2, -2)):
        cv.px(cx + dx, cy + dy, rng.choice([P["red_l"], P["gold"], rgb("e58fb0"), P["white"], P["orange"]]))
    cv.px(cx - 1, cy - 3, P["green"])
    cv.px(cx + 1, cy - 3, P["green"])


def dining_table(cloth: str, seed: int, date: bool = False) -> Sprite:
    """Wooden table (2x2) dressed in an Andean cloth, flowers in the middle."""
    base, a, b = CLOTHS[cloth]
    cv = Canvas(32, 32)
    shadow(cv, 2, 25, 28, 6)
    outlined_rect(cv, 2, 5, 28, 21, P["wood"], P["wood_l"])
    cv.rect(3, 24, 26, 2, P["wood_d"])
    cv.vline(4, 26, 4, OUT)
    cv.vline(27, 26, 4, OUT)
    # the cloth: plain middle, woven bands at both ends, hanging over the front edge
    cv.rect(5, 6, 22, 20, OUT)
    cv.rect(6, 7, 20, 18, shade(base, 1.05) if cloth != "beige" else base)
    andean_band(cv, 6, 8, 20, base, a, b)
    andean_band(cv, 6, 18, 20, base, a, b)
    cv.rect(6, 23, 20, 3, shade(base, 0.82))
    for k in range(7, 26, 3):  # fringe
        cv.px(k, 26, b)
    if date:
        # two plates facing each other and a small candle by the flowers
        for py in (9, 17):
            cv.ellipse(12, py, 8, 5, OUT)
            cv.ellipse(13, py, 6, 4, P["white"])
            cv.px(15, py + 1, P["cream_d"])
        cv.rect(22, 13, 2, 3, P["cream"])
        cv.px(22, 12, P["gold"])
        flowers(cv, 9, 14, seed)
    else:
        flowers(cv, 16, 14, seed)
        if seed % 2:
            cv.rect(22, 12, 3, 4, rgb("f6e7a0"))  # a glass of chicha or water
            cv.px(22, 12, P["white"])
    return Sprite(cv, collide=["##", "##"], layer="Furniture")


def folding_chair(facing: str) -> Sprite:
    """Dark wooden folding chair; `facing` is where someone sitting on it looks."""
    cv = Canvas(16, 16)
    shadow(cv, 3, 12, 10, 3)
    seat = P["wood_d"]
    cv.rect(3, 5, 10, 8, OUT)
    cv.rect(4, 6, 8, 6, seat)
    for k in (7, 9):
        cv.hline(4, k, 8, shade(seat, 1.18))
    back = {"down": (3, 1, 10, 4), "up": (3, 12, 10, 3), "left": (11, 3, 3, 10), "right": (2, 3, 3, 10)}[facing]
    cv.rect(back[0], back[1], back[2], back[3], OUT)
    cv.rect(back[0] + 1, back[1] + 1, max(1, back[2] - 2), max(1, back[3] - 2), P["wood"])
    cv.px(4, 13, OUT)
    cv.px(11, 13, OUT)
    return Sprite(cv, collide=["#"], layer="Furniture")


def service_counter(width: int) -> Sprite:
    """The pass between kitchen and dining room: a wooden counter with a bell and plates."""
    cv = Canvas(width * T, T)
    w = cv.w
    cv.rect(0, 3, w, 7, P["wood_l"])
    cv.hline(0, 3, w, shade(P["wood_l"], 1.2))
    cv.rect(0, 10, w, 6, P["wood"])
    cv.hline(0, 10, w, P["wood_d"])
    cv.hline(0, T - 1, w, P["wood_d"])
    andean_band(cv, 0, 11, w, P["red"], P["orange"], P["beige"])
    cv.ellipse(8, 3, 9, 5, OUT)  # a plate waiting to be served
    cv.ellipse(9, 4, 7, 3, P["white"])
    cv.px(12, 4, P["gold"])
    cv.rect(w - 16, 4, 5, 4, OUT)  # the service bell
    cv.rect(w - 15, 4, 3, 3, P["gold"])
    cv.px(w - 14, 3, OUT)
    cv.rect(w // 2 - 2, 4, 4, 5, rgb("f2efe6"))  # order slips
    cv.hline(w // 2 - 1, 6, 2, OUT)
    return Sprite(cv, collide=["#" * width], layer="Furniture")


def menu_stand() -> Sprite:
    """A small standing board with the menu (the dishes are in peru/content.ts)."""
    cv = Canvas(16, 32)
    shadow(cv, 3, 28, 10, 3)
    cv.line(4, 30, 6, 18, P["wood_d"])
    cv.line(11, 30, 9, 18, P["wood_d"])
    outlined_rect(cv, 2, 8, 12, 13, rgb("2e3a33"))
    cv.hline(4, 10, 8, P["gold"])
    for k in range(3):
        cv.hline(4, 13 + k * 2, 6 + (k % 2), rgb("c9d1c9"))
    cv.px(11, 13, P["red_l"])
    andean_band(cv, 2, 5, 12, P["red"], P["orange"], P["beige"])
    return Sprite(cv, above=1, collide=[".", "#"], layer="Furniture")


def welcome_sign() -> Sprite:
    """'Bienvenidos' on a little wooden easel by the entrance."""
    cv = Canvas(16, 16)
    shadow(cv, 2, 13, 12, 3)
    cv.vline(3, 9, 6, P["wood_d"])
    cv.vline(12, 9, 6, P["wood_d"])
    outlined_rect(cv, 1, 1, 14, 10, P["cream"])
    cv.hline(3, 3, 10, P["red"])
    cv.hline(3, 5, 8, P["terra_d"])
    cv.hline(3, 7, 9, P["terra_d"])
    cv.px(12, 7, P["red_l"])
    return Sprite(cv, collide=["#"], layer="Furniture")


def potted_plant(seed: int, tall: bool = True) -> Sprite:
    rng = _rng("pot", seed)
    cv = Canvas(16, 32)
    shadow(cv, 3, 28, 10, 3)
    cv.rect(4, 22, 8, 8, OUT)
    cv.rect(5, 23, 6, 6, P["terra"])
    cv.hline(5, 23, 6, P["terra_l"])
    top = 4 if tall else 12
    for _ in range(26):
        x = rng.randrange(2, 14)
        y = rng.randrange(top, 23)
        cv.rect(x, y, 2, 2, rng.choice([P["green"], P["green_d"], P["green_l"]]))
    return Sprite(cv, above=1, collide=[".", "#"], layer="Plants")


def hanging_plant(base: Canvas, seed: int) -> tuple[Canvas, Canvas]:
    """A hanging pothos (overhead, two tiles tall): cords from the beam (or the eave), a
    round leafy crown that hides the clay pot, and long vines falling straight down. Returns
    (top, bottom); the top is drawn over `base`, the beam tile it hangs from."""
    rng = _rng("hang", seed)
    cv = Canvas(T, 2 * T)
    cv.paste(base, 0, 0)
    for x0 in (3, 8, 13):
        cv.line(x0, 4, 8, 8, rgb("8a7a6a"))
    cv.ellipse(2, 8, 12, 10, OUT)
    cv.ellipse(3, 9, 10, 8, P["green_d"])
    cv.rect(5, 15, 6, 2, P["terra_d"])
    for _ in range(26):  # heart-shaped leaves on the crown
        x, y = rng.randrange(3, 13), rng.randrange(9, 16)
        cv.px(x, y, rng.choice([P["green"], P["green_l"], P["green"]]))
    for vx, length in ((3, 11), (6, 14), (10, 9), (12, 13)):
        for k in range(length):
            y = 17 + k
            cv.px(vx, y, P["green_d"])
            if k % 3 == 0:
                side = -1 if (k // 3) % 2 else 1
                cv.px(vx + side, y, P["green_l"])
                cv.px(vx + side, y + 1, P["green"])
    return cv.crop(0, 0, T, T), cv.crop(0, T, T, T)


def wall_lantern() -> Canvas:
    """A warm lantern on a side wall (its glow is a runtime light)."""
    cv = Canvas(T, T)
    cv.rect(6, 2, 4, 2, P["iron"])
    cv.rect(5, 4, 6, 7, P["iron"])
    cv.rect(6, 5, 4, 5, P["amber_l"])
    cv.px(7, 6, P["white"])
    cv.rect(6, 11, 4, 1, P["iron"])
    return cv


def beam_tile() -> Canvas:
    """An exposed ceiling beam seen from below (semi-transparent, overhead)."""
    cv = Canvas(T, T)
    wood, dark = (90, 58, 40, 175), (60, 38, 26, 175)
    cv.rect(0, 5, T, 4, wood)
    cv.hline(0, 8, T, dark)
    return cv


def eave_tile(x: int) -> Canvas:
    """The terracotta eave over the covered entrance (overhead, bottom half of the tile)."""
    cv = Canvas(T, T)
    cv.rect(0, 8, T, 6, P["terra"])
    for bx in range(0 if x % 2 else 2, T, 4):
        cv.vline(bx, 8, 5, P["terra_d"])
    cv.hline(0, 8, T, P["terra_l"])
    cv.rect(0, 14, T, 2, P["wood_d"])
    return cv


def gate_leaf(side: str) -> Sprite:
    """The black metal gate, folded open against the front wall."""
    cv = Canvas(16, 16)
    x0 = 1 if side == "left" else 3
    cv.rect(x0, 1, 12, 14, (0, 0, 0, 0))
    for k in range(4):
        cv.vline(x0 + 1 + k * 3, 2, 12, P["iron"])
    cv.hline(x0, 2, 12, P["iron"])
    cv.hline(x0, 13, 12, P["iron"])
    cv.hline(x0, 7, 12, P["iron_l"])
    for k in range(4):  # little scrolls at the top
        cv.px(x0 + 1 + k * 3, 1, P["iron_l"])
    post = 0 if side == "right" else 14
    cv.rect(post, 0, 2, 16, P["iron"])
    cv.px(post, 0, P["iron_l"])
    return Sprite(cv, collide=["."], layer="Decorations")


# --- the north wall's decorations (rows 10-11, drawn over the wall) ----------------------
def bottle_shelf(seed: int) -> Sprite:
    cv = Canvas(32, 32)
    rng = _rng("bottles", seed)
    for sy in (6, 19):
        cv.rect(1, sy + 7, 30, 2, P["wood"])
        cv.hline(1, sy + 7, 30, P["wood_l"])
        for k in range(7):
            x = 3 + k * 4
            col = rng.choice([rgb("2e7a3c"), rgb("a0521e"), P["gold"], P["red"], rgb("f2efe6"), rgb("6a3a7a")])
            h = rng.choice((5, 6, 7))
            cv.rect(x, sy + 7 - h, 3, h, OUT)
            cv.rect(x + 1, sy + 8 - h, 1, h - 1, col)
            cv.px(x + 1, sy + 6 - h, OUT)
    return Sprite(cv, collide=["..", ".."], layer="Decorations")


def textile(seed: int) -> Sprite:
    """A woven Peruvian textile hanging from a rod: bands, diamonds and tassels."""
    cv = Canvas(32, 32)
    rng = _rng("textile", seed)
    cv.hline(2, 2, 28, P["wood_d"])
    outlined_rect(cv, 4, 3, 24, 24, P["red"])
    palette = [P["orange"], P["gold"], P["cream"], rgb("2e6a7a"), P["green"], P["red_d"]]
    y = 5
    while y < 25:
        col = rng.choice(palette)
        h = rng.choice((2, 3, 4))
        cv.rect(5, y, 22, h, col)
        if h >= 3:
            other = rng.choice(palette)
            for k in range(6, 26, 4):
                cv.px(k + 1, y + h // 2, other)
                cv.px(k, y + h // 2, other)
        y += h + 1
    for k in range(5, 28, 3):
        cv.vline(k, 27, 3, P["cream_d"])
    return Sprite(cv, collide=["..", ".."], layer="Decorations")


def llama_art() -> Sprite:
    """A painted llama (with a little woven saddle cloth) on a cream board."""
    cv = Canvas(32, 32)
    outlined_rect(cv, 2, 2, 28, 26, P["cream"])
    cv.rect(3, 22, 26, 5, P["green_l"])
    wool, wool_d = rgb("f4efe4"), rgb("d8cfbe")
    cv.rect(9, 13, 13, 7, OUT)  # body
    cv.rect(10, 14, 11, 5, wool)
    cv.rect(18, 6, 4, 9, OUT)  # neck
    cv.rect(19, 7, 2, 8, wool)
    cv.rect(18, 4, 6, 4, OUT)  # head
    cv.rect(19, 5, 4, 2, wool)
    cv.px(21, 5, OUT)
    cv.px(18, 3, OUT)
    cv.px(20, 3, OUT)
    for lx in (10, 13, 17, 20):
        cv.vline(lx, 20, 4, OUT)
        cv.vline(lx, 20, 3, wool_d)
    cv.rect(12, 13, 6, 3, P["red"])  # saddle cloth
    cv.hline(12, 14, 6, P["gold"])
    cv.px(22, 3, P["red_l"])  # ear tassel
    return Sprite(cv, collide=["..", ".."], layer="Decorations")


def tv() -> Sprite:
    """A flat TV on a wall bracket (the slideshow plays in game). 2x1."""
    cv = Canvas(32, 16)
    cv.rect(1, 1, 30, 14, OUT)
    cv.rect(2, 2, 28, 12, rgb("1c2430"))
    cv.rect(3, 3, 26, 10, P["sky"])  # a still of mountains when nothing plays
    for k in range(26):
        h = int(4 + 3 * abs(math.sin(k * 0.35)))
        cv.vline(3 + k, 13 - h, h, P["green_d"] if k % 7 else P["green"])
    cv.px(29, 13, P["red_l"])
    return Sprite(cv, collide=[".."], layer="Decorations")


def framed(kind: str, tw: int) -> Sprite:
    """Framed landscapes on the plaster: Machu Picchu, Vinicunca, a city panorama."""
    cv = Canvas(tw * T, 32)
    w = cv.w
    outlined_rect(cv, 1, 1, w - 2, 26, P["wood"], P["wood_l"])
    ix, iy, iw, ih = 4, 4, w - 8, 20
    cv.rect(ix, iy, iw, ih, P["sky"])
    if kind == "machu_picchu":
        # the green peak (Huayna Picchu) behind the terraces and stone ruins
        for k in range(iw):
            d = abs(k - iw * 0.7)
            h = max(0, int(17 - d * 0.9))
            cv.vline(ix + k, iy + ih - h, h, P["green_d"])
        for k in range(iw):
            h = max(0, int(9 - abs(k - iw * 0.25) * 0.35))
            cv.vline(ix + k, iy + ih - h, h, P["green"])
        for row in range(3):
            cv.hline(ix + 3 + row * 2, iy + ih - 3 - row * 2, iw - 12 - row * 4, rgb("b3b0a0"))
        for bx in range(ix + 6, ix + iw - 10, 4):
            cv.rect(bx, iy + ih - 6, 2, 2, rgb("8c8a7c"))
        cv.rect(ix + iw - 9, iy + 3, 5, 2, P["white"])  # a cloud
    elif kind == "vinicunca":
        # the rainbow mountain: mineral bands in red, ochre, turquoise and lavender
        bands = [rgb("b24a3a"), rgb("d9894a"), rgb("e8c15a"), rgb("5aa59a"), rgb("a88abc"), rgb("c9603c")]
        for k in range(iw):
            h = max(0, int(16 - abs(k - iw / 2) * 0.9))
            for j in range(h):
                cv.px(ix + k, iy + ih - 1 - j, bands[(j + k // 5) // 3 % len(bands)])
        cv.rect(ix + 2, iy + 2, 3, 2, P["white"])
    else:  # a city panorama: colonial balconies, a cathedral, the sea at dusk
        cv.rect(ix, iy, iw, ih, rgb("f0b27a"))
        cv.rect(ix, iy, iw, 6, rgb("e58b6a"))
        cv.rect(ix, iy + ih - 3, iw, 3, rgb("5a86a0"))
        rng = _rng("city")
        x = ix
        while x < ix + iw - 2:
            bw = rng.choice((3, 4, 5))
            bh = rng.choice((6, 8, 10))
            col = rng.choice([P["cream"], P["gold"], rgb("d98a6a"), rgb("9ac0c8")])
            cv.rect(x, iy + ih - 3 - bh, bw, bh, col)
            cv.px(x + 1, iy + ih - bh, OUT)
            x += bw + 1
        cx = ix + iw // 2
        cv.rect(cx - 3, iy + 4, 2, 13, P["cream_d"])  # the cathedral's towers
        cv.rect(cx + 2, iy + 4, 2, 13, P["cream_d"])
        cv.rect(cx - 1, iy + 9, 3, 8, P["cream"])
    return Sprite(cv, collide=["." * tw, "." * tw], layer="Decorations")


def wall_fan() -> Sprite:
    cv = Canvas(16, 16)
    cv.ellipse(2, 1, 12, 12, OUT)
    cv.ellipse(3, 2, 10, 10, rgb("d6d9d4"))
    for dx, dy in ((0, -3), (3, 1), (-3, 1)):
        cv.ellipse(6 + dx, 5 + dy, 4, 3, rgb("9aa3a0"))
    cv.rect(7, 6, 2, 2, OUT)
    cv.rect(7, 13, 2, 3, OUT)
    return Sprite(cv, collide=["."], layer="Decorations")


def doorway_curtain() -> Sprite:
    """An Andean textile curtain hanging in the kitchen doorway (overhead, 2x1)."""
    cv = Canvas(32, 16)
    cv.hline(0, 0, 32, P["wood_d"])
    for k in range(0, 32, 4):
        col = [P["red"], P["orange"], P["gold"], P["red_d"]][(k // 4) % 4]
        cv.rect(k, 1, 3, 8, col)
        cv.px(k + 1, 9, col)
    return Sprite(cv, collide=[".."], layer="Overhead")


# --- kitchen equipment -------------------------------------------------------------------
def fridge() -> Sprite:
    cv = Canvas(16, 32)
    outlined_rect(cv, 1, 1, 14, 30, P["steel"], P["steel_l"])
    cv.hline(2, 12, 12, P["steel_d"])
    cv.vline(12, 5, 5, P["steel_d"])
    cv.vline(12, 15, 8, P["steel_d"])
    cv.rect(4, 4, 3, 3, P["red_l"])  # a magnet with a llama on it
    cv.px(5, 5, P["white"])
    cv.rect(3, 17, 6, 4, P["white"])  # a note
    cv.hline(4, 18, 4, P["terra_d"])
    return Sprite(cv, above=1, collide=[".", "#"], layer="Kitchen")


def pantry() -> Sprite:
    """Open wooden pantry: sacks of potatoes and corn, rice, quinoa jars."""
    cv = Canvas(32, 32)
    outlined_rect(cv, 1, 1, 30, 30, P["wood"], P["wood_l"])
    for sy in (10, 20):
        cv.hline(2, sy, 28, P["wood_d"])
    rng = _rng("pantry")
    for k in range(6):  # jars
        x = 4 + k * 4
        col = rng.choice([P["cream"], P["gold"], rgb("b98a5a"), rgb("e6d7b0")])
        cv.rect(x, 4, 3, 6, OUT)
        cv.rect(x + 1, 5, 1, 5, col)
    for k in range(3):  # bags of rice and quinoa
        x = 4 + k * 8
        cv.rect(x, 13, 6, 7, OUT)
        cv.rect(x + 1, 14, 4, 6, rgb("e8dcc0") if k != 1 else rgb("d9b77a"))
    cv.ellipse(3, 22, 12, 9, rgb("9a7a52"))  # a sack of potatoes
    cv.ellipse(5, 21, 3, 3, rgb("c9a46a"))
    cv.ellipse(9, 21, 3, 3, rgb("6a4a7a"))  # purple potatoes, too
    for k in range(4):  # dried corn cobs
        cv.rect(18 + k * 3, 22, 2, 7, [P["gold"], rgb("6a3a7a"), P["gold"], P["red"]][k])
    return Sprite(cv, above=1, collide=["..", "##"], layer="Kitchen")


def vegetable_crates() -> Sprite:
    cv = Canvas(16, 16)
    shadow(cv, 1, 12, 14, 4)
    outlined_rect(cv, 1, 5, 14, 9, P["wood_l"])
    cv.hline(2, 9, 12, P["wood"])
    for k, col in enumerate([P["red_l"], rgb("8a3a6a"), P["orange"], P["green"], P["gold"]]):
        cv.ellipse(2 + k * 2 + (k % 2), 2 + (k % 2), 4, 4, col)  # ají, red onion, limes, corn
    cv.ellipse(9, 2, 4, 4, rgb("7ab04a"))
    return Sprite(cv, collide=["#"], layer="Kitchen")


def sink() -> Sprite:
    cv = Canvas(32, 16)
    outlined_rect(cv, 0, 2, 32, 13, P["steel"], P["steel_l"])
    cv.rect(4, 5, 24, 7, OUT)
    cv.rect(5, 6, 22, 5, P["steel_d"])
    cv.ellipse(14, 7, 4, 3, rgb("9cc3d8"))
    cv.rect(15, 1, 2, 5, P["steel_d"])  # faucet
    cv.hline(13, 1, 6, P["steel_d"])
    return Sprite(cv, collide=["##"], layer="Kitchen")


def prep_counter() -> Sprite:
    """Prep counter with the cutting board, a knife, limes and a red onion. 3x1."""
    cv = Canvas(48, 16)
    outlined_rect(cv, 0, 2, 48, 13, P["wood_l"])
    cv.rect(1, 11, 46, 3, P["wood"])
    outlined_rect(cv, 8, 4, 18, 7, rgb("d9b77a"))  # cutting board
    cv.hline(11, 7, 9, rgb("b99a5a"))
    cv.rect(28, 6, 8, 1, P["steel_l"])  # knife
    cv.rect(36, 6, 3, 1, P["wood_d"])
    for k in range(3):
        cv.ellipse(39 + (k % 2) * 3, 3 + k * 2, 3, 3, rgb("7ab04a"))
    cv.ellipse(2, 4, 4, 4, rgb("8a3a6a"))
    return Sprite(cv, collide=["###"], layer="Kitchen")


def stove() -> Sprite:
    """A stove with a pot and a pan on the burners. 2x1."""
    cv = Canvas(32, 16)
    outlined_rect(cv, 0, 2, 32, 13, rgb("4a4c4a"))
    for bx in (3, 18):
        for by in (3, 8):
            cv.ellipse(bx, by, 9, 5, rgb("2a2c2a"))
            cv.ellipse(bx + 2, by + 1, 5, 3, rgb("6a6c68"))
    cv.ellipse(3, 2, 11, 9, OUT)  # pot
    cv.ellipse(4, 3, 9, 7, P["steel_d"])
    cv.ellipse(6, 4, 5, 3, rgb("c94a3c"))  # something red simmering
    cv.ellipse(19, 7, 10, 7, OUT)  # pan
    cv.ellipse(20, 8, 8, 5, rgb("3a3a3a"))
    cv.hline(28, 10, 4, OUT)
    cv.rect(2, 13, 28, 2, rgb("2a2c2a"))
    return Sprite(cv, collide=["##"], layer="Kitchen")


def spice_shelf() -> Sprite:
    """Spice jars on a wall shelf (ají amarillo, cumin, oregano, panca). 2x1, on the wall."""
    cv = Canvas(32, 16)
    cv.rect(1, 11, 30, 2, P["wood"])
    rng = _rng("spices")
    for k in range(7):
        x = 2 + k * 4
        cv.rect(x, 5, 3, 6, OUT)
        cv.rect(x + 1, 6, 1, 5, rng.choice([P["gold"], P["red"], rgb("8a5a2a"), P["green"], P["orange"]]))
        cv.px(x + 1, 4, P["red_d"])
    return Sprite(cv, collide=[".."], layer="Decorations")


def side_counter(width: int, kind: str) -> Sprite:
    """A plain kitchen counter: `plating` (plates and garnish) or `spices` (mortar, bowls)."""
    cv = Canvas(width * T, 16)
    w = cv.w
    outlined_rect(cv, 0, 2, w, 13, P["cream_d"])
    cv.rect(1, 11, w - 2, 3, P["wood"])
    if kind == "plating":
        for k in range(3):
            cv.ellipse(4 + k * 14, 3, 10, 7, OUT)
            cv.ellipse(5 + k * 14, 4, 8, 5, P["white"])
            cv.px(9 + k * 14, 6, [P["green"], P["gold"], P["red_l"]][k])
    else:
        cv.ellipse(4, 4, 8, 6, rgb("6a6a62"))  # a stone mortar
        cv.ellipse(6, 5, 4, 3, rgb("4a4a44"))
        cv.ellipse(18, 4, 9, 6, P["terra"])  # a clay bowl
        cv.ellipse(20, 5, 5, 3, P["gold"])
    return Sprite(cv, collide=["#" * width], layer="Kitchen")


def plate_rack() -> Sprite:
    cv = Canvas(48, 16)
    cv.rect(2, 12, 44, 2, P["wood"])
    for k in range(10):
        x = 4 + k * 4
        cv.rect(x, 3, 3, 9, OUT)
        cv.rect(x + 1, 4, 1, 8, [P["white"], P["cream"], rgb("5a86a0")][k % 3])
    return Sprite(cv, collide=["..."], layer="Decorations")


def mixing_island() -> Sprite:
    """A wooden island with mixing bowls, a whisk and a jug of chicha morada. 4x1."""
    cv = Canvas(64, 16)
    shadow(cv, 1, 12, 62, 4)
    outlined_rect(cv, 0, 1, 64, 13, P["wood_l"])
    cv.rect(1, 10, 62, 3, P["wood"])
    for bx, col in ((6, P["steel_l"]), (24, P["terra"]), (40, P["white"])):
        cv.ellipse(bx, 2, 12, 7, OUT)
        cv.ellipse(bx + 1, 3, 10, 5, col)
    cv.ellipse(43, 4, 6, 3, rgb("d9b77a"))
    cv.rect(56, 2, 5, 8, OUT)  # jug
    cv.rect(57, 3, 3, 6, rgb("4a1f4a"))
    return Sprite(cv, collide=["####"], layer="Kitchen")


def recipe_lectern() -> Sprite:
    """The chef's recipe notebook open on a small stand (pages are missing)."""
    cv = Canvas(16, 32)
    shadow(cv, 3, 28, 10, 3)
    cv.rect(7, 18, 2, 11, P["wood_d"])
    cv.rect(4, 28, 8, 2, P["wood_d"])
    outlined_rect(cv, 1, 9, 14, 10, P["wood"])
    cv.rect(2, 10, 6, 7, P["cream"])
    cv.rect(8, 10, 6, 7, P["cream"])
    cv.vline(8, 10, 7, P["cream_d"])
    for k in range(3):
        cv.hline(3, 12 + k * 2, 4, P["terra_d"])
    cv.hline(10, 12, 3, P["cream_d"])  # the torn edge of a missing page
    cv.px(12, 14, P["cream_d"])
    cv.vline(5, 7, 4, P["red"])  # ribbon bookmark
    return Sprite(cv, above=1, collide=[".", "#"], layer="Kitchen")


def work_table() -> Sprite:
    """A staff work table: potatoes to peel, a bowl of limes, a rolling pin. 3x1."""
    cv = Canvas(48, 16)
    shadow(cv, 1, 12, 46, 4)
    outlined_rect(cv, 0, 1, 48, 12, P["wood_l"])
    cv.rect(1, 10, 46, 2, P["wood"])
    for k in range(5):
        cv.ellipse(3 + k * 4, 3 + (k % 2) * 2, 4, 3, [rgb("c9a46a"), rgb("6a4a7a"), P["gold"]][k % 3])
    cv.ellipse(24, 2, 10, 7, OUT)
    cv.ellipse(25, 3, 8, 5, P["terra"])
    for k in range(3):
        cv.ellipse(26 + k * 2, 3, 3, 3, rgb("7ab04a"))
    cv.rect(37, 6, 9, 2, P["beige"])
    return Sprite(cv, collide=["###"], layer="Kitchen")


def sacks() -> Sprite:
    """Sacks of potatoes and dried corn by the wall (vegetable storage). 1x2."""
    cv = Canvas(16, 32)
    shadow(cv, 1, 28, 14, 4)
    for k, (y, col) in enumerate(((8, rgb("b89a6a")), (16, rgb("a88a5a")))):
        cv.ellipse(1 + k, y, 13, 14, OUT)
        cv.ellipse(2 + k, y + 1, 11, 12, col)
        cv.hline(4 + k, y + 2, 7, shade(col, 0.8))
    cv.ellipse(5, 6, 3, 3, rgb("c9a46a"))
    cv.ellipse(8, 7, 3, 3, rgb("6a4a7a"))
    cv.rect(10, 14, 2, 5, P["gold"])
    return Sprite(cv, above=1, collide=[".", "#"], layer="Kitchen")


def pot_shelf() -> Sprite:
    """A low shelf of clay pots and stacked pans along the kitchen's south wall. 4x1."""
    cv = Canvas(64, 16)
    outlined_rect(cv, 0, 4, 64, 11, P["wood"], P["wood_l"])
    cv.hline(1, 9, 62, P["wood_d"])
    for k in range(5):
        x = 3 + k * 12
        if k % 2:
            cv.ellipse(x, 0, 10, 8, OUT)
            cv.ellipse(x + 1, 1, 8, 6, P["terra"])
            cv.hline(x + 2, 1, 6, P["terra_l"])
        else:
            cv.ellipse(x, 2, 10, 6, OUT)
            cv.ellipse(x + 1, 3, 8, 4, P["steel_d"])
            cv.ellipse(x + 2, 1, 6, 3, P["steel"])
    return Sprite(cv, collide=["####"], layer="Kitchen")


def chili_garland() -> Sprite:
    """A ristra of dried chilies and garlic hanging on the kitchen wall."""
    cv = Canvas(16, 16)
    cv.vline(7, 0, 3, rgb("8a7a6a"))
    for k in range(5):
        y = 2 + k * 2
        cv.rect(5 + (k % 2) * 3, y, 3, 2, [P["red"], P["orange"], P["red_l"]][k % 3])
    cv.ellipse(6, 12, 4, 3, P["white"])
    return Sprite(cv, collide=["."], layer="Decorations")


def orders_board() -> Sprite:
    """A little chalkboard for the orders (slips pinned on it, nothing legible)."""
    cv = Canvas(32, 16)
    outlined_rect(cv, 2, 1, 28, 12, rgb("2e3a33"))
    for k in range(4):
        x = 5 + k * 6
        cv.rect(x, 3, 4, 5, rgb("f2efe6"))
        cv.hline(x + 1, 5, 2, rgb("9a9a9a"))
        cv.px(x + 1, 3, P["red_l"])
    cv.hline(5, 10, 18, rgb("b9c4bd"))
    return Sprite(cv, collide=[".."], layer="Decorations")


def kitchen_trash() -> Sprite:
    cv = Canvas(16, 16)
    shadow(cv, 3, 12, 10, 3)
    outlined_rect(cv, 4, 3, 8, 10, P["green_d"])
    cv.hline(4, 3, 8, P["green_l"])
    return Sprite(cv, collide=["#"], layer="Kitchen")


# --- the map -----------------------------------------------------------------------
class RestaurantMap(Interior):
    floors = FLOORS
    tile_layers = TILE_LAYERS
    object_layers = OBJECT_LAYERS

    def floor_tile(self, ch: str, x: int, y: int) -> Canvas:
        if ch == "k":
            return kitchen_floor(x, y)
        if ch == "d":
            return threshold(x, y) if y == 11 else stone_floor(x, y)
        if ch == "g":
            return gate_floor(x)
        if ch == "w":
            return sidewalk(x)
        return stone_floor(x, y)

    def build_shell(self) -> None:
        for y in range(self.h):
            for x in range(self.w):
                ch = self.ch(x, y)
                if ch in "sd":
                    self.cells["Ground"][(x, y)] = self.ts.gid(Canvas(T, T, P["grout"]))
                    self.cells["StoneFloor"][(x, y)] = self.ts.gid(self.floor_tile(ch, x, y))
                elif ch in self.floors:
                    self.cells["Ground"][(x, y)] = self.ts.gid(self.floor_tile(ch, x, y))
                else:
                    self.solid.add((x, y))
                    tile = {
                        "C": lambda: wall_cap(x, y, self.plan),
                        "K": lambda: kitchen_wall(x),
                        "U": lambda: plaster_wall(x),
                        "B": lambda: brick_wall(x),
                        "F": lambda: front_wall(x),
                    }[ch]()
                    self.cells["Walls"][(x, y)] = self.ts.gid(tile)

    def place(self, sp: Sprite, x: int, y: int) -> None:
        """Like Interior.place, but the rows above the player go to `Overhead`."""
        grid = self.ts.sprite(sp.cv)
        for ty, row in enumerate(grid):
            for tx, gid in enumerate(row):
                c = (x + tx, y + ty)
                layer = "Overhead" if ty < sp.above else sp.layer
                if gid:
                    if c in self.cells[layer]:
                        raise ValueError(f"{layer} already has a tile at {c}")
                    self.cells[layer][c] = gid
                if sp.solid(tx, ty):
                    self.solid.add(c)

    def finalize(self) -> TileMap:
        tm = super().finalize()
        tm.properties = {"title": self.title, "mapId": self.map_id, "defaultSpawn": "entrance"}
        for layer in tm.layers:
            if layer.name == "Overhead":
                layer.properties = {"abovePlayer": True}
        return tm


# --- content placement ------------------------------------------------------------------
# Tables: id -> (cloth, x, y, chairs). Chairs: (dx, dy, facing). Two chairs above (facing
# down) and two below (facing up), except the date table, which has one on each side.
FOUR = [(0, -1, "down"), (1, -1, "down"), (0, 2, "up"), (1, 2, "up")]
TABLES: dict[str, tuple[str, int, int, list[tuple[int, int, str]]]] = {
    "mesa_1": ("orange", 4, 14, FOUR),
    "mesa_2": ("beige", 4, 20, FOUR),
    "mesa_3": ("red", 9, 17, FOUR),
    "mesa_4": ("beige", 19, 14, FOUR),
    "mesa_5": ("orange", 25, 14, FOUR),
    # Luís sits south (facing up), Babi north (facing down): across from each other.
    "mesa_date": ("red", 21, 20, [(0, 2, "up"), (0, -1, "down")]),
}
DATE_TABLE = "mesa_date"

# NPCs: id -> (characterId, where, facing, pose, role, route). `where` is a tile, or a
# (table, chair index) for a seated customer.
NPCS: list[tuple[str, str, object, str, str, str, str]] = [
    ("chef", "peru_chef", (7, 10), "down", "stand", "chef", "cozinha"),
    ("garcom", "peru_waiter", (8, 12), "down", "stand", "waiter", "salao"),
    ("cliente_1", "peru_customer_a", ("mesa_1", 0), "down", "sit", "customer_a", ""),
    ("cliente_2", "peru_customer_b", ("mesa_1", 3), "up", "sit", "customer_b", ""),
    ("cliente_3", "peru_customer_c", ("mesa_4", 1), "down", "sit", "customer_c", ""),
    ("cliente_4", "peru_customer_d", ("mesa_5", 2), "up", "sit", "customer_d", ""),
]

# Routes are axis-aligned (no pathfinding at runtime): (x, y, wait ms, facing while waiting).
ROUTES = {
    # the chef: the pass, the stove, the prep counter, the plating station, and back
    "cozinha": [(7, 10, 3600, "down"), (7, 3, 300, "up"), (17, 3, 4200, "up"), (14, 3, 3000, "up"), (24, 3, 3200, "up"), (7, 3, 300, "left")],
    # the waiter: the pass, the aisle, the middle tables
    "salao": [(8, 12, 3200, "up"), (12, 12, 300, "down"), (12, 18, 2600, "left"), (12, 23, 2200, "down"), (12, 12, 300, "up")],
}

# Babi: where she may be found (configurable in peru/content.ts).
BABI_SPOTS = [
    ("mesa_date", 21, 19, "down", "sit", "peruvian_date_table"),
    ("cardapio", 3, 13, "up", "stand", "restaurant_menu"),
    ("decoracao", 17, 12, "up", "stand", "machu_picchu_painting"),
    ("entrada", 16, 24, "down", "stand", "peruvian_date_table"),
    ("cozinha", 15, 4, "up", "stand", "cooking_station"),  # future: needs the kitchen open
]

# Cooking stations: id -> (x, y, w, h) in tiles (the equipment; Luís stands in front).
STATIONS: dict[str, tuple[int, int, int, int]] = {
    "refrigerator": (2, 2, 1, 1),
    "pantry": (4, 2, 2, 1),
    "vegetable_basket": (6, 2, 1, 1),
    "sink": (10, 2, 2, 1),
    "prep_counter": (13, 2, 3, 1),
    "stove": (17, 2, 2, 1),
    "spice_shelf": (20, 2, 2, 1),
    "mixing_station": (10, 6, 4, 1),
    "plating_station": (23, 2, 3, 1),
    "service_counter": (WINDOW[0], 11, WINDOW[1] - WINDOW[0] + 1, 1),
}

INTERACTIONS: list[tuple[str, str, str, tuple[float, float, float, float], str]] = [
    # id, variant, displayName, (x, y, w, h), fallback dialogue
    ("restaurant_menu", "", "Cardápio", (2, 12, 1, 1), "Um cardápio escrito à mão."),
    ("peruvian_date_table", "", "Mesa especial", (21, 20, 2, 2), "Uma mesa com toalha andina vermelha e flores."),
    ("machu_picchu_painting", "", "Machu Picchu", (16, 10, 3, 2), "Uma paisagem distante."),
    ("vinicunca_painting", "", "Vinicunca", (19, 10, 2, 2), "A montanha colorida."),
    ("city_painting", "", "Panorama", (21, 10, 3, 2), "Uma cidade ao entardecer."),
    ("llama_wall", "", "Lhama", (10, 10, 2, 2), "Uma lhama observa você."),
    ("peruvian_tv", "", "TV", (12, 10, 2, 2), "Uma TV mostrando paisagens."),
    ("andean_textiles", "oeste", "Tecido andino", (3, 10, 2, 2), "Um tecido colorido."),
    ("andean_textiles", "leste", "Tecido andino", (27, 10, 2, 2), "Um tecido colorido."),
    ("bottle_shelf", "", "Prateleira", (1, 10, 2, 2), "Garrafas de todas as cores."),
    ("service_window", "", "Balcão", (WINDOW[0], 11, WINDOW[1] - WINDOW[0] + 1, 1), "O balcão entre a cozinha e o salão."),
    ("kitchen_door", "", "Cozinha", (KITCHEN_DOOR[0], 11, 2, 1), "A porta da cozinha."),
    ("welcome_sign", "", "Placa", (12, 25, 1, 1), "Bienvenidos!"),
    ("chef_recipe_book", "", "Caderno de receitas", (2, 6, 1, 1), "O caderno de receitas do chef."),
]
INTERACTIONS += [("cooking_station", sid, "Estação", rect, "Uma estação da cozinha.") for sid, rect in STATIONS.items()]

AREAS = [
    ("cozinha", "Cozinha", (1, 2, W - 2, 9)),
    ("salao", "Salão", (1, 12, W - 2, 11)),
    ("entrada", "Entrada", (1, 23, W - 2, 4)),
]

LIGHTS: list[tuple[str, float, float]] = [
    ("lantern", 0.75, 15.5),
    ("lantern", 0.75, 21.5),
    ("lantern", 29.25, 15.5),
    ("lantern", 29.25, 21.5),
    ("lantern", 12.5, 25.4),
    ("lantern", 17.5, 25.4),
    ("candle", 22.0, 20.9),
    ("pendant", 5.0, 15.0),
    ("pendant", 5.0, 21.0),
    ("pendant", 10.0, 18.0),
    ("pendant", 20.0, 15.0),
    ("pendant", 26.0, 15.0),
    ("kitchen", 8.0, 4.0),
    ("kitchen", 15.0, 4.0),
    ("kitchen", 23.0, 4.0),
    ("window", 7.5, 10.6),
    ("tv", 13.0, 10.5),
]


def npc_tile(where: object) -> tuple[int, int]:
    if isinstance(where[0], str):  # type: ignore[index]
        tid, k = where  # type: ignore[misc]
        _cloth, x, y, chairs = TABLES[tid]
        dx, dy, _f = chairs[k]
        return x + dx, y + dy
    return where  # type: ignore[return-value]


def build_interior() -> tuple[RestaurantMap, TileMap]:
    it = RestaurantMap(PLAN, tileset="peruvian-restaurant-tiles", map_id=MAP_ID, title="Be More Affection — Restaurante Peruano")
    it.build_shell()

    # --- kitchen (north)
    it.place(fridge(), 2, 1)
    it.place(pantry(), 4, 1)
    it.place(vegetable_crates(), 6, 2)
    it.place(sink(), 10, 2)
    it.place(prep_counter(), 13, 2)
    it.place(stove(), 17, 2)
    it.place(spice_shelf(), 20, 1)
    it.place(side_counter(2, "spices"), 20, 2)
    it.place(plate_rack(), 23, 1)
    it.place(side_counter(3, "plating"), 23, 2)
    it.place(kitchen_trash(), 27, 2)
    it.place(mixing_island(), 10, 6)
    it.place(work_table(), 19, 6)
    it.place(pot_shelf(), 20, 8)
    it.place(sacks(), 27, 7)
    it.place(sacks(), 1, 7)
    it.place(chili_garland(), 8, 1)
    it.place(chili_garland(), 26, 1)
    it.place(orders_board(), 16, 1)
    it.place(recipe_lectern(), 2, 5)
    it.place(service_counter(WINDOW[1] - WINDOW[0] + 1), WINDOW[0], 11)
    it.place(doorway_curtain(), KITCHEN_DOOR[0], 10)

    # --- the north wall of the dining room
    it.place(bottle_shelf(1), 1, 10)
    it.place(textile(1), 3, 10)
    it.place(llama_art(), 10, 10)
    it.place(tv(), 12, 10)
    it.place(framed("machu_picchu", 3), 16, 10)
    it.place(framed("vinicunca", 2), 19, 10)
    it.place(framed("city", 3), 21, 10)
    it.place(wall_fan(), 24, 10)
    it.place(bottle_shelf(2), 25, 10)
    it.place(textile(2), 27, 10)

    # --- tables and chairs
    for tid, (cloth, x, y, chairs) in TABLES.items():
        it.place(dining_table(cloth, len(tid) + x, date=tid == DATE_TABLE), x, y)
        for dx, dy, facing in chairs:
            it.place(folding_chair(facing), x + dx, y + dy)
    it.place(menu_stand(), 2, 11)

    # --- entrance: eave, gate, sign, plants
    for x in range(GATE[0] - 1, GATE[1] + 2):
        it.cells["Overhead"][(x, 25)] = it.ts.gid(eave_tile(x))
    it.place(gate_leaf("left"), GATE[0] - 1, 26)
    it.place(gate_leaf("right"), GATE[1] + 1, 26)
    it.place(welcome_sign(), 12, 25)
    for k, (x, y) in enumerate(((17, 24), (1, 23), (28, 23), (28, 11), (24, 23))):
        it.place(potted_plant(k, tall=k != 4), x, y)

    # --- overhead: beams, hanging plants, lanterns
    beam = it.ts.gid(beam_tile())
    for y in (15, 21):
        for x in range(1, W - 1):
            it.cells["Overhead"][(x, y)] = beam
    hangers = [(x, y, beam_tile()) for x, y in ((8, 15), (23, 15), (2, 21), (15, 21), (27, 21))]
    hangers += [(x, 25, eave_tile(x)) for x in (GATE[0] - 1, GATE[1] + 1)]
    for k, (x, y, base) in enumerate(hangers):
        top, bottom = hanging_plant(base, k)
        it.cells["Overhead"][(x, y)] = it.ts.gid(top)
        it.cells["Overhead"][(x, y + 1)] = it.ts.gid(bottom)
    lantern = it.ts.gid(wall_lantern())
    for x in (0, W - 1):
        for y in (15, 21):
            it.cells["Overhead"][(x, y)] = lantern

    # --- objects ------------------------------------------------------------------------
    for area_id, name, (x, y, w, h) in AREAS:
        it.zone("Areas", name, "location", x, y, w, h, locationId=LOCATION_ID, areaId=area_id, displayName=name, subtitle="Restaurante Peruano")
    for iid, variant, name, (x, y, w, h), dialogue in INTERACTIONS:
        props: dict[str, object] = {"interactionId": iid, "locationId": LOCATION_ID, "displayName": name, "dialogue": dialogue}
        if variant:
            props["variant"] = variant
        it.zone("Interactive", f"{iid}_{variant}" if variant else iid, "interactable", x, y, w, h, **props)
    for sid, (x, y, w, h) in STATIONS.items():
        it.zone("CookingStations", sid, "cooking_station", x, y, w, h, stationId=sid, locationId=LOCATION_ID)

    it.zone("Transitions", "to_overworld", "scene_transition", GATE[0], H - 1, GATE[1] - GATE[0] + 1, 1, locationId=LOCATION_ID, targetScene="overworld", targetSpawn="peruvian_restaurant", enabled=True)
    it.point("Spawns", "entrance", "spawn", 14, 24, locationId=LOCATION_ID, facing="up", default=True)

    for npc_id, character, where, facing, pose, role, route in NPCS:
        x, y = npc_tile(where)
        extra: dict[str, object] = {"onFurniture": True} if pose == "sit" else {}
        if npc_id == "chef":
            extra["enclosed"] = True  # behind the pass, in the kitchen
        it.point("NPCs", npc_id, "npc", x, y, characterId=character, facing=facing, behavior="route" if route else "idle", pose=pose, role=role, route=route, wanderRadius=0, **extra)
    for route_id, points in ROUTES.items():
        for order, (x, y, wait, facing) in enumerate(points):
            it.point("NpcRoutes", f"{route_id}_{order}", "route_point", x, y, routeId=route_id, order=order, waitMs=wait, facing=facing)

    _cloth, x, y, chairs = TABLES[DATE_TABLE]
    for who, (dx, dy, facing) in zip(("luis", "babi"), chairs):
        sid = f"{DATE_TABLE}:{who}"
        it.point("Seats", sid, "seat", x + dx, y + dy, seatId=sid, facing=facing, pose="sit", occupant=who, interactionId="peruvian_date_table")
    for spot_id, x, y, facing, pose, near in BABI_SPOTS:
        it.point("NpcSpots", spot_id, "npc_spot", x, y, spotId=spot_id, characterId="babi", facing=facing, pose=pose, near=near, onFurniture=pose == "sit")

    for k, (kind, x, y) in enumerate(LIGHTS):
        it.objects["Lighting"].append(TiledObject(f"{kind}_{k}", "light", x * T, y * T, point=True, properties={"kind": kind}))
    return it, it.finalize()


__all__ = ["LIGHTS", "MAP_ID", "OBJECT_LAYERS", "STATIONS", "TILE_LAYERS", "build_interior"]
