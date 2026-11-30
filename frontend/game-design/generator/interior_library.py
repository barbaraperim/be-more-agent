"""Biblioteca da UNESP (`unesp_library`): tiles, furniture and the Tiled map.

An ordinary Brazilian university library first: neutral vinyl floor, institutional green and
beige walls, fluorescent tubes, tall steel-and-wood shelves with section signs, study tables,
carrels, computers, a reception desk and a return counter. Muted beige, grey, brown and green.
Only the restricted archive (north-east) is a little older and dustier, and one of its
shelves is not quite right: it hides the passage to the dungeon (unesp_library_dungeon).

    A  reception (south)        entrance, librarian, information desk, return counter, rules,
                                lockers, security gates; the exit to the campus
    B  reading room (west)      shared tables, carrels, computers, a quiet reading nook
    C  collections (centre/east) shelves in rows with corridors, one sign per section
    D  restricted archive (NE)  old shelves, files, boxes, a locked door, the suspicious shelf
                                and the mysterious book
    E  hidden entrance          behind the suspicious shelf (LockedDoors + a disabled
                                transition): locked until a future quest opens it

Layers: Ground, Walls, Furniture, Bookshelves, Decorations, Overhead (shelf tops, ceiling
lights, cobwebs) and Collisions. Object layers: Areas, Interactive, Entrances, Transitions,
Spawns, NPCs, NpcRoutes, Seats, LockedDoors, PuzzleObjects, Collectibles and Lighting.

Every sprite is original pixel art. The librarian and the students are fictional.
"""

from __future__ import annotations

import random

from interior import Interior, outlined_rect, shadow
from pixel import Canvas, Color, rgb, shade
from sprites import OUT, Sprite, ui_text, ui_text_width
from tiled_io import TILE, TiledObject, TileMap

MAP_ID = "unesp_library"
LOCATION_ID = "unesp_library"
T = TILE
W, H = 36, 30

TILE_LAYERS = ["Ground", "Walls", "Furniture", "Bookshelves", "Decorations", "Overhead", "Collisions"]
OBJECT_LAYERS = [
    "Areas",
    "Interactive",
    "Entrances",
    "Transitions",
    "Spawns",
    "NPCs",
    "NpcRoutes",
    "Seats",
    "LockedDoors",
    "PuzzleObjects",
    "Collectibles",
    "Lighting",
]

P = {
    "floor": rgb("cfc9bb"),
    "floor_d": rgb("bdb6a6"),
    "floor_l": rgb("dcd7cb"),
    "carpet": rgb("7d8f78"),
    "carpet_d": rgb("6c7d68"),
    "carpet_l": rgb("8c9e86"),
    "rug": rgb("a4805a"),
    "rug_d": rgb("8a6a48"),
    "rug_l": rgb("c49c6c"),
    "archive": rgb("7a6450"),
    "archive_d": rgb("665240"),
    "archive_l": rgb("8a735c"),
    "plaster": rgb("e9e4d6"),
    "plaster_d": rgb("d6cfbd"),
    "green": rgb("4f7a5e"),
    "green_d": rgb("3d6049"),
    "green_l": rgb("6a947a"),
    "cap": rgb("8a8478"),
    "cap_d": rgb("6f6a60"),
    "panel": rgb("6b5240"),
    "panel_d": rgb("54402f"),
    "wood": rgb("b08a5e"),
    "wood_d": rgb("8a6a46"),
    "wood_l": rgb("c8a476"),
    "oldwood": rgb("5c4432"),
    "oldwood_d": rgb("45321f"),
    "steel": rgb("a9adb0"),
    "steel_d": rgb("85898c"),
    "steel_l": rgb("c6c9cb"),
    "chair": rgb("5e7f6a"),
    "chair_d": rgb("466250"),
    "glass": rgb("9cc3d8"),
    "glass_l": rgb("c6e0ea"),
    "paper": rgb("efe6cf"),
    "dust": rgb("b7a98f"),
    "glow": rgb("8de08a"),
    "tube": rgb("f4f7f2"),
    "sky": rgb("a9d0e2"),
    "walk": rgb("b8b2a4"),
}
BOOK_COLORS = [rgb(c) for c in ("8a3a3a", "3f5a8a", "4f7a5e", "c9a03e", "6a4a7a", "b05a3a", "2e5a5a", "8a7a5a", "d8c8a8")]
OLD_BOOKS = [rgb(c) for c in ("5a3a2a", "4a3a30", "6a5a40", "3a3a3a", "5a4a3a", "4a2a2a")]

# --- the plan ---------------------------------------------------------------------------
#   C wall top   U wall (upper, plaster)   L wall (lower, green wainscot)
#   A archive wall (upper, wood panels)    B archive wall (lower)
#   f vinyl floor   c carpet (reading room)   r rug (reading nook)   a archive floor
#   d archive doorway   e entrance doors   o sidewalk outside
SOLID = set("CULAB")
FLOORS = set("fcradeo")

ARCHIVE_DOOR = (29, 30)  # x columns of the archive doorway (rows 12-13)
ENTRANCE = (16, 19)  # x0..x1 of the glass doors (row 28)
SECRET_SHELF = (33, 5)  # the suspicious shelf (2x2), on the archive's east side


def make_plan() -> list[str]:
    grid = [["C"] * W for _ in range(H)]

    def fill(ch: str, x0: int, y0: int, x1: int, y1: int) -> None:
        for y in range(y0, y1 + 1):
            for x in range(x0, x1 + 1):
                grid[y][x] = ch

    fill("U", 1, 1, 23, 1)
    fill("L", 1, 2, 23, 2)
    fill("A", 25, 1, 34, 1)
    fill("B", 25, 2, 34, 2)
    fill("c", 1, 3, 11, 21)
    fill("f", 12, 3, 23, 21)
    fill("a", 25, 3, 34, 11)
    fill("L", 25, 13, 34, 13)  # the archive's south wall, seen from the collections
    fill("d", ARCHIVE_DOOR[0], 12, ARCHIVE_DOOR[1], 13)
    fill("f", 24, 14, 34, 21)
    fill("f", 1, 22, 34, 27)
    fill("r", 7, 13, 11, 15)
    fill("e", ENTRANCE[0], 28, ENTRANCE[1], 28)
    fill("o", ENTRANCE[0] - 1, 29, ENTRANCE[1] + 1, 29)
    return ["".join(row) for row in grid]


