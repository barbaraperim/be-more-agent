"""Biblioteca dos Conhecimentos Proibidos (`unesp_library_dungeon`): tiles and the Tiled map.

The ordinary library reinterpreted as a surreal labyrinth under the archive. Dark stone,
ancient shelves, green flames, cobwebs, broken statues, oversized books, glowing
inscriptions and a few carvings of the horned skull-sorcerer from the 40s mural (the game's
own design). Mysterious and a little unsettling, never graphic. Dark green, black, purple,
grey and muted gold.

Rooms (following the owner's flow sketch: entrance -> mysterious shelf -> labyrinth / puzzle
room -> forbidden archive -> the chamber -> the lost recipe):

    entrada          the stairs back up to the archive (return), the first green flames
    labirinto        a maze of ancient shelves (west)
    enigmas          the puzzle chamber: symbol pedestals, floor switches, book slots (east)
    arquivo_proibido the forbidden archive: keys, inscriptions, giant books (centre)
    camara           the future boss chamber (south), behind a locked gate
    tesouro          the locked treasure room with the lost-recipe chest and the exit portal

Nothing here is playable yet beyond walking: puzzles, enemies, keys, gates and the recipe page
are configurable Tiled objects (PuzzleObjects, EnemySpawns, Collectibles, LockedDoors) for
the future dungeon logic. Gates are runtime blockers (like the restaurant's kitchen rope), so
the static map stays fully connected and validates.
"""

from __future__ import annotations

import math
import random

from interior import Interior, outlined_rect, shadow
from pixel import Canvas, Color, rgb, shade
from sprites import OUT, Sprite
from tiled_io import TILE, TiledObject, TileMap

MAP_ID = "unesp_library_dungeon"
LOCATION_ID = "unesp_library_dungeon"
T = TILE
W, H = 44, 40

TILE_LAYERS = ["Ground", "Walls", "Furniture", "Bookshelves", "Decorations", "Overhead", "Collisions"]
OBJECT_LAYERS = [
    "Areas",
    "Interactive",
    "Entrances",
    "Transitions",
    "Spawns",
    "PuzzleObjects",
    "EnemySpawns",
    "Collectibles",
    "LockedDoors",
    "Lighting",
    "Ambient",
]

P = {
    "stone": rgb("3a3d42"),
    "stone_d": rgb("2c2e33"),
    "stone_l": rgb("4a4e54"),
    "grout": rgb("202226"),
    "cap": rgb("1c1d21"),
    "cap_l": rgb("2a2c31"),
    "brick": rgb("34363c"),
    "brick_d": rgb("26282c"),
    "moss": rgb("2f4a36"),
    "moss_l": rgb("3f6b48"),
    "glow": rgb("8de08a"),
    "glow_l": rgb("d4ffc8"),
    "purple": rgb("4a3a66"),
    "purple_d": rgb("2e2442"),
    "purple_l": rgb("6a5a8a"),
    "gold": rgb("b8984a"),
    "gold_d": rgb("8a7034"),
    "wood": rgb("4a3628"),
    "wood_d": rgb("33251b"),
    "wood_l": rgb("5c4432"),
    "paper": rgb("d8ccb0"),
    "paper_d": rgb("b8aa8a"),
    "bone": rgb("cfcbb8"),
    "bone_d": rgb("a09c88"),
    "iron": rgb("1e1f24"),
    "iron_l": rgb("4a4c55"),
}
OLD_BOOKS = [rgb(c) for c in ("4a2a3a", "2e3a4a", "3a4a32", "5a4a2a", "4a3a66", "2a2a2e", "6a5a3a")]

# --- the plan ---------------------------------------------------------------------------
#   X solid rock / wall   s stone floor   c purple carpet runner   p portal / stairs tile
ROOMS: dict[str, tuple[str, tuple[int, int, int, int]]] = {
    "entrada": ("Câmara de entrada", (17, 2, 10, 6)),
    "labirinto": ("Labirinto de estantes", (1, 12, 18, 12)),
    "enigmas": ("Sala de enigmas", (25, 12, 18, 12)),
    "arquivo_proibido": ("Arquivo proibido", (8, 27, 28, 5)),
    "camara": ("Câmara do Lich", (14, 35, 16, 4)),
    "tesouro": ("Sala do tesouro", (33, 35, 7, 4)),
    # O Significado Perdido (unesp/meaning.ts): a narrow gallery in the rock between the
    # labyrinth and the puzzle chamber, reached from the archive. Its sealed passage opens
    # north onto the crossing once the riddle is solved (a way back to the entrance).
    "significado": ("Galeria dos significados", (20, 12, 4, 12)),
}
CORRIDORS = [
    (21, 8, 2, 2),  # entrance -> crossing
    (9, 9, 26, 2),  # the crossing
    (9, 11, 2, 1),  # crossing -> labyrinth
    (33, 11, 2, 1),  # crossing -> puzzle chamber
    (9, 24, 2, 3),  # labyrinth -> archive
    (33, 24, 2, 3),  # puzzle chamber -> archive
    (21, 32, 2, 3),  # archive -> chamber
    (30, 36, 3, 2),  # chamber -> treasure room
    (21, 11, 2, 1),  # crossing -> gallery (the sealed passage)
    (21, 24, 2, 3),  # gallery -> archive
]
GATES = {
    # door id -> (x, y, w, h, requires, room behind it)
    "gate_labirinto": (9, 25, 2, 1, "key:chave_arquivo", "arquivo_proibido"),
    "gate_enigmas": (33, 25, 2, 1, "puzzle:simbolos", "arquivo_proibido"),
    "gate_camara": (21, 33, 2, 1, "key:chave_camara", "camara"),
    "gate_tesouro": (31, 36, 1, 2, "flag:dungeon.bossDefeated", "tesouro"),
    # Drawn by the scene as a stone seal, not bars (LibraryDungeonScene, unesp/meaning.ts).
    "gate_significado": (21, 11, 2, 1, "puzzle:significado_perdido", "significado"),
}
STAIRS = (21, 2)  # 2 tiles: the way back up to the archive
PORTAL = (38, 37)  # the future exit portal in the treasure room


