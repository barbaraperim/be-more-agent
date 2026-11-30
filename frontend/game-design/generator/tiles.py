"""16x16 terrain tiles: grass, blob autotiles (gravel, water, hedge, ...), roads and pavements.

Blob autotiles use an 8-neighbour mask (bit set = neighbour is the same terrain) normalised
to the classic 47 variants, so Tiled's terrain (Wang) brush can paint them.
"""

from __future__ import annotations

import math
import random

from pixel import CLEAR, Canvas, Color, rgb, shade
from tiled_io import TILE, Tileset

# --- palette -------------------------------------------------------------------------
P = {
    "grass": rgb("6db04b"),
    "grass_d": rgb("5a9a40"),
    "grass_dd": rgb("4a8338"),
    "grass_l": rgb("8cc65e"),
    "lawn_a": rgb("74b84f"),
    "lawn_b": rgb("66a845"),
    "gravel": rgb("dcc89a"),
    "gravel_d": rgb("c4ad7c"),
    "gravel_l": rgb("ece0bc"),
    "gravel_rim": rgb("b39b6c"),
    "sand": rgb("e2c68e"),
    "sand_d": rgb("cfae72"),
    "dirt": rgb("b9875a"),
    "dirt_d": rgb("9c6e46"),
    "water": rgb("4f9fd0"),
    "water_d": rgb("3f86bb"),
    "water_l": rgb("9cd3ee"),
    "pool": rgb("4fc3dc"),
    "pool_l": rgb("a5e6f2"),
    "stone": rgb("d6cfbf"),
    "stone_l": rgb("eee8da"),
    "stone_d": rgb("a39a88"),
    "outline": rgb("2e2a33"),
    "hedge": rgb("3f8a46"),
    "hedge_l": rgb("5aa556"),
    "hedge_d": rgb("2f6b38"),
    "hedge_dd": rgb("224f2c"),
    "asphalt": rgb("5d5e66"),
    "asphalt_d": rgb("51525a"),
    "asphalt_l": rgb("6b6c74"),
    "line_y": rgb("efc54a"),
    "line_w": rgb("f2f0ea"),
    "walk": rgb("d4cfc3"),
    "walk_d": rgb("bdb7aa"),
    "walk_l": rgb("e6e2d8"),
    "curb": rgb("8e8a84"),
    "calc_w": rgb("e4ddcc"),
    "calc_b": rgb("6b6670"),
    "terracotta": rgb("c9784f"),
    "terracotta_d": rgb("a95f3d"),
    "terracotta_l": rgb("dc9068"),
    "marble": rgb("e8e2d4"),
    "marble_d": rgb("cdc5b3"),
    "deck": rgb("b88552"),
    "deck_d": rgb("94683d"),
    "soil": rgb("7a5236"),
    "soil_d": rgb("5e3e29"),
    "brick": rgb("b5603e"),
    "patio": rgb("a9a59a"),
    "patio_d": rgb("8f8b81"),
    "patio_l": rgb("bdb9ae"),
    "patio_crack": rgb("6f6b63"),
    "brick_d": rgb("8f452b"),
}

N, NE, E, SE, S, SW, W, NW = 1, 2, 4, 8, 16, 32, 64, 128
DIRS = [(N, 0, -1), (NE, 1, -1), (E, 1, 0), (SE, 1, 1), (S, 0, 1), (SW, -1, 1), (W, -1, 0), (NW, -1, -1)]


def normalize(mask: int) -> int:
    if not (mask & N and mask & E):
        mask &= ~NE
    if not (mask & S and mask & E):
        mask &= ~SE
    if not (mask & S and mask & W):
        mask &= ~SW
    if not (mask & N and mask & W):
        mask &= ~NW
    return mask


ALL_BLOB_MASKS = sorted({normalize(m) for m in range(256)})
assert len(ALL_BLOB_MASKS) == 47


def wangid(mask: int) -> list[int]:
    return [1 if mask & bit else 0 for bit in (N, NE, E, SE, S, SW, W, NW)]


def edge_distance(mask: int, x: int, y: int) -> int:
    """Pixel distance to the nearest 'outside' region for a blob tile (99 = interior)."""
    d = 99
    last = TILE - 1
    if not mask & N:
        d = min(d, y)
    if not mask & S:
        d = min(d, last - y)
    if not mask & W:
        d = min(d, x)
    if not mask & E:
        d = min(d, last - x)
    if mask & N and mask & E and not mask & NE:
        d = min(d, max(y, last - x))
    if mask & N and mask & W and not mask & NW:
        d = min(d, max(y, x))
    if mask & S and mask & E and not mask & SE:
        d = min(d, max(last - y, last - x))
    if mask & S and mask & W and not mask & SW:
        d = min(d, max(last - y, x))
    return d