PLAN = make_plan()


def _rng(*key: object) -> random.Random:
    return random.Random("/".join(map(str, key)))


# --- floors -------------------------------------------------------------------------
def vinyl(x: int, y: int) -> Canvas:
    """Neutral 50 cm vinyl tiles (two per tile), a few scuffs."""
    cv = Canvas(T, T, P["floor"])
    cv.hline(0, 0, T, P["floor_d"])
    cv.vline(0, 0, T, P["floor_d"])
    cv.hline(0, 8, T, P["floor_d"])
    cv.vline(8, 0, T, P["floor_d"])
    if (x + y) % 3 == 0:
        cv.rect(1, 1, 7, 7, P["floor_l"])
    cv.speckle(_rng("vinyl", x % 4, y % 3), 1, 1, T - 2, T - 2, [P["floor_d"]], 3)
    return cv


def carpet(x: int, y: int) -> Canvas:
    cv = Canvas(T, T, P["carpet"])
    cv.speckle(_rng("carpet", x % 3, y % 3), 0, 0, T, T, [P["carpet_d"], P["carpet_l"]], 14)
    return cv


def rug(x: int, y: int) -> Canvas:
    """The reading nook's woven rug (5x3), border included."""
    cv = carpet(x, y)
    x0, x1, y0, y1 = 7, 11, 13, 15
    cv.rect(0, 0, T, T, P["rug"])
    if x == x0:
        cv.vline(1, 0, T, P["rug_d"])
    if x == x1:
        cv.vline(T - 2, 0, T, P["rug_d"])
    if y == y0:
        cv.hline(0, 1, T, P["rug_d"])
    if y == y1:
        cv.hline(0, T - 2, T, P["rug_d"])
    for k in range(0, T, 4):
        cv.px(k + (y % 2) * 2, 8, P["rug_l"])
    return cv


def archive_floor(x: int, y: int) -> Canvas:
    """Old dark planks, dusty."""
    cv = Canvas(T, T, P["archive"])
    for k in (0, 5, 10):
        cv.hline(0, k, T, P["archive_d"])
    cv.vline((x * 5 + y * 3) % T, 0, 5, P["archive_d"])
    cv.speckle(_rng("archive", x, y), 0, 0, T, T, [P["dust"], P["archive_l"]], 6)
    return cv


def doorway(x: int, y: int) -> Canvas:
    cv = vinyl(x, y) if y == 13 else archive_floor(x, y)
    cv.hline(0, T - 1 if y == 12 else 0, T, P["cap_d"])
    return cv


def entrance_mat(x: int) -> Canvas:
    """The glass door's threshold: a dark mat with the door rails."""
    cv = Canvas(T, T, rgb("4a4a4e"))
    for k in range(1, T, 3):
        cv.hline(0, k, T, rgb("3a3a3e"))
    cv.hline(0, 0, T, P["steel"])
    return cv


def sidewalk(x: int) -> Canvas:
    cv = Canvas(T, T, P["walk"])
    cv.hline(0, 0, T, rgb("9c968a"))
    cv.vline(0 if x % 2 else 8, 0, T, rgb("a49e92"))
    return cv


# --- walls --------------------------------------------------------------------------
def wall_cap(x: int, y: int) -> Canvas:
    cv = Canvas(T, T, P["cap"])
    for side, (dx, dy) in (("l", (-1, 0)), ("r", (1, 0)), ("u", (0, -1)), ("d", (0, 1))):
        n = PLAN[y + dy][x + dx] if 0 <= y + dy < H and 0 <= x + dx < W else "C"
        if n in SOLID:
            continue
        if side == "l":
            cv.vline(0, 0, T, shade(P["cap"], 1.15))
        elif side == "r":
            cv.vline(T - 1, 0, T, P["cap_d"])
        elif side == "u":
            cv.hline(0, 0, T, shade(P["cap"], 1.15))
        else:
            cv.rect(0, T - 2, T, 2, P["cap_d"])
    return cv


def wall_upper(x: int) -> Canvas:
    cv = Canvas(T, T, P["plaster"])
    cv.hline(0, 0, T, P["plaster_d"])
    cv.speckle(_rng("plaster", x), 0, 1, T, T - 1, [P["plaster_d"]], 3)
    return cv


def wall_lower(x: int) -> Canvas:
    """Institutional green wainscot under a thin trim (the classic public-building wall)."""
    cv = Canvas(T, T, P["plaster"])
    cv.rect(0, 5, T, 11, P["green"])
    cv.hline(0, 5, T, P["green_l"])
    cv.hline(0, 4, T, P["cap_d"])
    cv.hline(0, T - 1, T, P["green_d"])
    return cv


def archive_upper(x: int) -> Canvas:
    cv = Canvas(T, T, P["panel"])
    cv.vline(0 if x % 2 else 8, 0, T, P["panel_d"])
    cv.hline(0, 0, T, P["panel_d"])
    cv.speckle(_rng("panel", x), 0, 0, T, T, [shade(P["panel"], 1.1)], 4)
    return cv


def archive_lower(x: int) -> Canvas:
    cv = archive_upper(x)
    cv.rect(0, 10, T, 6, P["panel_d"])
    cv.hline(0, 10, T, shade(P["panel"], 1.2))
    return cv


# --- furniture ----------------------------------------------------------------------------
def books_row(cv: Canvas, x: int, y: int, w: int, h: int, rng: random.Random, colors: list[Color]) -> None:
    """Spines on one shelf board: varied widths, heights and colours, a gap now and then."""
    xx = x
    while xx < x + w - 1:
        bw = rng.choice([1, 2, 2, 2, 3])
        if rng.random() < 0.08:
            xx += bw
            continue
        bh = h - rng.randrange(0, 3)
        col = rng.choice(colors)
        cv.rect(xx, y + h - bh, min(bw, x + w - xx), bh, col)
        cv.px(xx, y + h - bh, shade(col, 1.25))
        xx += bw