def make_plan() -> list[str]:
    grid = [["X"] * W for _ in range(H)]

    def fill(ch: str, x: int, y: int, w: int, h: int) -> None:
        for yy in range(y, y + h):
            for xx in range(x, x + w):
                grid[yy][xx] = ch

    for _name, (x, y, w, h) in ROOMS.values():
        fill("s", x, y, w, h)
    for x, y, w, h in CORRIDORS:
        fill("s", x, y, w, h)
    fill("c", 10, 29, 24, 1)  # the archive's carpet runner
    fill("c", 21, 30, 2, 2)
    fill("c", 21, 32, 2, 3)
    fill("c", 16, 36, 12, 1)
    fill("c", 21, 16, 2, 13)  # the gallery's runner, down to the archive's
    fill("p", STAIRS[0], STAIRS[1], 2, 1)
    return ["".join(row) for row in grid]


PLAN = make_plan()
FLOORS = set("scp")


def _rng(*key: object) -> random.Random:
    return random.Random("/".join(map(str, key)))


# --- tiles --------------------------------------------------------------------------------
def stone_floor(x: int, y: int) -> Canvas:
    """Dark flagstones, a crack or a tuft of moss here and there."""
    cv = Canvas(T, T, P["stone"])
    off = 8 if y % 2 else 0
    cv.hline(0, 0, T, P["grout"])
    cv.vline(off, 0, T, P["grout"])
    rng = _rng("dfloor", x % 5, y % 4)
    cv.speckle(rng, 1, 1, T - 2, T - 2, [P["stone_d"], P["stone_l"]], 8)
    if rng.random() < 0.25:
        cx, cy = rng.randrange(3, 12), rng.randrange(3, 12)
        for k in range(4):
            cv.px(cx + k, cy + (k % 2), P["grout"])
    if rng.random() < 0.15:
        cv.rect(rng.randrange(1, 12), rng.randrange(1, 12), 3, 2, P["moss"])
    return cv


def carpet(x: int, y: int) -> Canvas:
    cv = Canvas(T, T, P["purple"])
    cv.speckle(_rng("dcarpet", x % 3, y % 3), 0, 0, T, T, [P["purple_d"], P["purple_l"]], 10)
    horiz = PLAN[y][x - 1] == "c" or PLAN[y][(x + 1) % W] == "c"
    if horiz and PLAN[y - 1][x] != "c":
        cv.hline(0, 1, T, P["gold_d"])
    if horiz and PLAN[(y + 1) % H][x] != "c":
        cv.hline(0, T - 2, T, P["gold_d"])
    return cv


def stairs() -> Canvas:
    """Stone steps going up (back to the library's archive)."""
    cv = Canvas(T, T, P["stone_d"])
    for k in range(4):
        y = k * 4
        cv.rect(0, y, T, 3, shade(P["stone_l"], 1 - k * 0.08))
        cv.hline(0, y + 3, T, P["grout"])
    return cv


def wall_cap(x: int, y: int) -> Canvas:
    cv = Canvas(T, T, P["cap"])
    for side, (dx, dy) in (("l", (-1, 0)), ("r", (1, 0)), ("u", (0, -1)), ("d", (0, 1))):
        n = PLAN[y + dy][x + dx] if 0 <= y + dy < H and 0 <= x + dx < W else "X"
        if n not in FLOORS:
            continue
        if side == "l":
            cv.vline(0, 0, T, P["cap_l"])
        elif side == "r":
            cv.vline(T - 1, 0, T, P["cap_l"])
        elif side == "u":
            cv.hline(0, 0, T, P["cap_l"])
        else:
            cv.rect(0, T - 2, T, 2, P["brick_d"])
    return cv


def wall_face(x: int, y: int) -> Canvas:
    """Old stone bricks; some faces are built-in shelves of crumbling books."""
    rng = _rng("dwall", x, y)
    if rng.random() < 0.45:
        cv = Canvas(T, T, P["wood_d"])
        for yy in (1, 8):
            xx = 1
            while xx < T - 1:
                bw = rng.choice([1, 2, 2, 3])
                cv.rect(xx, yy, min(bw, T - 1 - xx), 6, rng.choice(OLD_BOOKS))
                xx += bw
            cv.hline(0, yy + 6, T, P["wood_l"])
        if rng.random() < 0.3:
            cv.line(0, 0, 6, 6, (210, 210, 220, 120))
        return cv
    cv = Canvas(T, T, P["brick"])
    for row in range(4):
        y0 = row * 4
        off = 0 if row % 2 == 0 else 4
        cv.hline(0, y0 + 3, T, P["brick_d"])
        for bx in range(off, T, 8):
            cv.vline(bx, y0, 3, P["brick_d"])
    if rng.random() < 0.35:
        cv.rect(rng.randrange(0, 10), 12, 6, 4, P["moss"])
    return cv