def outer_cut(mask: int, x: int, y: int, r: int) -> bool:
    """Round off convex corners: True if the pixel should be transparent."""
    last = TILE - 1
    if not mask & N and not mask & W and x + y < r:
        return True
    if not mask & N and not mask & E and (last - x) + y < r:
        return True
    if not mask & S and not mask & W and x + (last - y) < r:
        return True
    if not mask & S and not mask & E and (last - x) + (last - y) < r:
        return True
    return False


# Python's hash() is salted per process; use FNV-1a so output is reproducible.
def _stable(*key: object) -> random.Random:
    s = "|".join(map(str, key))
    h = 2166136261
    for ch in s.encode():
        h = ((h ^ ch) * 16777619) & 0xFFFFFFFF
    return random.Random(h)


# --- ground --------------------------------------------------------------------------
def grass(variant: int) -> Canvas:
    cv = Canvas(TILE, TILE, P["grass"])
    rng = _stable("grass", variant)
    cv.speckle(rng, 0, 0, TILE, TILE, [P["grass_d"]], 6)
    cv.speckle(rng, 0, 0, TILE, TILE, [P["grass_l"]], 3)
    if variant == 3:  # tufts
        for tx, ty in ((3, 5), (10, 11)):
            cv.px(tx, ty, P["grass_dd"])
            cv.px(tx + 2, ty, P["grass_dd"])
            cv.px(tx + 1, ty + 1, P["grass_dd"])
            cv.px(tx + 1, ty - 1, P["grass_l"])
    elif variant in (4, 5):  # tiny wild flowers
        petal = rgb("f7f3e8") if variant == 4 else rgb("f6d44c")
        for fx, fy in ((4, 4), (11, 9), (6, 12)):
            for dx, dy in ((0, -1), (-1, 0), (1, 0), (0, 1)):
                cv.px(fx + dx, fy + dy, petal)
            cv.px(fx, fy, rgb("e58a3a"))
    return cv


def lawn(stripe: int) -> Canvas:
    """Manicured Italian lawn with mowing stripes (alternate every 2 tiles)."""
    base = P["lawn_a"] if stripe == 0 else P["lawn_b"]
    cv = Canvas(TILE, TILE, base)
    rng = _stable("lawn", stripe)
    cv.speckle(rng, 0, 0, TILE, TILE, [shade(base, 0.93)], 5)
    return cv


# --- blob terrains -----------------------------------------------------------------
def blob(kind: str, mask: int, variant: int = 0) -> Canvas:
    painter = BLOB_PAINTERS[kind]
    return painter(mask, variant)


def _gravel(mask: int, variant: int) -> Canvas:
    cv = Canvas(TILE, TILE)
    rng = _stable("gravel", mask, variant)
    for y in range(TILE):
        for x in range(TILE):
            if outer_cut(mask, x, y, 3):
                continue
            d = edge_distance(mask, x, y)
            if d == 0:
                if rng.random() < 0.35:
                    continue
                cv.px(x, y, P["gravel_rim"])
            elif d == 1:
                cv.px(x, y, P["gravel_d"] if rng.random() < 0.6 else P["gravel_rim"])
            else:
                r = rng.random()
                c = P["gravel"]
                if r < 0.10:
                    c = P["gravel_d"]
                elif r < 0.16:
                    c = P["gravel_l"]
                cv.px(x, y, c)
    return cv


def _sand(mask: int, variant: int) -> Canvas:
    cv = Canvas(TILE, TILE)
    rng = _stable("sand", mask, variant)
    for y in range(TILE):
        for x in range(TILE):
            if outer_cut(mask, x, y, 4):
                continue
            d = edge_distance(mask, x, y)
            if d == 0 and rng.random() < 0.5:
                continue
            c = P["sand_d"] if d <= 1 else P["sand"]
            if d > 1 and rng.random() < 0.07:
                c = P["sand_d"]
            cv.px(x, y, c)
    # hoof / rake marks for the Piazza di Siena arena
    if mask == 255 and variant == 1:
        for x in range(2, 14, 3):
            cv.px(x, 7, P["sand_d"])
            cv.px(x + 1, 7, P["sand_d"])
    return cv