def bookshelf(section: str, label: str, tw: int = 4, old: bool = False) -> Sprite:
    """A tall shelf seen from the front (2 tiles: the top row is drawn above the player), with
    its section sign on the top board."""
    w, h = tw * T, 2 * T
    cv = Canvas(w, h)
    rng = _rng("shelf", section)
    frame, frame_d = (P["oldwood"], P["oldwood_d"]) if old else (P["steel"], P["steel_d"])
    shadow(cv, 2, h - 5, w - 4, 5)
    cv.rect(1, 1, w - 2, h - 3, OUT)
    cv.rect(2, 2, w - 4, h - 5, frame_d)
    for k, y in enumerate((5, 13, 21)):
        books_row(cv, 3, y, w - 6, 7, rng, OLD_BOOKS if old else BOOK_COLORS)
        cv.hline(2, y + 7, w - 4, frame)
    cv.vline(2, 2, h - 5, frame)
    cv.vline(w - 3, 2, h - 5, frame)
    if old:  # dust and a cobweb corner
        cv.speckle(rng, 3, 3, w - 6, h - 8, [P["dust"]], 10)
        cv.line(w - 9, 2, w - 3, 8, (220, 220, 230, 160))
    if label:
        lw = ui_text_width(label)
        sx = w // 2 - lw // 2 - 3
        cv.rect(sx, 0, lw + 6, 9, OUT)
        cv.rect(sx + 1, 1, lw + 4, 7, P["green"] if not old else P["panel_d"])
        ui_text(cv, sx + 3, 0, label, rgb("f4f2ea"))
    return Sprite(cv, above=1, layer="Bookshelves")


def secret_shelf() -> Sprite:
    """The suspicious shelf: older than its neighbours, slightly askew, a thin line of green
    light leaking from its base, one book pushed in further than the rest."""
    w, h = 2 * T, 2 * T
    cv = Canvas(w, h)
    rng = _rng("secret")
    cv.rect(2, 1, w - 3, h - 3, OUT)  # one pixel off: it does not sit flush
    cv.rect(3, 2, w - 5, h - 5, P["oldwood_d"])
    for y in (5, 13, 21):
        books_row(cv, 4, y, w - 8, 7, rng, OLD_BOOKS)
        cv.hline(3, y + 7, w - 5, P["oldwood"])
    cv.rect(14, 15, 2, 5, rgb("1c1a22"))  # the pushed-in book
    cv.hline(3, h - 3, w - 5, P["glow"])  # the light under it
    cv.px(1, h - 3, (141, 224, 138, 120))
    return Sprite(cv, above=1, layer="Bookshelves")


def study_table(tw: int = 4) -> Sprite:
    w, h = tw * T, 2 * T
    cv = Canvas(w, h)
    shadow(cv, 2, h - 6, w - 4, 6)
    outlined_rect(cv, 1, 3, w - 2, h - 8, P["wood"], P["wood_l"])
    cv.hline(2, h - 6, w - 4, P["wood_d"])
    for lx in (3, w - 5):
        cv.rect(lx, h - 6, 2, 5, P["steel_d"])
    rng = _rng("table", tw)
    for k in range(3):  # open books and notebooks
        bx = 6 + k * (w - 16) // 3 + rng.randrange(0, 4)
        cv.rect(bx, 8 + rng.randrange(0, 6), 9, 6, OUT)
        cv.rect(bx + 1, 9 + rng.randrange(0, 5), 7, 4, P["paper"])
    return Sprite(cv, above=0, layer="Furniture")


def chair(facing: str) -> Sprite:
    """Institutional chair: green plastic seat on a steel frame."""
    cv = Canvas(T, T)
    shadow(cv, 3, 12, 10, 4)
    if facing == "up":
        outlined_rect(cv, 3, 4, 10, 7, P["chair"], shade(P["chair"], 1.15))
        outlined_rect(cv, 3, 10, 10, 4, P["chair_d"])
    elif facing == "down":
        outlined_rect(cv, 3, 2, 10, 4, P["chair_d"])
        outlined_rect(cv, 3, 5, 10, 7, P["chair"], shade(P["chair"], 1.15))
    else:
        outlined_rect(cv, 3, 5, 10, 7, P["chair"], shade(P["chair"], 1.15))
        bx = 3 if facing == "right" else 10
        outlined_rect(cv, bx, 1, 3, 11, P["chair_d"])
    cv.vline(4, 12, 3, P["steel_d"])
    cv.vline(11, 12, 3, P["steel_d"])
    return Sprite(cv, above=0, layer="Furniture")


def carrel() -> Sprite:
    """An individual study desk with side panels and a little lamp."""
    w, h = 2 * T, 2 * T
    cv = Canvas(w, h)
    outlined_rect(cv, 1, 1, w - 2, 10, P["green_d"])
    outlined_rect(cv, 1, 10, w - 2, h - 14, P["wood"], P["wood_l"])
    cv.rect(1, 1, 3, h - 4, P["green"])
    cv.rect(w - 4, 1, 3, h - 4, P["green"])
    cv.rect(8, 13, 9, 6, OUT)
    cv.rect(9, 14, 7, 4, P["paper"])
    cv.rect(22, 4, 2, 6, P["steel_d"])
    cv.rect(20, 3, 6, 2, rgb("f2e6b0"))
    return Sprite(cv, above=1, layer="Furniture")