# --- props --------------------------------------------------------------------------------
def ancient_shelf(tw: int, seed: int) -> Sprite:
    """A tall, leaning shelf of ancient books (the labyrinth's walls)."""
    w, h = tw * T, 2 * T
    cv = Canvas(w, h)
    rng = _rng("ashelf", tw, seed)
    shadow(cv, 2, h - 5, w - 4, 5)
    cv.rect(1, 1, w - 2, h - 3, OUT)
    cv.rect(2, 2, w - 4, h - 5, P["wood_d"])
    for y in (4, 12, 20):
        xx = 3
        while xx < w - 3:
            bw = rng.choice([1, 2, 2, 3])
            bh = 7 - rng.randrange(0, 3)
            cv.rect(xx, y + 7 - bh, min(bw, w - 3 - xx), bh, rng.choice(OLD_BOOKS))
            xx += bw + (1 if rng.random() < 0.1 else 0)
        cv.hline(2, y + 7, w - 4, P["wood_l"])
    for _ in range(tw):  # cobwebs and a glowing title or two
        cv.px(rng.randrange(4, w - 4), rng.randrange(5, 26), P["glow"])
    cv.line(2, 2, 7, 7, (210, 210, 220, 120))
    return Sprite(cv, above=1, layer="Bookshelves")


def brazier() -> Sprite:
    """An iron brazier; its green flame is animated at runtime (Lighting: green_flame)."""
    cv = Canvas(T, 2 * T)
    shadow(cv, 3, 28, 10, 4)
    cv.rect(7, 16, 2, 12, P["iron_l"])
    cv.rect(4, 26, 8, 2, P["iron"])
    cv.rect(2, 12, 12, 5, OUT)
    cv.rect(3, 13, 10, 3, P["iron_l"])
    cv.hline(3, 12, 10, P["moss_l"])
    return Sprite(cv, above=1, layer="Furniture")


def broken_statue(seed: int) -> Sprite:
    """A scholar's statue missing its head (or an arm), on a cracked plinth."""
    w, h = T, 2 * T
    cv = Canvas(w, h)
    rng = _rng("statue", seed)
    shadow(cv, 2, 28, 12, 4)
    outlined_rect(cv, 2, 22, 12, 7, P["stone_l"], shade(P["stone_l"], 1.2))
    cv.rect(5, 8, 6, 14, OUT)
    cv.rect(6, 9, 4, 13, rgb("7a7e86"))
    if seed % 2 == 0:
        cv.ellipse(5, 3, 6, 6, OUT)
        cv.ellipse(6, 4, 4, 4, rgb("8a8e96"))
    else:
        cv.rect(10, 10, 3, 6, rgb("7a7e86"))  # an arm holding a book
        cv.rect(11, 14, 4, 3, P["purple"])
    for _ in range(3):
        cv.px(rng.randrange(6, 10), rng.randrange(10, 20), OUT)
    cv.rect(1, 29, 4, 2, rgb("6a6e76"))  # a fallen piece
    return Sprite(cv, above=1, layer="Furniture")


def giant_book(open_: bool = True) -> Sprite:
    """An oversized academic book lying on the floor (2x2)."""
    w, h = 2 * T, 2 * T
    cv = Canvas(w, h)
    shadow(cv, 2, h - 6, w - 4, 6)
    if open_:
        outlined_rect(cv, 1, 6, w - 2, 20, P["purple_d"])
        cv.rect(3, 7, 12, 17, P["paper"])
        cv.rect(17, 7, 12, 17, P["paper_d"])
        for y in range(10, 22, 3):
            cv.hline(5, y, 8, rgb("6a5a3a"))
            cv.hline(19, y, 8, rgb("6a5a3a"))
        cv.px(9, 15, P["glow"])
    else:
        outlined_rect(cv, 2, 8, w - 4, 18, P["moss"])
        cv.rect(3, 22, w - 6, 3, P["paper"])
        cv.rect(12, 12, 8, 6, P["gold_d"])
    return Sprite(cv, above=0, layer="Furniture")


def manuscripts() -> Sprite:
    cv = Canvas(T, T)
    rng = _rng("manuscripts")
    for k in range(4):
        x, y = rng.randrange(1, 7), 9 - k * 2
        cv.rect(x, y, 9, 4, OUT)
        cv.rect(x + 1, y + 1, 7, 2, P["paper"] if k % 2 else P["paper_d"])
    return Sprite(cv, above=0, layer="Decorations")


def pedestal(lit: bool) -> Sprite:
    """A symbol pedestal for the puzzle chamber (an unlit rune: the future puzzle lights it)."""
    cv = Canvas(T, 2 * T)
    shadow(cv, 3, 28, 10, 4)
    outlined_rect(cv, 3, 14, 10, 14, P["stone_l"], shade(P["stone_l"], 1.2))
    outlined_rect(cv, 2, 10, 12, 5, P["stone"], P["stone_l"])
    col = P["glow"] if lit else P["moss_l"]
    cv.vline(8, 17, 7, col)
    cv.line(5, 22, 8, 18, col)
    cv.line(11, 22, 8, 18, col)
    return Sprite(cv, above=1, layer="Furniture")