def _dirt(mask: int, variant: int) -> Canvas:
    cv = Canvas(TILE, TILE)
    rng = _stable("dirt", mask, variant)
    for y in range(TILE):
        for x in range(TILE):
            if outer_cut(mask, x, y, 3):
                continue
            d = edge_distance(mask, x, y)
            if d == 0 and rng.random() < 0.45:
                continue
            c = P["dirt_d"] if d == 0 or rng.random() < 0.12 else P["dirt"]
            cv.px(x, y, c)
    return cv


def _water(mask: int, variant: int) -> Canvas:
    cv = Canvas(TILE, TILE)
    rng = _stable("water", mask, variant)
    for y in range(TILE):
        for x in range(TILE):
            if outer_cut(mask, x, y, 4):
                continue
            d = edge_distance(mask, x, y)
            if d == 0:
                c = P["stone_d"]
            elif d == 1:
                c = P["stone_l"] if (x + y) % 5 else P["stone_d"]
            elif d == 2:
                c = P["stone"]
            elif d == 3:
                c = shade(P["water_d"], 0.8)
            elif d == 4:
                c = P["water_d"]
            else:
                c = P["water"]
            cv.px(x, y, c)
    # little wave glints on open water
    if edge_distance(mask, 8, 8) > 6:
        for _ in range(2):
            wx, wy = rng.randrange(3, 11), rng.randrange(4, 13)
            if edge_distance(mask, wx, wy) > 5 and edge_distance(mask, wx + 3, wy) > 5:
                cv.hline(wx, wy, 3, P["water_l"])
                cv.px(wx + 1, wy - 1, P["water_l"])
    return cv


def _pool(mask: int, variant: int) -> Canvas:
    cv = Canvas(TILE, TILE)
    for y in range(TILE):
        for x in range(TILE):
            d = edge_distance(mask, x, y)
            if d <= 1:
                c = P["line_w"] if d == 0 else rgb("dfe9ea")
            elif d == 2:
                c = rgb("2f9cb8")
            else:
                c = P["pool"]
                if x % 8 == 0 or y % 8 == 0:
                    c = rgb("63cbe0")
            cv.px(x, y, c)
    if variant == 1 and edge_distance(mask, 8, 8) > 4:
        cv.hline(4, 6, 4, P["pool_l"])
        cv.hline(9, 11, 3, P["pool_l"])
    return cv


def _hedge(mask: int, variant: int) -> Canvas:
    cv = Canvas(TILE, TILE)
    rng = _stable("hedge", mask, variant)
    face = not mask & S
    last = TILE - 1
    for y in range(TILE):
        for x in range(TILE):
            if outer_cut(mask, x, y, 3):
                continue
            d = edge_distance(mask, x, y)
            if d == 0:
                c = P["hedge_dd"]
            elif face and last - y <= 4:
                # front face of the clipped hedge
                c = P["hedge_d"] if (x + y) % 4 else P["hedge_dd"]
                if last - y == 4:
                    c = P["hedge_dd"]
            elif d == 1:
                c = P["hedge_l"]
            else:
                r = rng.random()
                c = P["hedge"]
                if r < 0.18:
                    c = P["hedge_d"]
                elif r < 0.30:
                    c = P["hedge_l"]
            cv.px(x, y, c)
    return cv