def computer_desk() -> Sprite:
    """Three tiles of desk, two old computers with the catalogue on screen."""
    w, h = 3 * T, 2 * T
    cv = Canvas(w, h)
    shadow(cv, 2, h - 5, w - 4, 5)
    outlined_rect(cv, 1, 12, w - 2, h - 15, P["wood"], P["wood_l"])
    for mx in (4, 28):
        cv.rect(mx, 1, 16, 12, OUT)
        cv.rect(mx + 1, 2, 14, 9, rgb("2f6b8a"))
        cv.hline(mx + 2, 4, 9, rgb("bfe4f2"))
        cv.hline(mx + 2, 6, 6, rgb("bfe4f2"))
        cv.hline(mx + 2, 8, 10, rgb("7fc0d8"))
        cv.rect(mx + 6, 13, 4, 2, OUT)
        cv.rect(mx + 1, 17, 14, 4, rgb("d6d2c6"))  # keyboard
        cv.hline(mx + 2, 18, 12, rgb("a8a49a"))
    return Sprite(cv, above=1, layer="Furniture")


def reception_desk(tw: int = 6) -> Sprite:
    w, h = tw * T, 2 * T
    cv = Canvas(w, h)
    shadow(cv, 2, h - 5, w - 4, 5)
    outlined_rect(cv, 1, 2, w - 2, 10, P["wood_l"], shade(P["wood_l"], 1.1))
    outlined_rect(cv, 1, 11, w - 2, h - 13, P["green"], P["green_l"])
    for k in range(4, w - 4, 12):
        cv.vline(k, 13, h - 17, P["green_d"])
    label = "INFORMAÇÕES"
    lw = ui_text_width(label)
    cv.rect(w // 2 - lw // 2 - 3, 14, lw + 6, 10, OUT)
    cv.rect(w // 2 - lw // 2 - 2, 15, lw + 4, 8, rgb("f4f2ea"))
    ui_text(cv, w // 2 - lw // 2, 14, label, P["green_d"])
    cv.rect(8, 4, 12, 7, OUT)  # monitor
    cv.rect(9, 5, 10, 4, rgb("2f6b8a"))
    cv.rect(w - 24, 5, 10, 5, P["paper"])  # a stack of returned books
    cv.rect(w - 24, 4, 10, 2, rgb("8a3a3a"))
    cv.rect(30, 5, 4, 5, rgb("a8322c"))  # the bell
    return Sprite(cv, above=0, layer="Furniture")


def return_counter() -> Sprite:
    w, h = 4 * T, 2 * T
    cv = Canvas(w, h)
    shadow(cv, 2, h - 5, w - 4, 5)
    outlined_rect(cv, 1, 3, w - 2, h - 6, P["steel"], P["steel_l"])
    cv.rect(12, 6, 36, 4, OUT)  # the slot
    label = "DEVOLUÇÃO"
    lw = ui_text_width(label)
    ui_text(cv, w // 2 - lw // 2, 14, label, rgb("3d6049"))
    cv.rect(54, 1, 5, 5, rgb("6a4632"))  # date stamp
    return Sprite(cv, above=0, layer="Furniture")


def board(kind: str) -> Sprite:
    """Wall boards: the noticeboard (2x2), the rules on a stand (3x2), the archive sign (3x1)."""
    if kind == "notices":
        w, h = 2 * T, 2 * T
        cv = Canvas(w, h)
        outlined_rect(cv, 1, 2, w - 2, h - 6, rgb("b8905e"))
        rng = _rng("notices")
        for k in range(6):
            col = rng.choice([rgb("f4f2ea"), rgb("f6d44c"), rgb("9cc3d8"), rgb("e8a0a0")])
            px_, py = 3 + (k % 3) * 9, 4 + (k // 3) * 10
            cv.rect(px_, py, 7, 8, col)
            cv.px(px_ + 3, py, rgb("a8322c"))
        return Sprite(cv, above=0, layer="Decorations", collide=[])
    if kind == "rules":
        w, h = 3 * T, 2 * T
        cv = Canvas(w, h)
        outlined_rect(cv, 2, 1, w - 4, 21, rgb("f4f2ea"))
        cv.rect(3, 2, w - 6, 10, P["green"])
        label = "REGRAS"
        ui_text(cv, w // 2 - ui_text_width(label) // 2, 1, label, rgb("f4f2ea"))
        for k in range(3):
            cv.hline(6, 14 + k * 3, 34 - (k % 2) * 8, rgb("8a8478"))
        cv.rect(22, 22, 3, 8, P["steel_d"])
        cv.rect(17, 29, 13, 2, OUT)
        return Sprite(cv, above=1, layer="Decorations", collide=["", ".#."])
    # the archive's sign, on the wall by the doorway
    w, h = 3 * T, T
    cv = Canvas(w, h)
    label = "ARQUIVO"
    outlined_rect(cv, 2, 2, w - 4, 12, P["panel_d"])
    ui_text(cv, w // 2 - ui_text_width(label) // 2, 3, label, rgb("e8dcc0"))
    return Sprite(cv, above=0, layer="Decorations", collide=[])


def big_window(tw: int = 3) -> Sprite:
    """A tall window in the north wall (2 rows), campus trees outside."""
    w, h = tw * T, 2 * T
    cv = Canvas(w, h)
    cv.rect(1, 1, w - 2, h - 4, OUT)
    cv.rect(2, 2, w - 4, h - 6, P["sky"])
    rng = _rng("window", tw)
    for _ in range(9):
        tx, ty = rng.randrange(3, w - 6), rng.randrange(12, h - 8)
        cv.ellipse(tx, ty, 7, 6, rgb("6f9a5a"))
    for k in range(1, tw):
        cv.vline(k * T, 2, h - 6, P["steel"])
    cv.hline(2, 13, w - 4, P["steel"])
    cv.rect(0, h - 4, w, 3, P["steel_l"])
    return Sprite(cv, above=0, layer="Decorations", collide=[])


def armchair(facing: str) -> Sprite:
    cv = Canvas(T, T)
    shadow(cv, 2, 12, 12, 4)
    col, dark = rgb("8a6a8a"), rgb("6a4f6a")
    outlined_rect(cv, 1, 3, 14, 11, dark)
    outlined_rect(cv, 3, 6 if facing == "down" else 4, 10, 7, col, shade(col, 1.15))
    return Sprite(cv, above=0, layer="Furniture")


def side_table() -> Sprite:
    cv = Canvas(T, T)
    shadow(cv, 3, 11, 10, 4)
    cv.ellipse(2, 3, 12, 9, OUT)
    cv.ellipse(3, 4, 10, 7, P["wood"])
    cv.rect(5, 5, 6, 3, rgb("3f5a8a"))
    return Sprite(cv, above=0, layer="Furniture")


def potted_plant(seed: int) -> Sprite:
    cv = Canvas(T, 2 * T)
    rng = _rng("plant", seed)
    shadow(cv, 3, 27, 10, 4)
    cv.rect(4, 20, 8, 9, OUT)
    cv.rect(5, 21, 6, 7, rgb("c4673f"))
    for _ in range(26):
        x, y = rng.randrange(2, 14), rng.randrange(4, 21)
        cv.px(x, y, rng.choice([rgb("4f7a4a"), rgb("6a9a5a"), rgb("3d6040")]))
    return Sprite(cv, above=1, layer="Furniture")


def lockers(tw: int = 4) -> Sprite:
    w, h = tw * T, 2 * T
    cv = Canvas(w, h)
    for k in range(tw * 2):
        x = k * 8
        outlined_rect(cv, x, 1, 8, h - 3, rgb("6a8aa0") if k % 2 else rgb("5a7a90"))
        cv.px(x + 5, 12, rgb("e8c15a"))
        cv.hline(x + 2, 4, 4, rgb("3a5a70"))
    return Sprite(cv, above=1, layer="Furniture")


def security_gate() -> Sprite:
    cv = Canvas(T, 2 * T)
    shadow(cv, 4, 27, 8, 4)
    outlined_rect(cv, 5, 2, 6, 26, P["steel"], P["steel_l"])
    cv.rect(6, 6, 4, 2, rgb("4fc3dc"))
    return Sprite(cv, above=1, layer="Furniture")


def fountain() -> Sprite:
    cv = Canvas(T, 2 * T)
    shadow(cv, 3, 27, 10, 4)
    outlined_rect(cv, 3, 8, 10, 20, P["steel"], P["steel_l"])
    cv.rect(5, 10, 6, 4, P["steel_d"])
    cv.px(8, 11, rgb("4fc3dc"))
    return Sprite(cv, above=1, layer="Furniture")


def display_case() -> Sprite:
    w, h = 3 * T, 2 * T
    cv = Canvas(w, h)
    shadow(cv, 2, h - 5, w - 4, 5)
    outlined_rect(cv, 1, 4, w - 2, h - 8, P["wood_d"])
    cv.rect(3, 6, w - 6, 12, P["glass_l"])
    for k, col in enumerate((rgb("8a3a3a"), rgb("6a5a40"), rgb("3f5a8a"))):
        cv.rect(6 + k * 13, 9, 10, 7, col)
        cv.hline(7 + k * 13, 11, 8, P["paper"])
    cv.line(4, 7, 12, 15, (255, 255, 255, 120))
    return Sprite(cv, above=0, layer="Furniture")


def book_cart() -> Sprite:
    w, h = 2 * T, 2 * T
    cv = Canvas(w, h)
    shadow(cv, 2, h - 5, w - 4, 5)
    rng = _rng("cart")
    for y in (4, 14):
        books_row(cv, 3, y, w - 6, 8, rng, BOOK_COLORS)
        cv.hline(2, y + 8, w - 4, P["steel_d"])
    cv.vline(2, 3, 22, P["steel_d"])
    cv.vline(w - 3, 3, 22, P["steel_d"])
    for wx in (4, w - 7):
        cv.rect(wx, h - 6, 3, 3, OUT)
    return Sprite(cv, above=1, layer="Furniture")


def file_cabinet() -> Sprite:
    cv = Canvas(T, 2 * T)
    shadow(cv, 2, 27, 12, 4)
    outlined_rect(cv, 1, 2, 14, 26, rgb("7a8078"), rgb("8a9088"))
    for y in (6, 13, 20):
        cv.hline(3, y, 10, rgb("5a6058"))
        cv.rect(6, y + 2, 4, 1, rgb("c9c3b4"))
    return Sprite(cv, above=1, layer="Furniture")


def boxes() -> Sprite:
    w, h = 2 * T, 2 * T
    cv = Canvas(w, h)
    shadow(cv, 2, h - 5, w - 4, 5)
    for bx, by, bw, bh in ((2, 14, 14, 14), (16, 16, 14, 12), (6, 3, 14, 12)):
        outlined_rect(cv, bx, by, bw, bh, rgb("b89a6a"), rgb("c8aa7a"))
        cv.hline(bx + 2, by + bh // 2, bw - 4, rgb("9a7a4a"))
        cv.rect(bx + 4, by + 3, 5, 3, P["paper"])
    return Sprite(cv, above=1, layer="Furniture")


def lectern() -> Sprite:
    """A dusty reading stand, the mysterious book open on it."""
    w, h = 2 * T, 2 * T
    cv = Canvas(w, h)
    shadow(cv, 4, h - 5, w - 8, 5)
    cv.rect(13, 14, 6, 15, P["oldwood_d"])
    outlined_rect(cv, 3, 4, w - 6, 12, P["oldwood"])
    cv.rect(6, 6, 20, 8, rgb("1c1a22"))  # the book: dark cover, no title
    cv.vline(16, 6, 8, rgb("121016"))
    cv.px(11, 9, P["glow"])  # its green symbol
    cv.px(10, 10, P["glow"])
    cv.px(12, 10, P["glow"])
    return Sprite(cv, above=1, layer="Furniture")


def locked_door() -> Sprite:
    """The storage room door in the archive's north wall: a grille, a padlock, a sign."""
    w, h = 2 * T, 2 * T
    cv = Canvas(w, h)
    cv.rect(2, 2, w - 4, h - 2, OUT)
    cv.rect(3, 3, w - 6, h - 3, rgb("4a4038"))
    for x in range(5, w - 4, 4):
        cv.vline(x, 3, h - 3, rgb("7a7268"))
    cv.rect(13, 16, 6, 6, rgb("c9a84e"))
    cv.rect(14, 13, 4, 4, OUT)
    cv.rect(6, 5, 20, 6, rgb("a8322c"))
    cv.hline(8, 7, 16, rgb("f4f2ea"))
    return Sprite(cv, above=0, layer="Decorations", collide=[])


def ceiling_light() -> Canvas:
    """A fluorescent tube panel, seen from below as a soft white bar (Overhead layer)."""
    cv = Canvas(T, T)
    cv.rect(1, 6, 14, 4, (210, 214, 210, 170))
    cv.rect(2, 7, 12, 2, (250, 252, 246, 230))
    return cv


def cobweb_tile(corner: str) -> Canvas:
    cv = Canvas(T, T)
    web = (220, 220, 230, 140)
    if corner == "left":
        cv.line(0, 0, 12, 12, web)
        cv.line(0, 6, 6, 0, web)
        cv.line(0, 11, 11, 0, web)
    else:
        cv.line(T - 1, 0, 3, 12, web)
        cv.line(T - 1, 6, 9, 0, web)
        cv.line(T - 1, 11, 4, 0, web)
    return cv


def clock() -> Sprite:
    cv = Canvas(T, T)
    cv.ellipse(3, 2, 10, 10, OUT)
    cv.ellipse(4, 3, 8, 8, rgb("f4f2ea"))
    cv.vline(8, 4, 4, OUT)
    cv.hline(8, 7, 3, OUT)
    return Sprite(cv, above=0, layer="Decorations", collide=[])


def silence_sign() -> Sprite:
    cv = Canvas(3 * T, T)
    label = "SILÊNCIO"
    outlined_rect(cv, 2, 2, 44, 12, rgb("f4f2ea"))
    ui_text(cv, 24 - ui_text_width(label) // 2, 3, label, P["green_d"])
    return Sprite(cv, above=0, layer="Decorations", collide=[])


class LibraryMap(Interior):
    floors = FLOORS
    tile_layers = TILE_LAYERS
    object_layers = OBJECT_LAYERS

    def floor_tile(self, ch: str, x: int, y: int) -> Canvas:
        return {
            "f": lambda: vinyl(x, y),
            "c": lambda: carpet(x, y),
            "r": lambda: rug(x, y),
            "a": lambda: archive_floor(x, y),
            "d": lambda: doorway(x, y),
            "e": lambda: entrance_mat(x),
            "o": lambda: sidewalk(x),
        }[ch]()

    def build_shell(self) -> None:
        for y in range(self.h):
            for x in range(self.w):
                ch = self.ch(x, y)
                if ch in self.floors:
                    self.cells["Ground"][(x, y)] = self.ts.gid(self.floor_tile(ch, x, y))
                    continue
                self.solid.add((x, y))
                tile = {
                    "C": lambda: wall_cap(x, y),
                    "U": lambda: wall_upper(x),
                    "L": lambda: wall_lower(x),
                    "A": lambda: archive_upper(x),
                    "B": lambda: archive_lower(x),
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


# --- content ----------------------------------------------------------------------------
# Shelves: section id -> (sign label, x, y, old). Each is 4 tiles wide (3 for the archive).
SECTIONS: dict[str, tuple[str, int, int]] = {
    "psicologia": ("PSICOLOGIA", 13, 4),
    "filosofia": ("FILOSOFIA", 19, 4),
    "artes": ("ARTES", 13, 8),
    "computacao": ("COMPUTAÇÃO", 19, 8),
    "ciencias": ("CIÊNCIAS", 25, 15),
    "historia": ("HISTÓRIA", 31, 15),
    "literatura": ("LITERATURA", 25, 18),
}
ARCHIVE_SHELVES = [(25, 3), (31, 3)]

# Study tables: id -> (x, y, width, chairs (dx, dy, facing)); chairs above face down.
def _row_chairs(tw: int, above: bool, below: bool) -> list[tuple[int, int, str]]:
    out: list[tuple[int, int, str]] = []
    for dx in range(tw):
        if above:
            out.append((dx, -1, "down"))
        if below:
            out.append((dx, 2, "up"))
    return out


TABLES: dict[str, tuple[int, int, int, list[tuple[int, int, str]]]] = {
    "mesa_a": (2, 8, 4, _row_chairs(4, True, True)),
    "mesa_b": (2, 13, 4, _row_chairs(4, True, True)),
    "mesa_c": (15, 15, 4, _row_chairs(4, True, True)),
}
# Where Luís sits at each table (an empty chair): table -> chair index in TABLES[...][3].
LUIS_SEATS = {"mesa_a": 7, "mesa_b": 4, "mesa_c": 3}
CARRELS = [1, 3, 5, 7]  # x of each 2-wide carrel at row 3; chairs at row 5
COMPUTERS = {"pc_1": 1, "pc_2": 5}  # x of each 3-wide computer desk at row 17; chairs row 19

# NPCs: id -> (characterId, (x, y), facing, pose, role, route)
NPCS = [
    ("librarian", "lib_librarian", (9, 22), "down", "stand", "librarian", ""),
    ("student_reader", "lib_student_reader", ("mesa_a", 1), "down", "sit", "student_reader", ""),
    ("student_sleeper", "lib_student_sleeper", ("mesa_b", 6), "up", "sit", "student_sleeper", ""),
    ("student_pc", "lib_student_pc", (1, 19), "up", "sit", "student_pc", ""),
    ("student_walker", "lib_student_walker", (18, 6), "down", "stand", "student_walker", "estantes"),
]
ROUTES = {
    # Browsing the stacks: along the corridors, stopping in front of shelves.
    "estantes": [
        (18, 6, 2800, "up"),
        (14, 7, 3200, "up"),
        (12, 11, 600, "down"),
        (20, 11, 3000, "up"),
        (23, 13, 600, "down"),
        (29, 17, 3400, "left"),
        (23, 13, 600, "up"),
        (18, 11, 600, "up"),
    ],
}

AREAS = [
    ("recepcao", "Recepção", (1, 22, 34, 6)),
    ("sala_de_leitura", "Sala de leitura", (1, 3, 11, 19)),
    ("acervo", "Acervo", (12, 3, 12, 19)),
    ("acervo_leste", "Acervo", (24, 14, 11, 8)),
    ("arquivo", "Arquivo restrito", (25, 3, 10, 9)),
]

# id, variant, display name, (x, y, w, h), fallback dialogue
INTERACTIONS: list[tuple[str, str, str, tuple[int, int, int, int], str]] = [
    *[
        ("library_bookshelf", sid, label.title(), (x, y + 1, 4, 1), "Livros e mais livros.")
        for sid, (label, x, y) in SECTIONS.items()
    ],
    ("library_bookshelf", "devolvidos", "Carrinho de livros", (31, 19, 2, 1), "Livros devolvidos esperando voltar às estantes."),
    ("library_computer", "pc_1", "Computador", (1, 18, 3, 1), "O catálogo da biblioteca."),
    ("library_computer", "pc_2", "Computador", (5, 18, 3, 1), "O catálogo da biblioteca."),
    ("library_study_table", "mesa_a", "Mesa de estudos", (2, 8, 4, 2), "Uma mesa de estudos."),
    ("library_study_table", "mesa_b", "Mesa de estudos", (2, 13, 4, 2), "Uma mesa de estudos."),
    ("library_study_table", "mesa_c", "Mesa de estudos", (15, 15, 4, 2), "Uma mesa de estudos."),
    ("library_study_table", "cabine", "Cabine de estudo", (1, 4, 8, 1), "Cabines individuais."),
    ("library_reading_nook", "", "Cantinho de leitura", (8, 13, 3, 1), "Poltronas macias."),
    ("library_reception", "", "Informações", (6, 24, 6, 1), "O balcão de informações."),
    ("library_return_counter", "", "Devolução", (21, 24, 4, 1), "O balcão de devolução."),
    ("library_rules", "", "Regras", (27, 23, 3, 1), "As regras da biblioteca."),
    ("library_noticeboard", "", "Mural de avisos", (9, 2, 2, 1), "Avisos e cartazes."),
    ("library_window", "", "Janela", (2, 2, 3, 1), "Árvores do câmpus lá fora."),
    ("library_display_case", "", "Vitrine", (20, 20, 3, 1), "Obras antigas da biblioteca."),
    ("library_lockers", "", "Guarda-volumes", (2, 27, 4, 1), "Armários para as mochilas."),
    ("library_fountain", "", "Bebedouro", (33, 26, 1, 1), "Água geladinha."),
    ("library_archive_sign", "", "Arquivo", (26, 13, 3, 1), "Arquivo restrito."),
    ("library_archive_shelf", "oeste", "Estante antiga", (25, 4, 3, 1), "Livros antigos e empoeirados."),
    ("library_archive_shelf", "leste", "Estante antiga", (31, 4, 3, 1), "Livros antigos e empoeirados."),
    ("library_archive_boxes", "", "Caixas de arquivo", (25, 10, 2, 1), "Documentos arquivados."),
    ("library_archive_files", "", "Arquivo de aço", (27, 8, 1, 1), "Gavetas de fichas antigas."),
    ("library_archive_door", "", "Porta trancada", (28, 2, 2, 1), "Uma porta trancada."),
    ("unesp_secret_shelf", "", "Estante estranha", (SECRET_SHELF[0], SECRET_SHELF[1] + 1, 2, 1), "Há algo estranho atrás desta estante..."),
    ("unesp_mysterious_book", "", "Livro misterioso", (29, 7, 2, 1), "Este livro não parece constar no catálogo da biblioteca."),
]

# Static light sources: kind, x, y (in tiles; glows drawn at runtime).
LIGHTS: list[tuple[str, float, float]] = [
    *[("fluorescent", x + 0.5, y + 0.5) for y in (6, 11, 16, 20, 24) for x in (3, 9, 15, 21)],
    *[("fluorescent", x + 0.5, y + 0.5) for y in (16, 20, 24) for x in (27, 33)],
    ("window", 3.5, 3.0),
    ("window", 7.5, 3.0),
    ("monitor", 2.0, 17.5),
    ("monitor", 6.0, 17.5),
    ("lamp", 4.0, 3.5),
    ("bulb", 29.5, 6.0),
    ("bulb", 27.0, 9.5),
    ("eerie", SECRET_SHELF[0] + 1.0, SECRET_SHELF[1] + 2.0),
    ("eerie", 30.0, 7.5),
]
CEILING_LIGHTS = [(x, y) for y in (6, 11, 16, 20, 24) for x in (3, 9, 15, 21)] + [(x, y) for y in (16, 20, 24) for x in (27, 33)]


def npc_tile(where: object) -> tuple[int, int]:
    if isinstance(where[0], str):  # type: ignore[index]
        tid, k = where  # type: ignore[misc]
        x, y, _tw, chairs = TABLES[tid]
        dx, dy, _f = chairs[k]
        return x + dx, y + dy
    return where  # type: ignore[return-value]


def build_interior() -> tuple[LibraryMap, TileMap]:
    it = LibraryMap(PLAN, tileset="unesp-library-tiles", map_id=MAP_ID, title="Be More Affection — Biblioteca da UNESP")
    it.build_shell()

    # --- north wall: windows, noticeboard, clock, the archive's locked door
    it.place(big_window(3), 2, 1)
    it.place(big_window(3), 6, 1)
    it.place(board("notices"), 9, 1)
    it.place(clock(), 16, 1)
    it.place(silence_sign(), 19, 1)
    it.place(locked_door(), 28, 1)
    it.place(board("archive"), 26, 13)

    # --- B reading room: carrels, tables, the nook, computers
    for x in CARRELS:
        it.place(carrel(), x, 3)
        it.place(chair("up"), x, 5)
    for tid, (x, y, tw, chairs) in TABLES.items():
        it.place(study_table(tw), x, y)
        for dx, dy, facing in chairs:
            it.place(chair(facing), x + dx, y + dy)
    it.place(armchair("down"), 8, 13)
    it.place(side_table(), 9, 13)
    it.place(armchair("down"), 10, 13)
    it.place(potted_plant(1), 11, 11)
    for pid, x in COMPUTERS.items():
        it.place(computer_desk(), x, 17)
        it.place(chair("up"), x, 19)
        it.place(chair("up"), x + 2, 19)

    # --- C collections
    for sid, (label, x, y) in SECTIONS.items():
        it.place(bookshelf(sid, label), x, y)
    it.place(book_cart(), 31, 18)
    it.place(display_case(), 20, 19)

    # --- D archive
    for k, (x, y) in enumerate(ARCHIVE_SHELVES):
        it.place(bookshelf(f"arquivo_{k}", "", tw=3, old=True), x, y)
    it.place(secret_shelf(), *SECRET_SHELF)
    it.place(lectern(), 29, 6)
    it.place(file_cabinet(), 27, 7)
    it.place(boxes(), 25, 9)
    it.place(boxes(), 33, 9)
    for x, corner in ((25, "left"), (34, "right")):
        it.cells["Overhead"][(x, 3)] = it.ts.gid(cobweb_tile(corner))

    # --- A reception
    it.place(reception_desk(6), 6, 23)
    it.place(return_counter(), 21, 23)
    it.place(board("rules"), 27, 22)
    it.place(lockers(4), 2, 26)
    it.place(fountain(), 33, 25)
    it.place(security_gate(), ENTRANCE[0] - 1, 26)
    it.place(security_gate(), ENTRANCE[1] + 1, 26)
    for k, (x, y) in enumerate(((1, 22), (34, 22), (13, 26), (22, 26))):
        it.place(potted_plant(k + 2), x, y)

    # --- ceiling lights (Overhead)
    tube = it.ts.gid(ceiling_light())
    for c in CEILING_LIGHTS:
        if c not in it.cells["Overhead"]:
            it.cells["Overhead"][c] = tube

    # --- objects ------------------------------------------------------------------------
    for area_id, name, (x, y, w, h) in AREAS:
        it.zone("Areas", f"{area_id}", "location", x, y, w, h, locationId=LOCATION_ID, areaId=area_id, displayName=name, subtitle="Biblioteca da UNESP")
    for iid, variant, name, (x, y, w, h), dialogue in INTERACTIONS:
        props: dict[str, object] = {"interactionId": iid, "locationId": LOCATION_ID, "displayName": name, "dialogue": dialogue}
        if variant:
            props["variant"] = variant
        it.zone("Interactive", f"{iid}_{variant}" if variant else iid, "interactable", x, y, w, h, **props)

    it.zone("Transitions", "to_overworld", "scene_transition", ENTRANCE[0] - 1, H - 1, ENTRANCE[1] - ENTRANCE[0] + 3, 1, locationId=LOCATION_ID, targetScene="overworld", targetSpawn="unesp_library", enabled=True)
    # Area E: the hidden passage. Disabled: the scene opens it once `library.dungeonUnlocked`.
    sx, sy = SECRET_SHELF
    it.zone("Transitions", "to_dungeon", "scene_transition", sx, sy + 1, 2, 1, locationId=LOCATION_ID, targetScene="unesp_library_dungeon", targetSpawn="entrance", enabled=False)
    it.zone("LockedDoors", "dungeon_passage", "locked_door", sx, sy, 2, 2, doorId="dungeon_passage", requires="flag:library.dungeonUnlocked", interactionId="unesp_secret_shelf", targetScene="unesp_library_dungeon", targetSpawn="entrance")
    it.zone("LockedDoors", "archive_storage", "locked_door", 28, 1, 2, 2, doorId="archive_storage", requires="key:chave_deposito", interactionId="library_archive_door")

    it.point("Spawns", "entrance", "spawn", 17, 26, locationId=LOCATION_ID, facing="up", default=True)
    it.point("Spawns", "secret_shelf", "spawn", sx - 1, sy + 2, locationId=LOCATION_ID, facing="right")

    for npc_id, character, where, facing, pose, role, route in NPCS:
        x, y = npc_tile(where)
        extra: dict[str, object] = {"onFurniture": True} if pose == "sit" else {}
        it.point("NPCs", npc_id, "npc", x, y, characterId=character, facing=facing, behavior="route" if route else "idle", pose=pose, role=role, route=route, wanderRadius=0, **extra)
    for route_id, points in ROUTES.items():
        for order, (x, y, wait, facing) in enumerate(points):
            it.point("NpcRoutes", f"{route_id}_{order}", "route_point", x, y, routeId=route_id, order=order, waitMs=wait, facing=facing)

    for tid, k in LUIS_SEATS.items():
        x, y, _tw, chairs = TABLES[tid]
        dx, dy, facing = chairs[k]
        sid = f"{tid}:luis"
        it.point("Seats", sid, "seat", x + dx, y + dy, seatId=sid, facing=facing, pose="sit", occupant="luis", interactionId="library_study_table")
    it.point("Seats", "cabine:luis", "seat", CARRELS[1], 5, seatId="cabine:luis", facing="up", pose="sit", occupant="luis", interactionId="library_study_table")

    # Puzzle objects and collectibles: hooks for the future quest (nothing active yet).
    it.zone("PuzzleObjects", "catalogo", "puzzle_object", 1, 18, 3, 1, puzzleId="catalogo", kind="catalog_clue", enabled=False)
    it.zone("PuzzleObjects", "livro_misterioso", "puzzle_object", 29, 7, 2, 1, puzzleId="passagem_secreta", kind="key_item", order=1, enabled=False)
    it.zone("PuzzleObjects", "estante_estranha", "puzzle_object", sx, sy, 2, 2, puzzleId="passagem_secreta", kind="movable_shelf", order=2, enabled=False)
    it.zone("Collectibles", "ficha_antiga", "collectible", 27, 8, 1, 1, collectibleType="clue", itemId="ficha_antiga", enabled=False)

    for k, (kind, x, y) in enumerate(LIGHTS):
        it.objects["Lighting"].append(TiledObject(f"{kind}_{k}", "light", x * T, y * T, point=True, properties={"kind": kind}))
    return it, it.finalize()


__all__ = ["LIGHTS", "MAP_ID", "OBJECT_LAYERS", "TILE_LAYERS", "build_interior"]