def meaning_lectern() -> Sprite:
    """The gallery's stone pedestal for the old librarian's book (the book itself, open, is
    drawn by the scene: it changes as the riddle is solved)."""
    cv = Canvas(T, 2 * T)
    shadow(cv, 3, 28, 10, 4)
    outlined_rect(cv, 4, 15, 8, 13, P["stone_l"], shade(P["stone_l"], 1.2))
    outlined_rect(cv, 1, 10, 14, 6, P["stone"], P["stone_l"])
    cv.hline(5, 21, 6, P["moss_l"])
    return Sprite(cv, above=1, layer="Furniture")


def object_plinth(kind: str) -> Sprite:
    """A small plinth with one of the riddle's objects on it: a key, a photograph, a record."""
    cv = Canvas(T, 2 * T)
    shadow(cv, 4, 28, 8, 4)
    outlined_rect(cv, 4, 17, 8, 11, P["stone_l"], shade(P["stone_l"], 1.2))
    outlined_rect(cv, 3, 14, 10, 4, P["stone"], P["stone_l"])
    if kind == "chave":
        cv.ellipse(4, 8, 4, 4, P["gold"])
        cv.px(5, 9, P["stone_d"])
        cv.hline(8, 10, 5, P["gold"])
        cv.vline(11, 11, 2, P["gold"])
    elif kind == "fotografia":
        cv.rect(4, 6, 8, 8, OUT)
        cv.rect(5, 7, 6, 6, P["paper"])
        cv.rect(6, 8, 4, 3, rgb("8a9aa8"))
        cv.rect(6, 10, 4, 2, rgb("6a7a5a"))
    else:  # disco
        cv.ellipse(3, 6, 10, 9, OUT)
        cv.ellipse(4, 7, 8, 7, rgb("2a2a2e"))
        cv.ellipse(7, 9, 3, 3, rgb("a23b3b"))
    return Sprite(cv, above=1, layer="Furniture")


def floor_switch() -> Canvas:
    """A pressure plate set into the floor (Decorations, walkable)."""
    cv = Canvas(T, T)
    cv.rect(2, 2, 12, 12, P["iron"])
    cv.rect(3, 3, 10, 10, P["gold_d"])
    cv.rect(5, 5, 6, 6, P["gold"])
    cv.px(8, 8, P["moss_l"])
    return cv


def book_slots() -> Sprite:
    """A long reading desk with five empty slots (arrange the books in the right order)."""
    w, h = 3 * T, 2 * T
    cv = Canvas(w, h)
    shadow(cv, 2, h - 5, w - 4, 5)
    outlined_rect(cv, 1, 8, w - 2, 14, P["wood"], P["wood_l"])
    for k in range(5):
        cv.rect(4 + k * 9, 10, 6, 9, OUT)
        cv.rect(5 + k * 9, 11, 4, 7, P["wood_d"])
    for lx in (3, w - 5):
        cv.rect(lx, 22, 2, 8, P["wood_d"])
    return Sprite(cv, above=0, layer="Furniture")


def inscription(tw: int) -> Sprite:
    """Glowing runes carved into a wall face (walls row; drawn on Decorations)."""
    cv = Canvas(tw * T, T)
    rng = _rng("inscription", tw)
    for k in range(tw * 3):
        x = 3 + k * 5
        col = P["glow"] if rng.random() < 0.7 else P["moss_l"]
        cv.vline(x, 4, 7, col)
        if rng.random() < 0.5:
            cv.hline(x - 1, 4 + rng.randrange(0, 6), 3, col)
        else:
            cv.px(x + 1, 6, col)
    return Sprite(cv, above=0, layer="Decorations", collide=[])


def skull_banner() -> Sprite:
    """A tattered banner with the horned skull-sorcerer from the 40s mural (the game's own
    design), hung over the chamber's wall. 2x2, on the wall rows."""
    w, h = 2 * T, 2 * T
    cv = Canvas(w, h)
    cv.hline(2, 1, w - 4, P["gold_d"])
    cv.rect(5, 2, w - 10, h - 6, P["moss"])
    for k in range(5, w - 5, 4):  # tattered hem
        cv.vline(k, h - 4, 2 + (k % 3), P["moss"])
    cx = w // 2
    cv.ellipse(cx - 6, 7, 12, 11, P["bone"])
    for ex in (cx - 4, cx + 1):
        cv.rect(ex, 11, 3, 2, OUT)
        cv.px(ex + 1, 11, P["glow"])
    cv.rect(cx - 3, 17, 6, 2, P["bone_d"])
    cv.line(cx - 6, 9, cx - 10, 4, P["bone"])  # the curled horn
    cv.px(cx + 6, 8, P["bone"])  # the broken one
    return Sprite(cv, above=0, layer="Decorations", collide=[])