def _flowerbed(mask: int, variant: int) -> Canvas:
    flower = [rgb("e8486b"), rgb("f6d44c"), rgb("f49ac2"), rgb("9b6fd6"), rgb("f7f3e8")][variant]
    cv = Canvas(TILE, TILE)
    rng = _stable("flowerbed", mask, variant)
    for y in range(TILE):
        for x in range(TILE):
            if outer_cut(mask, x, y, 2):
                continue
            d = edge_distance(mask, x, y)
            if d == 0:
                c = P["brick_d"]
            elif d == 1:
                c = P["brick"]
            else:
                c = P["soil"] if rng.random() < 0.8 else P["soil_d"]
            cv.px(x, y, c)
    # foliage + blossoms on a loose grid
    for fy in range(3, 15, 4):
        for fx in range(3 + (fy // 4 % 2) * 2, 15, 4):
            if edge_distance(mask, fx, fy) < 3:
                continue
            cv.px(fx, fy + 1, P["hedge"])
            cv.px(fx - 1, fy + 1, P["hedge_d"])
            cv.px(fx + 1, fy + 1, P["hedge_d"])
            for dx, dy in ((0, -1), (-1, 0), (1, 0)):
                cv.px(fx + dx, fy + dy, flower)
            cv.px(fx, fy, shade(flower, 0.75) if variant != 4 else rgb("f6d44c"))
    return cv


def _paving(mask: int, variant: int, base: Color, joint: Color, light: Color, cell: int) -> Canvas:
    cv = Canvas(TILE, TILE)
    for y in range(TILE):
        for x in range(TILE):
            d = edge_distance(mask, x, y)
            if d == 0:
                c = shade(joint, 0.85)
            elif x % cell == 0 or y % cell == 0:
                c = joint
            elif x % cell == 1 and y % cell == 1:
                c = light
            else:
                c = base
            cv.px(x, y, c)
    return cv


def _terracotta(mask: int, variant: int) -> Canvas:
    return _paving(mask, variant, P["terracotta"], P["terracotta_d"], P["terracotta_l"], 8)


def _marble(mask: int, variant: int) -> Canvas:
    cv = _paving(mask, variant, P["marble"], P["marble_d"], P["stone_l"], 8)
    if variant == 1:  # inlaid diamond for piazzas
        for i in range(4):
            cv.px(8 + i, 4 + i, P["stone_d"])
            cv.px(8 - i, 4 + i, P["stone_d"])
            cv.px(8 + i, 12 - i, P["stone_d"])
            cv.px(8 - i, 12 - i, P["stone_d"])
    return cv


def _deck(mask: int, variant: int) -> Canvas:
    cv = Canvas(TILE, TILE)
    for y in range(TILE):
        for x in range(TILE):
            d = edge_distance(mask, x, y)
            c = P["deck_d"] if d == 0 or y % 4 == 3 else P["deck"]
            if y % 4 == 1 and (x + (y // 4) * 5) % 16 == 0:
                c = P["deck_d"]
            cv.px(x, y, c)
    return cv


def _patio(mask: int, variant: int) -> Canvas:
    """Old, uneven poured concrete (UBA Taverna's courtyard): irregular slabs, cracks, stains.
    The edge crumbles into the grass instead of having a clean border."""
    cv = Canvas(TILE, TILE)
    rng = _stable("patio", mask, variant)
    for y in range(TILE):
        for x in range(TILE):
            if outer_cut(mask, x, y, 4):
                continue
            d = edge_distance(mask, x, y)
            if d == 0 and rng.random() < 0.55:
                continue
            r = rng.random()
            c = P["patio_d"] if d <= 1 else P["patio"]
            if d > 1 and r < 0.09:
                c = P["patio_d"]
            elif d > 1 and r < 0.15:
                c = P["patio_l"]
            cv.px(x, y, c)
    # an irregular crack or a slab joint, different per variant
    if variant % 4 == 1:
        x, y = rng.randrange(2, 6), rng.randrange(3, 13)
        for _ in range(9):
            if 0 <= x < TILE and 0 <= y < TILE and cv.get(x, y)[3]:
                cv.px(x, y, P["patio_crack"])
            x += 1
            y += rng.choice((-1, 0, 0, 1))
    elif variant % 4 == 2:
        jx = rng.randrange(4, 12)
        for y in range(TILE):
            if cv.get(jx, y)[3]:
                cv.px(jx, y, P["patio_d"])
    elif variant % 4 == 3:  # an old stain
        cx, cy = rng.randrange(4, 12), rng.randrange(4, 12)
        for dy in range(-2, 3):
            for dx in range(-3, 4):
                if dx * dx / 9 + dy * dy / 4 <= 1 and cv.get(cx + dx, cy + dy)[3]:
                    cv.px(cx + dx, cy + dy, shade(P["patio"], 0.88))
    return cv


def _concrete(mask: int, variant: int) -> Canvas:
    return _paving(mask, variant, P["walk"], P["walk_d"], P["walk_l"], 16)


BLOB_PAINTERS = {
    "gravel": _gravel,
    "sand": _sand,
    "dirt": _dirt,
    "water": _water,
    "pool": _pool,
    "hedge": _hedge,
    "flowerbed": _flowerbed,
    "terracotta": _terracotta,
    "marble": _marble,
    "deck": _deck,
    "concrete": _concrete,
    "patio": _patio,
}

# terrains that get every variant + a Tiled terrain (Wang) set for painting by hand
WANG_TERRAINS = {
    "gravel": "#dcc89a",
    "water": "#4f9fd0",
    "hedge": "#3f8a46",
    "sand": "#e2c68e",
}


def register_wangsets(ts: Tileset) -> None:
    for kind, color in WANG_TERRAINS.items():
        tiles = {}
        for mask in ALL_BLOB_MASKS:
            tid = ts.add(blob(kind, mask))
            tiles[tid] = wangid(mask)
        icon = ts.add(blob(kind, 255))
        ts.wangsets.append({"name": kind.capitalize(), "color": color, "icon": icon, "tiles": tiles})


# --- roads ---------------------------------------------------------------------------
def asphalt(variant: int) -> Canvas:
    cv = Canvas(TILE, TILE, P["asphalt"])
    rng = _stable("asphalt", variant)
    cv.speckle(rng, 0, 0, TILE, TILE, [P["asphalt_d"]], 10)
    cv.speckle(rng, 0, 0, TILE, TILE, [P["asphalt_l"]], 6)
    return cv


def asphalt_line(kind: str) -> Canvas:
    """Dashed yellow centre line straddling two lanes. kind: n|s (horizontal road), w|e."""
    cv = asphalt(0)
    for i in range(10):
        if kind == "n":
            cv.px(3 + i, TILE - 1, P["line_y"])
        elif kind == "s":
            cv.px(3 + i, 0, P["line_y"])
        elif kind == "w":
            cv.px(TILE - 1, 3 + i, P["line_y"])
        elif kind == "e":
            cv.px(0, 3 + i, P["line_y"])
    return cv


def crosswalk(orient: str, half: int) -> Canvas:
    """Zebra crossing. orient 'h': on a horizontal road (bars horizontal); 'v': vertical road."""
    cv = asphalt(1)
    for a in range(TILE):
        for b in range(TILE):
            stripe = (b % 6) < 3
            inner = (a >= 2) if half == 0 else (a <= TILE - 3)
            if stripe and inner:
                if orient == "h":
                    cv.px(a, b, P["line_w"])
                else:
                    cv.px(b, a, P["line_w"])
    return cv


def sidewalk(curb: int, border: int) -> Canvas:
    """Concrete slabs. `curb`: 4-bit N/E/S/W sides facing asphalt; `border`: sides facing soft ground."""
    cv = Canvas(TILE, TILE, P["walk"])
    for i in range(TILE):
        cv.px(i, 7, P["walk_d"])
        cv.px(7, i, P["walk_d"])
        cv.px(i, 15, P["walk_d"])
        cv.px(15, i, P["walk_d"])
    cv.px(1, 1, P["walk_l"])
    cv.px(9, 9, P["walk_l"])
    sides = {N: ("h", 0, 1), S: ("h", 15, -1), W: ("v", 0, 1), E: ("v", 15, -1)}
    for bit, (axis, pos, inward) in sides.items():
        if curb & bit:
            for k, col in enumerate((P["curb"], P["walk_l"], P["walk_l"])):
                if axis == "h":
                    cv.hline(0, pos + k * inward, TILE, col)
                else:
                    cv.vline(pos + k * inward, 0, TILE, col)
        elif border & bit:
            if axis == "h":
                cv.hline(0, pos, TILE, P["walk_d"])
            else:
                cv.vline(pos, 0, TILE, P["walk_d"])
    return cv


def calcada(px: int, py: int) -> Canvas:
    """Portuguese-style wave mosaic (calçadão), softened for readability.

    px, py = tile position modulo CALCADA_PERIOD so the waves continue across tiles.
    """
    cv = Canvas(TILE, TILE)
    period_x = 4 * TILE
    dark, light = P["calc_b"], P["calc_w"]
    for y in range(TILE):
        for x in range(TILE):
            wx = px * TILE + x
            wy = py * TILE + y
            phase = math.sin(wx / period_x * 2 * math.pi) * 4
            band = (wy + phase) % 24
            c = dark if band < 4 else light
            if c == light and (x * 7 + y * 3) % 13 == 0:
                c = shade(light, 0.94)
            cv.px(x, y, c)
    return cv


CALCADA_PERIOD = (4, 3)  # tiles (x, y): 64 px sine period, 24 px band period -> 48 px


def collision_tile() -> Canvas:
    cv = Canvas(TILE, TILE, rgb("ff3050", 110))
    cv.frame(0, 0, TILE, TILE, rgb("ff3050", 220))
    for i in range(TILE):
        cv.px(i, i, rgb("ffffff", 160))
        cv.px(TILE - 1 - i, i, rgb("ffffff", 160))
    return cv


__all__ = [
    "ALL_BLOB_MASKS",
    "CALCADA_PERIOD",
    "CLEAR",
    "DIRS",
    "P",
    "asphalt",
    "asphalt_line",
    "blob",
    "calcada",
    "collision_tile",
    "crosswalk",
    "grass",
    "lawn",
    "normalize",
    "register_wangsets",
    "sidewalk",
]