def throne() -> Sprite:
    """The Lich's empty throne at the far end of the chamber: a tall pointed arch of dark stone
    with a purple velvet back, crowned by the horned skull of the 40s mural (one curled horn,
    one broken, green eyes); armrests of stacked old books with a green candle on each, a
    purple cushion and a stone step with glowing runes. 2x2, the top row drawn over Luís."""
    w, h = 2 * T, 2 * T
    cv = Canvas(w, h)
    shadow(cv, 1, h - 5, w - 2, 5)
    # base: a stone step with a gold trim and three glowing runes
    outlined_rect(cv, 1, 24, w - 2, 7, P["stone"], P["stone_l"])
    cv.hline(2, 25, w - 4, P["gold_d"])
    for rx in (8, 15, 22):
        cv.px(rx, 28, P["glow"])
        cv.px(rx + 1, 27, P["glow_l"] if rx == 15 else P["glow"])
    # backrest: a tall pointed gothic arch of dark stone, a purple velvet panel inside
    def arch(top, full_at, half_max, y):
        return half_max if y >= full_at else max(0, (y - top) * half_max // (full_at - top))
    for y in range(1, 22):
        hw = arch(1, 8, 8, y) + 1
        cv.hline(16 - hw, y, 2 * hw, OUT)
    for y in range(2, 21):
        hw = arch(1, 8, 8, y)
        if hw:
            cv.hline(16 - hw, y, 2 * hw, P["stone_d"])
    for y in range(4, 19):
        hw = arch(3, 9, 5, y)
        if hw:
            cv.hline(16 - hw, y, 2 * hw, P["purple_d"])
            cv.px(16 - hw, y, P["purple"])
    cv.px(15, 0, P["gold"])
    cv.px(16, 0, P["gold"])
    # the crest: the horned skull of the 40s mural (one curled horn, one broken), small
    cv.ellipse(13, 6, 6, 5, P["bone"])
    cv.hline(14, 10, 4, P["bone_d"])
    cv.px(14, 8, OUT)
    cv.px(17, 8, OUT)
    cv.px(14, 8, P["glow"])
    cv.px(17, 8, P["glow"])
    cv.line(13, 7, 11, 4, P["bone"])
    cv.px(11, 3, P["bone_d"])
    cv.px(19, 6, P["bone_d"])  # the broken one
    # a faint green glow in the velvet, under the skull
    cv.px(16, 13, P["moss_l"])
    cv.px(15, 14, P["moss_l"])
    # seat: a purple cushion, gold piping
    outlined_rect(cv, 8, 18, 16, 5, P["purple"], P["purple_l"])
    cv.hline(9, 22, 14, P["gold_d"])
    # armrests: stacks of old books, spines facing out, a green candle on each
    for ax in (1, 23):
        for k in range(5):
            y = 13 + k * 2 + (1 if k > 2 else 0)
            col = OLD_BOOKS[(k + ax) % len(OLD_BOOKS)]
            cv.rect(ax, y, 8, 2, col)
            cv.px(ax + (7 if ax == 1 else 0), y, P["paper"])
        cv.frame(ax - 1, 12, 10, 13, OUT)
        cx = ax + 4
        cv.rect(cx, 9, 1, 3, P["bone"])  # the candle
        cv.px(cx, 7, P["glow"])
        cv.px(cx, 8, P["glow_l"])
    return Sprite(cv, above=1, layer="Furniture")


def chest() -> Sprite:
    w, h = 2 * T, T + 8
    cv = Canvas(w, 2 * T)
    shadow(cv, 2, 26, w - 4, 5)
    outlined_rect(cv, 3, 10, w - 6, 18, P["wood"], P["wood_l"])
    cv.rect(3, 15, w - 6, 2, P["gold_d"])
    cv.rect(14, 15, 4, 6, P["gold"])
    cv.px(16, 18, OUT)
    for x in (6, w - 8):
        cv.vline(x, 11, 16, P["gold_d"])
    _ = h
    return Sprite(cv, above=1, layer="Furniture")


def portal() -> Canvas:
    """The future exit portal: a ring of green runes on the floor (inactive)."""
    cv = Canvas(T, T)
    cv.ellipse(1, 3, 14, 10, P["moss"])
    cv.ellipse(3, 5, 10, 6, P["stone_d"])
    for a in range(0, 360, 45):
        x = int(8 + 6.5 * math.cos(math.radians(a)))
        y = int(8 + 4.5 * math.sin(math.radians(a)))
        cv.px(x, y, P["glow"])
    return cv


def cobweb(corner: str) -> Canvas:
    cv = Canvas(T, T)
    web = (210, 210, 220, 130)
    if corner == "left":
        cv.line(0, 0, 12, 12, web)
        cv.line(0, 6, 6, 0, web)
        cv.line(0, 11, 11, 0, web)
    else:
        cv.line(T - 1, 0, 3, 12, web)
        cv.line(T - 1, 6, 9, 0, web)
        cv.line(T - 1, 11, 4, 0, web)
    return cv


def gate_bars(vertical: bool) -> Canvas:
    """The iron bars of a locked gate, as a tile drawn by the scene over the doorway."""
    cv = Canvas(T, T)
    if vertical:
        for y in range(1, T, 3):
            cv.hline(2, y, 12, P["iron_l"])
        cv.vline(2, 0, T, P["iron"])
        cv.vline(13, 0, T, P["iron"])
    else:
        for x in range(1, T, 3):
            cv.vline(x, 2, 13, P["iron_l"])
        cv.hline(0, 2, T, P["iron"])
        cv.hline(0, 13, T, P["iron"])
    return cv


class DungeonMap(Interior):
    floors = FLOORS
    tile_layers = TILE_LAYERS
    object_layers = OBJECT_LAYERS

    def floor_tile(self, ch: str, x: int, y: int) -> Canvas:
        if ch == "c":
            return carpet(x, y)
        if ch == "p":
            return stairs()
        return stone_floor(x, y)

    def build_shell(self) -> None:
        for y in range(self.h):
            for x in range(self.w):
                ch = self.ch(x, y)
                if ch in self.floors:
                    self.cells["Ground"][(x, y)] = self.ts.gid(self.floor_tile(ch, x, y))
                    continue
                self.solid.add((x, y))
                below = self.ch(x, y + 1)
                tile = wall_face(x, y) if below in self.floors else wall_cap(x, y)
                self.cells["Walls"][(x, y)] = self.ts.gid(tile)

    def place(self, sp: Sprite, x: int, y: int) -> None:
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


# --- content ------------------------------------------------------------------------------
# The labyrinth's shelf walls: (x, y, width) — each 2 tall, the bottom row is solid.
MAZE = [(3, 14, 5), (11, 14, 6), (1, 18, 4), (7, 18, 6), (15, 18, 4), (3, 21, 5), (12, 21, 5)]
BRAZIERS = [(18, 3), (25, 3), (2, 12), (17, 12), (26, 12), (41, 12), (8, 27), (35, 27), (14, 35), (29, 35), (23, 12)]
PEDESTALS = [(27, 13), (31, 13), (36, 13), (40, 13)]
# The moon plates (unesp/secrets.ts): west, middle, east, in a row on the open floor; their
# `order` is the moon's (1 crescente, 2 cheia, 3 minguante), so the row is not the answer.
SWITCHES = [(28, 17), (33, 17), (39, 17)]
SWITCH_ORDER = [2, 3, 1]
# O Significado Perdido (unesp/meaning.ts): the pedestal by the sealed passage, two shelves of
# short stories, three plinths (key, photograph, record) and the loose records on the floor.
MEANING_LECTERN = (20, 12)
MEANING_SHELVES = {"casa": (20, 15), "promessa": (23, 15)}
MEANING_PLINTHS = {"chave": (20, 18), "fotografia": (23, 18), "disco": (20, 20)}
MEANING_RECORDS = (23, 21)

# id, variant, name, (x, y, w, h), fallback dialogue
INTERACTIONS: list[tuple[str, str, str, tuple[int, int, int, int], str]] = [
    ("dungeon_stairs", "", "Escada", (STAIRS[0], STAIRS[1], 2, 1), "A escada de volta ao arquivo."),
    ("dungeon_inscription", "entrada", "Inscrição", (19, 2, 2, 1), "Letras que brilham em verde."),
    ("dungeon_inscription", "enigmas", "Inscrição", (32, 12, 4, 1), "Letras que brilham em verde."),
    ("dungeon_inscription", "arquivo", "Inscrição", (15, 27, 3, 1), "Letras que brilham em verde."),
    ("dungeon_pedestal", "1", "Pedestal", (27, 14, 1, 1), "Um pedestal com um símbolo apagado."),
    ("dungeon_pedestal", "2", "Pedestal", (31, 14, 1, 1), "Um pedestal com um símbolo apagado."),
    ("dungeon_pedestal", "3", "Pedestal", (36, 14, 1, 1), "Um pedestal com um símbolo apagado."),
    ("dungeon_pedestal", "4", "Pedestal", (40, 14, 1, 1), "Um pedestal com um símbolo apagado."),
    ("dungeon_book_slots", "", "Mesa com encaixes", (32, 22, 3, 1), "Cinco encaixes vazios."),
    ("dungeon_giant_book", "labirinto", "Livro gigante", (6, 16, 2, 2), "Um livro do tamanho de uma porta."),
    ("dungeon_giant_book", "arquivo", "Livro gigante", (25, 30, 2, 1), "Um livro do tamanho de uma porta."),
    ("dungeon_statue", "", "Estátua quebrada", (14, 28, 1, 1), "Um estudioso de pedra sem cabeça."),
    ("dungeon_manuscripts", "", "Manuscritos", (30, 28, 1, 1), "Pilhas de manuscritos esquecidos."),
    ("dungeon_cookbook", "", "Livro de receitas antigo", (19, 31, 2, 1), "Um livro de receitas muito antigo."),
    ("dungeon_banner", "", "Estandarte", (18, 35, 2, 1), "Um estandarte rasgado com uma caveira de chifres."),
    ("dungeon_throne", "", "Trono de livros", (21, 37, 2, 1), "Um trono vazio feito de livros."),
    ("dungeon_chest", "", "Baú", (35, 36, 2, 1), "Um baú trancado."),
    ("dungeon_portal", "", "Círculo de runas", (PORTAL[0], PORTAL[1], 1, 1), "Um círculo de runas apagado."),
    ("meaning_pedestal", "", "Pedestal com um livro", (MEANING_LECTERN[0], MEANING_LECTERN[1] + 1, 1, 1), "Um livro aberto sobre um pedestal."),
    *[("meaning_shelf", k, "Estante", (x, y + 1, 1, 1), "Uma estante com três livros finos.") for k, (x, y) in MEANING_SHELVES.items()],
    *[("meaning_object", k, "Pedestal pequeno", (x, y + 1, 1, 1), "Um objeto sobre um pedestal pequeno.") for k, (x, y) in MEANING_PLINTHS.items()],
    ("meaning_records", "", "Papéis soltos", (MEANING_RECORDS[0], MEANING_RECORDS[1], 1, 1), "Papéis soltos no chão."),
    *[(f"dungeon_gate", gid, "Portão", (x, y, w, h), "Um portão de ferro trancado.") for gid, (x, y, w, h, _r, _room) in GATES.items()],
]

LIGHTS: list[tuple[str, float, float]] = [
    *[("green_flame", x + 0.5, y + 0.8) for x, y in BRAZIERS],
    ("inscription", 20.0, 1.6),
    ("inscription", 34.0, 11.6),
    ("inscription", 16.5, 26.6),
    ("portal", PORTAL[0] + 0.5, PORTAL[1] + 0.5),
    ("candle", 20.0, 31.0),
    ("candle", 36.0, 35.5),
]
AMBIENT = [
    # floating books drift in place (animated only while their room is active)
    ("floating_book", 5.5, 13.0, "labirinto"),
    ("floating_book", 13.5, 20.0, "labirinto"),
    ("floating_book", 30.5, 16.0, "enigmas"),
    ("floating_book", 38.0, 21.0, "enigmas"),
    ("floating_book", 13.0, 28.0, "arquivo_proibido"),
    ("floating_book", 31.0, 28.5, "arquivo_proibido"),
    ("floating_book", 18.0, 36.0, "camara"),
    ("floating_book", 26.0, 36.5, "camara"),
    ("dust", 21.5, 5.0, "entrada"),
    ("dust", 22.0, 29.5, "arquivo_proibido"),
    ("dust", 21.5, 19.0, "significado"),
]
ENEMY_SPAWNS = [
    # id, enemyType, x, y, room
    ("livro_possuido_1", "possessed_textbook", 9, 16, "labirinto"),
    ("livro_possuido_2", "possessed_textbook", 15, 20, "labirinto"),
    ("tinta_1", "ink_creature", 34, 18, "enigmas"),
    ("livro_flutuante_1", "floating_cursed_book", 14, 29, "arquivo_proibido"),
    ("livro_flutuante_2", "floating_cursed_book", 29, 29, "arquivo_proibido"),
    ("papelada_1", "paper_stack", 24, 28, "arquivo_proibido"),
    ("fantasma_1", "academic_ghost", 18, 30, "arquivo_proibido"),
    ("chefe", "boss", 21, 36, "camara"),
]


def build_interior() -> tuple[DungeonMap, TileMap]:
    it = DungeonMap(PLAN, tileset="unesp-dungeon-tiles", map_id=MAP_ID, title="Be More Affection — Biblioteca dos Conhecimentos Proibidos")
    it.build_shell()

    for k, (x, y, tw) in enumerate(MAZE):
        it.place(ancient_shelf(tw, k), x, y)
    for x, y in BRAZIERS:
        it.place(brazier(), x, y)
    for k, (x, y) in enumerate(PEDESTALS):
        it.place(pedestal(False), x, y)
    for x, y in SWITCHES:
        it.cells["Decorations"][(x, y)] = it.ts.gid(floor_switch())
    it.place(book_slots(), 32, 20)

    # the gallery of meanings
    it.place(meaning_lectern(), *MEANING_LECTERN)
    for k, (kind, (x, y)) in enumerate(MEANING_SHELVES.items()):
        it.place(ancient_shelf(1, 30 + k), x, y)
    for kind, (x, y) in MEANING_PLINTHS.items():
        it.place(object_plinth(kind), x, y)
    it.place(manuscripts(), *MEANING_RECORDS)

    # inscriptions on the wall faces just above a room
    it.place(inscription(2), 19, 1)
    it.place(inscription(4), 32, 11)
    it.place(inscription(3), 15, 26)

    # forbidden archive: shelves along the walls, giant books, statues, manuscripts, a cookbook
    it.place(ancient_shelf(3, 20), 10, 27)
    it.place(ancient_shelf(3, 21), 27, 27)
    it.place(broken_statue(0), 14, 27)
    it.place(broken_statue(1), 31, 27)
    it.place(giant_book(True), 25, 30 - 1)
    it.place(manuscripts(), 30, 28)
    it.place(manuscripts(), 18, 28)
    it.place(giant_book(False), 19, 30)
    it.place(giant_book(True), 6, 16)

    # the chamber and the treasure room
    it.place(skull_banner(), 18, 33)
    it.place(throne(), 21, 36)
    it.place(broken_statue(2), 16, 35)
    it.place(broken_statue(3), 27, 35)
    it.place(chest(), 35, 35)
    it.cells["Decorations"][PORTAL] = it.ts.gid(portal())

    # cobwebs in the room corners (Overhead)
    for name, (x, y, w, h) in ((n, r) for n, (_t, r) in ROOMS.items()):
        it.cells["Overhead"].setdefault((x, y), it.ts.gid(cobweb("left")))
        it.cells["Overhead"].setdefault((x + w - 1, y), it.ts.gid(cobweb("right")))
        _ = name

    # --- objects --------------------------------------------------------------------------
    for room_id, (name, (x, y, w, h)) in ROOMS.items():
        it.zone("Areas", room_id, "location", x, y, w, h, locationId=LOCATION_ID, areaId=room_id, roomId=room_id, displayName=name, subtitle="Biblioteca dos Conhecimentos Proibidos")
    for iid, variant, name, (x, y, w, h), dialogue in INTERACTIONS:
        props: dict[str, object] = {"interactionId": iid, "locationId": LOCATION_ID, "displayName": name, "dialogue": dialogue}
        if variant:
            props["variant"] = variant
        it.zone("Interactive", f"{iid}_{variant}" if variant else iid, "interactable", x, y, w, h, **props)

    it.zone("Transitions", "to_library", "scene_transition", STAIRS[0], STAIRS[1], 2, 1, locationId=LOCATION_ID, targetScene="unesp_library", targetSpawn="secret_shelf", enabled=False)
    it.zone("Transitions", "exit_portal", "scene_transition", PORTAL[0], PORTAL[1], 1, 1, locationId=LOCATION_ID, targetScene="unesp_library", targetSpawn="secret_shelf", enabled=False)
    it.point("Spawns", "entrance", "spawn", 21, 4, locationId=LOCATION_ID, facing="down", default=True)

    for gid, (x, y, w, h, requires, room) in GATES.items():
        it.zone("LockedDoors", gid, "locked_door", x, y, w, h, doorId=gid, requires=requires, leadsTo=room, interactionId="dungeon_gate", vertical=h > w)

    # Puzzles: ids group the pieces; `order` is the solution order where relevant. The book
    # order and the catalogue clue were left unused (the escape room took their places).
    for k, (x, y) in enumerate(PEDESTALS):
        it.zone("PuzzleObjects", f"simbolo_{k + 1}", "puzzle_object", x, y + 1, 1, 1, puzzleId="simbolos", kind="symbol", order=[3, 1, 4, 2][k], roomId="enigmas")
    for k, (x, y) in enumerate(SWITCHES):
        it.zone("PuzzleObjects", f"interruptor_{k + 1}", "puzzle_object", x, y, 1, 1, puzzleId="interruptores", kind="floor_switch", order=SWITCH_ORDER[k], roomId="enigmas")
    it.zone("PuzzleObjects", "ordem_dos_livros", "puzzle_object", 32, 21, 3, 1, puzzleId="ordem_dos_livros", kind="book_order", roomId="enigmas", solution="psicologia,filosofia,artes,computacao,ciencias")
    it.zone("PuzzleObjects", "estante_movel", "puzzle_object", 15, 18, 4, 2, puzzleId="passagem_do_labirinto", kind="movable_shelf", roomId="labirinto")
    it.zone("PuzzleObjects", "disciplinas", "puzzle_object", 10, 27, 3, 1, puzzleId="disciplinas", kind="discipline_match", roomId="arquivo_proibido")
    it.zone("PuzzleObjects", "inscricao_oculta", "puzzle_object", 15, 27, 3, 1, puzzleId="inscricao_oculta", kind="hidden_inscription", roomId="arquivo_proibido")
    it.zone("PuzzleObjects", "pista_do_catalogo", "puzzle_object", 32, 12, 4, 1, puzzleId="catalogo", kind="catalog_clue", roomId="enigmas")

    for eid, kind, x, y, room in ENEMY_SPAWNS:
        it.point("EnemySpawns", eid, "enemy_spawn", x, y, enemyType=kind, roomId=room, count=1, enabled=False)

    # Collectibles (future): keys and the lost recipe page. recipeId stays empty: the quest
    # that places a page decides which recipe it is (peru/recipes.ts RECIPE_PAGES).
    it.point("Collectibles", "chave_arquivo", "collectible", 2, 23, collectibleType="key", itemId="chave_arquivo", roomId="labirinto", enabled=False)
    it.point("Collectibles", "chave_camara", "collectible", 33, 30, collectibleType="key", itemId="chave_camara", roomId="arquivo_proibido", enabled=False)
    it.point("Collectibles", "pagina_perdida_bau", "collectible", 35, 37, collectibleType="recipe_page", recipeId="", source="chest", roomId="tesouro", enabled=False)
    it.point("Collectibles", "pagina_perdida_livro", "collectible", 19, 32, collectibleType="recipe_page", recipeId="", source="ancient_cookbook", roomId="arquivo_proibido", enabled=False)

    for k, (kind, x, y) in enumerate(LIGHTS):
        it.objects["Lighting"].append(TiledObject(f"{kind}_{k}", "light", x * T, y * T, point=True, properties={"kind": kind}))
    for k, (kind, x, y, room) in enumerate(AMBIENT):
        it.objects["Ambient"].append(TiledObject(f"{kind}_{k}", "ambient", x * T, y * T, point=True, properties={"kind": kind, "roomId": room}))
    return it, it.finalize()


#: The gate bars tile, written to sprites/unesp/ by the builder (drawn by the scene).
def gate_sheet() -> list[Canvas]:
    return [gate_bars(False), gate_bars(True)]


__all__ = ["GATES", "LIGHTS", "MAP_ID", "OBJECT_LAYERS", "ROOMS", "TILE_LAYERS", "build_interior", "gate_sheet"]
_ = Color
