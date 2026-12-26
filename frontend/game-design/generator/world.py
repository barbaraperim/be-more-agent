"""Layout of the Be More Affection overworld (160 x 256 tiles of 16 px).

Relative placement follows the hand-drawn draft:

    NW  Restaurante Peruano
    W   Residencial Up Club (Luís)   |  Villa Borghese (heart-shaped, N-S)  |  E  Golden Park (Babi)
    S-centre  UBA Taverna (location id bar_uba)
    SE  UNESP Câmpus Bauru

Everything is expressed in tile coordinates. `World` keeps semantic grids (terrain kinds,
roads, solids, sprites) and only turns them into tile ids in `finalize()`.
"""

from __future__ import annotations

import math
import random
from collections.abc import Iterable

import sprites as S
import tiles as TL
from pixel import rgb
from tiled_io import TILE, TiledObject, TileMap, Tileset

W, H = 160, 256
Cell = tuple[int, int]

TILE_LAYERS = [
    "Ground",
    "Terrain",
    "Roads",
    "Vegetation",
    "Buildings",
    "Decorations",
    "AbovePlayer",
    "Collisions",
]
OBJECT_LAYERS = ["Locations", "Interactive", "Entrances", "Transitions", "Spawns", "Discovery"]

SOLID_TERRAIN = {"water", "pool", "hedge"} | {f"flowerbed{i}" for i in range(5)}


class World:
    def __init__(self) -> None:
        self.ts = Tileset("overworld-tiles")
        TL.register_wangsets(self.ts)
        self.collision_gid = self.ts.gid(TL.collision_tile(), collision=True)
        self.rng = random.Random(20261127)

        self.terrain: dict[Cell, str] = {}
        self.terrain_deco: dict[Cell, int] = {}
        self.hedge: set[Cell] = set()
        self.fences: dict[Cell, str] = {}
        self.asphalt: set[Cell] = set()
        self.road_rects: list[tuple[int, int, int, int, str]] = []
        self.sidewalk: set[Cell] = set()
        self.no_sidewalk: set[Cell] = set()
        self.calcada: set[Cell] = set()
        self.crosswalk: dict[Cell, tuple[str, int]] = {}
        self.lawn: set[Cell] = set()
        self.solid: set[Cell] = set()
        self.reserved: set[Cell] = set()
        self.cells: dict[str, dict[Cell, int]] = {name: {} for name in TILE_LAYERS}
        self.objects: dict[str, list[TiledObject]] = {name: [] for name in OBJECT_LAYERS}
        self._sprite_cache: dict[bytes, list[list[int]]] = {}

    # --- geometry helpers --------------------------------------------------------------
    @staticmethod
    def rect(x: int, y: int, w: int, h: int) -> list[Cell]:
        return [(cx, cy) for cy in range(y, y + h) for cx in range(x, x + w)]

    @staticmethod
    def ellipse(cx: float, cy: float, rx: float, ry: float) -> list[Cell]:
        out = []
        for y in range(int(cy - ry) - 1, int(cy + ry) + 2):
            for x in range(int(cx - rx) - 1, int(cx + rx) + 2):
                if ((x + 0.5 - cx) / rx) ** 2 + ((y + 0.5 - cy) / ry) ** 2 <= 1:
                    out.append((x, y))
        return out

    @staticmethod
    def inb(c: Cell) -> bool:
        return 0 <= c[0] < W and 0 <= c[1] < H

    def set_terrain(self, cells: Iterable[Cell], kind: str, deco: int = 0) -> None:
        for c in cells:
            if self.inb(c):
                self.terrain[c] = kind
                if deco:
                    self.terrain_deco[c] = deco
                else:
                    self.terrain_deco.pop(c, None)

    def clear_terrain(self, cells: Iterable[Cell]) -> None:
        for c in cells:
            self.terrain.pop(c, None)
            self.terrain_deco.pop(c, None)

    def path(self, points: list[tuple[float, float]], width: float, kind: str = "gravel") -> list[Cell]:
        """Smooth (Catmull-Rom) path through `points`, stamped `width` tiles wide."""
        pts = [points[0], *points, points[-1]]
        r = width / 2
        out: set[Cell] = set()
        for i in range(1, len(pts) - 2):
            p0, p1, p2, p3 = pts[i - 1], pts[i], pts[i + 1], pts[i + 2]
            steps = max(4, int(math.dist(p1, p2) * 4))
            for s in range(steps + 1):
                t = s / steps
                x = 0.5 * (
                    2 * p1[0]
                    + (-p0[0] + p2[0]) * t
                    + (2 * p0[0] - 5 * p1[0] + 4 * p2[0] - p3[0]) * t * t
                    + (-p0[0] + 3 * p1[0] - 3 * p2[0] + p3[0]) * t**3
                )
                y = 0.5 * (
                    2 * p1[1]
                    + (-p0[1] + p2[1]) * t
                    + (2 * p0[1] - 5 * p1[1] + 4 * p2[1] - p3[1]) * t * t
                    + (-p0[1] + 3 * p1[1] - 3 * p2[1] + p3[1]) * t**3
                )
                for cy in range(int(y - r) - 1, int(y + r) + 2):
                    for cx in range(int(x - r) - 1, int(x + r) + 2):
                        if math.hypot(cx + 0.5 - x, cy + 0.5 - y) <= r:
                            out.add((cx, cy))
        cells = [c for c in out if self.inb(c)]
        self.set_terrain(cells, kind)
        return cells

    # --- roads ---------------------------------------------------------------------------
    def road(self, x: int, y: int, w: int, h: int) -> None:
        orient = "h" if w > h else "v"
        self.road_rects.append((x, y, w, h, orient))
        self.asphalt.update(c for c in self.rect(x, y, w, h) if self.inb(c))

    def roundabout(self, cx: float, cy: float, r_out: float, r_in: float) -> list[Cell]:
        island = []
        for c in self.ellipse(cx, cy, r_out, r_out):
            d = math.hypot(c[0] + 0.5 - cx, c[1] + 0.5 - cy)
            if d > r_in:
                self.asphalt.add(c)
            else:
                self.asphalt.discard(c)
                self.no_sidewalk.add(c)
                island.append(c)
        return island

    def zebra(self, x: int, y: int, orient: str, length: int) -> None:
        """Crosswalk: `orient` h = across a horizontal road starting at (x, y) going down."""
        for i in range(length):
            for half in (0, 1):
                c = (x + half, y + i) if orient == "h" else (x + i, y + half)
                self.crosswalk[c] = (orient, half)

    def build_sidewalks(self) -> None:
        for (x, y) in list(self.asphalt):
            for dx in (-1, 0, 1):
                for dy in (-1, 0, 1):
                    c = (x + dx, y + dy)
                    if self.inb(c) and c not in self.asphalt and c not in self.no_sidewalk:
                        self.sidewalk.add(c)

    # --- sprites -------------------------------------------------------------------------
    def _grid(self, sp: S.Sprite) -> list[list[int]]:
        key = sp.cv.im.tobytes() + bytes(f"{sp.cv.w}x{sp.cv.h}", "ascii")
        grid = self._sprite_cache.get(key)
        if grid is None:
            grid = self.ts.sprite(sp.cv)
            self._sprite_cache[key] = grid
        return grid

    def ground_blocked(self, c: Cell, respect_reserved: bool = True) -> bool:
        return (
            c in self.asphalt
            or c in self.sidewalk
            or c in self.calcada
            or c in self.terrain
            or c in self.hedge
            or c in self.fences
            or (respect_reserved and c in self.reserved)
        )

    def place(self, sp: S.Sprite, x: int, y: int, strict: bool = True, spacing: bool = False) -> bool:
        """Put a sprite with its top-left tile at (x, y).

        strict=True raises on any layer conflict (hand-placed landmarks). strict=False skips
        the sprite instead, and also refuses to put solid cells on roads, paths or other
        solids. spacing=True (used by `scatter`) additionally keeps a free ring around solid
        cells and respects reserved areas, so random props never seal off a walkway.
        """
        grid = self._grid(sp)
        todo = []
        for ty, row in enumerate(grid):
            for tx, gid in enumerate(row):
                c = (x + tx, y + ty)
                solid = sp.solid(tx, ty)
                if not gid and not solid:
                    continue
                layer = "AbovePlayer" if ty < sp.above else sp.layer
                ok = self.inb(c) and not (gid and c in self.cells[layer])
                if not strict and ok:
                    if solid and (c in self.solid or self.ground_blocked(c, respect_reserved=spacing)):
                        ok = False
                    if spacing and ty >= sp.above and self.ground_blocked(c):
                        ok = False
                    if spacing and ty < sp.above and c in self.reserved:
                        ok = False
                    if solid and spacing and self._near_solid(c, x, y, sp):
                        ok = False
                if not ok:
                    if strict:
                        raise ValueError(f"cannot place sprite at {x},{y}: conflict at {c} ({layer})")
                    return False
                todo.append((c, layer, gid, solid))
        for c, layer, gid, solid in todo:
            if gid:
                self.cells[layer][c] = gid
            if solid:
                self.solid.add(c)
        return True

    def _near_solid(self, c: Cell, x: int, y: int, sp: S.Sprite) -> bool:
        for dx in (-1, 0, 1):
            for dy in (-1, 0, 1):
                n = (c[0] + dx, c[1] + dy)
                inside = 0 <= n[0] - x < sp.tw and 0 <= n[1] - y < sp.th
                if not inside and n in self.solid:
                    return True
        return False

    def scatter(
        self,
        area: Iterable[Cell],
        count: int,
        makers: list,
        attempts: int = 30,
    ) -> int:
        area = [c for c in area if self.inb(c)]
        placed = 0
        for _ in range(count * attempts):
            if placed >= count or not area:
                break
            x, y = self.rng.choice(area)
            sp = self.rng.choice(makers)()
            # anchor = the sprite's solid base; shift so the base sits on the chosen cell
            if self.place(sp, x - sp.tw // 2, y - sp.th + 1, strict=False, spacing=True):
                placed += 1
        return placed

    # --- objects -------------------------------------------------------------------------
    def obj(self, layer: str, obj: TiledObject) -> TiledObject:
        self.objects[layer].append(obj)
        return obj

    def zone(
        self,
        layer: str,
        name: str,
        type_: str,
        x: float,
        y: float,
        w: float,
        h: float,
        **props: object,
    ) -> TiledObject:
        dialogue, title = props.get("dialogue"), props.get("displayName")
        if isinstance(dialogue, str) and dialogue.split("|", 1)[0] == title:
            props["dialogue"] = dialogue.split("|", 1)[1]  # the title is shown in the name tab
        if layer in ("Entrances", "Interactive"):
            self.reserved.update(self.rect(int(x) - 1, int(y) - 1, int(w) + 2, int(h) + 2))
        return self.obj(layer, TiledObject(name, type_, x * TILE, y * TILE, w * TILE, h * TILE, properties=dict(props)))

    # --- finalize ------------------------------------------------------------------------
    def finalize(self) -> TileMap:
        tm = TileMap(W, H)
        tm.properties = {
            "title": "Be More Affection — Overworld",
            "defaultSpawn": "luis_apartment",
        }
        layers = {}
        for name in TILE_LAYERS:
            props: dict[str, object] = {}
            if name == "Collisions":
                props = {"collides": True}
            if name == "AbovePlayer":
                props = {"abovePlayer": True}
            layers[name] = tm.tile_layer(name, visible=name != "Collisions", properties=props)
        for name in OBJECT_LAYERS:
            tm.object_layer(name, objects=self.objects[name])

        ground_cache: dict[tuple, int] = {}

        def cached(key: tuple, make) -> int:
            gid = ground_cache.get(key)
            if gid is None:
                gid = self.ts.gid(make())
                ground_cache[key] = gid
            return gid

        rng = random.Random(7)
        weights = [0] * 50 + [1] * 25 + [2] * 13 + [3] * 6 + [4] * 3 + [5] * 3
        for y in range(H):
            for x in range(W):
                c = (x, y)
                if c in self.lawn:
                    stripe = (x // 2) % 2
                    tm.set("Ground", x, y, cached(("lawn", stripe), lambda s=stripe: TL.lawn(s)))
                else:
                    v = rng.choice(weights)
                    tm.set("Ground", x, y, cached(("grass", v), lambda v=v: TL.grass(v)))

        # Terrain (blob autotiles)
        for c, kind in self.terrain.items():
            mask = 0
            for bit, dx, dy in TL.DIRS:
                n = (c[0] + dx, c[1] + dy)
                if not self.inb(n) or self.terrain.get(n) == kind:
                    mask |= bit
            mask = TL.normalize(mask)
            deco = self.terrain_deco.get(c, 0)
            if kind.startswith("flowerbed"):
                key = ("blob", "flowerbed", mask, int(kind[-1]))
                gid = cached(key, lambda m=mask, k=kind: TL.blob("flowerbed", m, int(k[-1])))
            else:
                key = ("blob", kind, mask, deco)
                gid = cached(key, lambda m=mask, k=kind, d=deco: TL.blob(k, m, d))
            tm.set("Terrain", c[0], c[1], gid)
            if kind in SOLID_TERRAIN:
                self.solid.add(c)

        for c in self.cells["Terrain"]:
            tm.set("Terrain", c[0], c[1], self.cells["Terrain"][c])

        # Roads
        lines = self._lane_lines()
        for c in self.asphalt:
            if c in self.crosswalk:
                o, half = self.crosswalk[c]
                gid = cached(("cw", o, half), lambda o=o, h=half: TL.crosswalk(o, h))
            elif c in lines:
                k = lines[c]
                gid = cached(("line", k), lambda k=k: TL.asphalt_line(k))
            else:
                v = (c[0] * 7 + c[1] * 13) % 3
                gid = cached(("asphalt", v), lambda v=v: TL.asphalt(v))
            tm.set("Roads", c[0], c[1], gid)
        walkish = self.asphalt | self.sidewalk
        for c in self.sidewalk:
            curb = border = 0
            for bit, dx, dy in ((1, 0, -1), (4, 0, 1), (8, -1, 0), (2, 1, 0)):
                n = (c[0] + dx, c[1] + dy)
                tbit = {1: TL.N, 4: TL.S, 8: TL.W, 2: TL.E}[bit]
                if n in self.asphalt:
                    curb |= tbit
                elif self.inb(n) and n not in walkish and n not in self.calcada:
                    border |= tbit
            gid = cached(("walk", curb, border), lambda a=curb, b=border: TL.sidewalk(a, b))
            tm.set("Roads", c[0], c[1], gid)
        px_, py_ = TL.CALCADA_PERIOD
        for c in self.calcada:
            k = (c[0] % px_, c[1] % py_)
            tm.set("Roads", c[0], c[1], cached(("calc", k), lambda k=k: TL.calcada(*k)))

        # Hedges (vegetation, solid)
        for c in self.hedge:
            mask = 0
            for bit, dx, dy in TL.DIRS:
                if (c[0] + dx, c[1] + dy) in self.hedge:
                    mask |= bit
            mask = TL.normalize(mask)
            tm.set("Vegetation", c[0], c[1], cached(("hedge", mask), lambda m=mask: TL.blob("hedge", m)))
            self.solid.add(c)

        # Fences & walls (buildings, solid)
        for c, kind in self.fences.items():
            m4 = 0
            for bit, dx, dy in ((1, 0, -1), (2, 1, 0), (4, 0, 1), (8, -1, 0)):
                if self.fences.get((c[0] + dx, c[1] + dy)) == kind:
                    m4 |= bit
            tm.set("Buildings", c[0], c[1], cached(("fence", kind, m4), lambda k=kind, m=m4: S.fence(k, m)))
            self.solid.add(c)

        for name in ("Vegetation", "Buildings", "Decorations", "AbovePlayer"):
            for c, gid in self.cells[name].items():
                tm.set(name, c[0], c[1], gid)

        for c in self.solid:
            if self.inb(c):
                tm.set("Collisions", c[0], c[1], self.collision_gid)
        return tm

    def _lane_lines(self) -> dict[Cell, str]:
        lines: dict[Cell, str] = {}
        horiz_cells = set()
        vert_cells = set()
        for x, y, w, h, o in self.road_rects:
            (horiz_cells if o == "h" else vert_cells).update(self.rect(x, y, w, h))
        junction = horiz_cells & vert_cells

        def near_junction(c: Cell) -> bool:
            return any((c[0] + dx, c[1] + dy) in junction for dx in range(-1, 2) for dy in range(-1, 2))

        for x, y, w, h, o in self.road_rects:
            if o == "h" and h == 4:
                for cx in range(x, x + w):
                    for cy, k in ((y + 1, "n"), (y + 2, "s")):
                        c = (cx, cy)
                        if c in self.asphalt and c not in vert_cells and not near_junction(c):
                            lines[c] = k
            elif o == "v" and w == 4:
                for cy in range(y, y + h):
                    for cx, k in ((x + 1, "w"), (x + 2, "e")):
                        c = (cx, cy)
                        if c in self.asphalt and c not in horiz_cells and not near_junction(c):
                            lines[c] = k
        return lines


# ===================================================================================
# The town
# ===================================================================================

MANTA = [rgb("c8303a"), rgb("f1c232"), rgb("2e8b57"), rgb("e05a9a")]


def heart_polygon() -> list[tuple[float, float]]:
    """A fuller-than-classic heart, lobes to the north, tip to the south (tile coords)."""
    pts = []
    for i in range(240):
        t = i / 240 * 2 * math.pi
        s = math.sin(t)
        x = 16 * math.copysign(abs(s) ** 2.0, s)
        y = 13 * math.cos(t) - 5 * math.cos(2 * t) - 2 * math.cos(3 * t) - math.cos(4 * t)
        pts.append((x, y))
    xs = [p[0] for p in pts]
    ys = [p[1] for p in pts]
    x0, x1, y0, y1 = min(xs), max(xs), min(ys), max(ys)
    return [(47.5 + (x - x0) / (x1 - x0) * 62, 46 + (y1 - y) / (y1 - y0) * 110) for x, y in pts]


def point_in_poly(px: float, py: float, poly: list[tuple[float, float]]) -> bool:
    inside = False
    n = len(poly)
    for i in range(n):
        x1, y1 = poly[i]
        x2, y2 = poly[(i + 1) % n]
        if (y1 > py) != (y2 > py) and px < (x2 - x1) * (py - y1) / (y2 - y1) + x1:
            inside = not inside
    return inside


def build_world() -> World:
    w = World()
    roads(w)
    heart = villa_borghese(w)
    peruvian_restaurant(w)
    up_club(w)
    golden_park(w)
    bar_uba(w)
    unesp(w)
    town_fillers(w, heart)
    borders(w)
    discovery(w, heart)
    return w


# --- world map: discovery zones and fast-travel arrival points ---------------------------
def discover_zone(w: World, name: str, location_id: str, x: int, y: int, wd: int, ht: int) -> None:
    """Walking into this rect discovers `location_id` (placed at entrances, not on streets)."""
    w.obj(
        "Discovery",
        TiledObject(name, "discovery", x * TILE, y * TILE, wd * TILE, ht * TILE, properties={"locationId": location_id}),
    )


def discovery(w: World, heart: set[Cell]) -> None:
    discover_zone(w, "discover_luis_apartment", "luis_apartment", 17, 56, 7, 5)
    discover_zone(w, "discover_peruvian_restaurant", "peruvian_restaurant", 13, 16, 8, 4)
    discover_zone(w, "discover_babi_apartment", "babi_apartment", 126, 94, 9, 5)
    discover_zone(w, "discover_bar_uba", "bar_uba", 72, 174, 14, 4)
    discover_zone(w, "discover_unesp_portaria", "unesp", 84, 205, 9, 6)
    discover_zone(w, "discover_unesp_salas", "unesp", 107, 223, 8, 4)
    # Villa Borghese: just inside each park gate (walking along the outside road does nothing).
    cx, cy = 78, 100
    clusters: list[list[Cell]] = []
    for g in sorted(w.villa_gates):
        for cl in clusters:
            if any(abs(g[0] - c[0]) <= 2 and abs(g[1] - c[1]) <= 2 for c in cl):
                cl.append(g)
                break
        else:
            clusters.append([g])
    for i, cl in enumerate(clusters):
        gx = sum(c[0] for c in cl) / len(cl)
        gy = sum(c[1] for c in cl) / len(cl)
        d = math.hypot(cx - gx, cy - gy) or 1
        ix, iy = gx + (cx - gx) / d * 3, gy + (cy - gy) / d * 3
        discover_zone(w, f"discover_villa_gate_{i}", "villa_borghese", round(ix) - 3, round(iy) - 3, 7, 7)
    # The south gate, by the fountain path (BMO Transit's Villa Sul station arrives here).
    spawn(w, "villa_borghese_gate", 78, 157, "up")
    # BMO Transit's second Villa station, north of the park (by the Rua do Norte).
    spawn(w, "villa_borghese_north", 74, 43, "down")
    # Fast travel to the park arrives in the Piazza di Siena, in front of the wine stand
    # (drawn at runtime on tiles 69-71 x 101-102, cartography/stories.ts WINE_STAND).
    spawn(w, "villa_borghese_wine", 70, 104, "up")


# --- roads ------------------------------------------------------------------------------
def roads(w: World) -> None:
    w.road(0, 34, W, 4)  # Rua do Norte, along the restaurant & houses
    w.road(40, 34, 4, 168)  # Av. Getúlio Vargas (west of the park)
    w.road(114, 34, 4, 168)  # Av. Nações Unidas (east of the park)
    w.road(0, 90, 40, 4)  # Rua do Up Club
    w.road(118, 128, 42, 4)  # Rua Golden Park
    w.road(0, 162, W, 4)  # Rua do Bar
    w.road(0, 198, W, 4)  # Av. Eng. Luiz Edmundo Carrijo Coube
    w.road(90, 202, 4, 22)  # campus entry road (through Portaria 1)
    w.road(97, 226, 60, 4)  # campus internal avenue
    island1 = w.roundabout(91.5, 228, 6.5, 3.2)
    island2 = w.roundabout(115.5, 199.5, 6.5, 3.2)  # Carrijo Coube x Nações Unidas
    for island in (island1, island2):
        ring = [c for c in island if any(n not in island for n in ((c[0] + 1, c[1]), (c[0] - 1, c[1]), (c[0], c[1] + 1), (c[0], c[1] - 1)))]
        w.set_terrain(ring, "flowerbed1")
    for cx, cy in ((91, 227), (115, 199)):
        w.place(S.palm(cx), cx - 1, cy - 2, strict=False)
    # crosswalks at park gates and between districts
    w.zebra(40, 83, "v", 4)
    w.zebra(40, 111, "v", 4)
    w.zebra(114, 89, "v", 4)
    w.zebra(77, 162, "h", 4)
    w.zebra(77, 198, "h", 4)
    w.zebra(18, 90, "h", 4)
    w.zebra(130, 34, "h", 4)
    w.build_sidewalks()


# --- Villa Borghese ------------------------------------------------------------------
def villa_borghese(w: World) -> set[Cell]:
    poly = heart_polygon()
    heart = {(x, y) for y in range(40, 160) for x in range(40, 120) if point_in_poly(x + 0.5, y + 0.5, poly)}

    # Paths first (they decide where the gates are)
    spine = w.path(
        [(78, 39), (78, 60), (79, 70), (81, 78), (81, 88), (83, 96), (84, 106), (81, 114), (78, 121)],
        3,
    )
    south = w.path([(78, 128), (78, 136), (78, 146), (78, 154), (78, 161)], 3)
    west = w.path([(44, 85), (50, 85), (56, 90), (64, 92), (72, 92), (81, 91)], 2)
    east = w.path([(112, 90), (106, 90)], 3)
    sw = w.path([(44, 113), (54, 113), (62, 117), (70, 121), (76, 123)], 2)
    nw_loop = w.path([(79, 72), (70, 68), (62, 62), (56, 56), (52, 64), (54, 74), (60, 77), (70, 76), (79, 76)], 2)
    ne_loop = w.path([(80, 72), (88, 66), (94, 64), (100, 60), (104, 68), (104, 76), (104, 82)], 2)
    siena_ring = w.path(
        [(70, 95.5), (60, 97), (58.5, 102), (61, 107), (70, 108.5), (79, 107), (82, 102), (80, 97), (70, 95.5)],
        2,
    )
    for cells in (spine, south, west, east, sw, nw_loop, ne_loop, siena_ring):
        w.reserved.update(cells)

    # Piazzas
    goethe_piazza = w.ellipse(78, 125, 6, 4.5)
    fountain_piazza = w.ellipse(78, 140, 7, 5)
    diana_piazza = w.ellipse(94, 61, 5, 4)
    w.set_terrain(goethe_piazza + fountain_piazza + diana_piazza, "gravel")
    w.reserved.update(goethe_piazza + fountain_piazza + diana_piazza)

    # Boundary hedge (8-connected so diagonals stay continuous), open only where a path
    # crosses from outside the heart: those are the park gates.
    path_cells = set(w.terrain)
    boundary = set()
    for c in heart:
        if any((c[0] + dx, c[1] + dy) not in heart for dx in (-1, 0, 1) for dy in (-1, 0, 1)):
            boundary.add(c)
    outside_path = {c for c in path_cells if c not in heart}
    gates = set()
    for c in boundary:
        if c in path_cells and any((c[0] + dx, c[1] + dy) in outside_path for dx in range(-2, 3) for dy in range(-2, 3)):
            gates.add(c)
    w.villa_gates = gates
    for c in boundary:
        near_gate = any((c[0] + dx, c[1] + dy) in gates for dx in (-1, 0, 1) for dy in (-1, 0, 1))
        if not near_gate and c not in path_cells:
            w.hedge.add(c)

    # Laghetto with the Temple of Aesculapius on its island + a little pier
    lake = w.ellipse(64, 84, 10.5, 6.5)
    w.set_terrain(lake, "water")
    island = w.rect(61, 81, 6, 4)
    w.clear_terrain(island)
    w.solid.update(island)
    w.place(S.temple_aesculapius(), 62, 79)
    pier = w.rect(64, 88, 2, 3)
    w.set_terrain(pier, "deck")
    w.reserved.update(pier)
    w.place(S.swan(), 57, 84)
    w.place(S.swan(), 70, 86)
    w.place(S.swan(), 59, 81)
    w.place(S.rowboat(), 68, 80)

    # Piazza di Siena: sand arena framed by umbrella pines
    arena = w.ellipse(70, 102, 9.5, 4.5)
    w.set_terrain(arena, "sand")
    for c in arena[:: 7]:
        w.terrain_deco[c] = 1
    w.reserved.update(arena)
    for x, y in ((56, 92), (64, 90 + 20), (74, 111), (84, 98), (85, 108), (57, 108)):
        w.place(S.umbrella_pine(x + y), x - 1, y - 3, strict=False, spacing=True)

    # Galleria Borghese (Casino Nobile), marble piazza and Italian parterre
    w.place(S.galleria_borghese(), 90, 80)
    piazza = w.rect(87, 88, 18, 4)
    w.set_terrain(piazza, "marble")
    for c in w.rect(94, 89, 4, 2):
        w.terrain_deco[c] = 1
    w.reserved.update(piazza)
    parterre = w.rect(88, 92, 16, 10)
    w.lawn.update(parterre)
    w.reserved.update(parterre)
    for bx, by in ((89, 93), (99, 93), (89, 98), (99, 98)):
        bed = w.rect(bx, by, 4, 3)
        for c in bed:
            if c[0] in (bx, bx + 3) or c[1] in (by, by + 2):
                w.hedge.add(c)
        w.set_terrain(w.rect(bx + 1, by + 1, 2, 1), f"flowerbed{(bx + by) % 4}")
    w.place(S.fountain(big=False), 95, 95)
    w.set_terrain(w.rect(94, 92, 4, 3), "gravel")
    w.set_terrain(w.rect(95, 97, 2, 5), "gravel")
    for sx in (87, 104):
        w.place(S.statue("urn"), sx, 92)
        w.place(S.statue("figure"), sx, 97)

    # Goethe monument with a dark backdrop of cypresses, like in Rome
    w.place(S.goethe_statue(), 77, 119)
    for cx in (72, 74, 82, 84):
        w.place(S.cypress(cx), cx, 116, strict=False)
    w.place(S.bench("h"), 73, 127)
    w.place(S.bench("h"), 81, 127)
    w.place(S.lamp(), 75, 121)
    w.place(S.lamp(), 81, 121)

    # Fontana dei Cavalli Marini
    w.place(S.fountain(big=True), 76, 137)
    w.place(S.bench("v"), 72, 138)
    w.place(S.bench("v"), 83, 138)

    # Tempietto di Diana in the north-east lobe
    w.place(S.tempietto_diana(), 93, 56)

    # Marble busts along the spine (like the Pincio)
    for i, y in enumerate(range(44, 68, 5)):
        w.place(S.statue("bust" if i % 2 == 0 else "figure"), 75, y, strict=False)
        w.place(S.statue("figure" if i % 2 == 0 else "bust"), 81, y, strict=False)
    for x, y in ((77, 79), (85, 84), (86, 104), (80, 110)):
        w.place(S.lamp(), x, y, strict=False)
    for x, y in ((53, 59), (59, 72), (97, 66), (101, 75), (66, 93), (74, 93)):
        w.place(S.bench("h"), x, y, strict=False)
    for x, y in ((57, 61), (66, 71), (90, 69), (102, 64), (60, 114), (66, 122)):
        w.place(S.statue("figure" if (x + y) % 2 else "urn"), x, y, strict=False)

    # Hedged garden rooms and flowerbeds in the lobes
    for c in w.ellipse(64, 66, 3, 2):
        if c not in w.reserved:
            w.set_terrain([c], "flowerbed2")
    for c in w.ellipse(97, 72, 2.5, 1.5):
        if c not in w.reserved:
            w.set_terrain([c], "flowerbed0")

    # Trees: umbrella pines dominate, with holm-oak-like greens and a few cypresses
    w.scatter(heart, 70, [lambda: S.umbrella_pine(w.rng.randrange(9))], attempts=60)
    w.scatter(heart, 30, [lambda: S.round_tree("deep", w.rng.randrange(5)), lambda: S.round_tree("green", w.rng.randrange(5))])
    w.scatter(heart, 12, [lambda: S.cypress(w.rng.randrange(5))])
    w.scatter(heart, 25, [lambda: S.bush(w.rng.choice(["green", "pink", "white"]), w.rng.randrange(4))])

    # --- objects ---
    w.obj(
        "Locations",
        TiledObject(
            "Villa Borghese",
            "location",
            0,
            0,
            polygon=[(x * TILE, y * TILE) for x, y in poly[::4]],
            properties={"locationId": "villa_borghese", "displayName": "Villa Borghese", "subtitle": "Parco dei Giardini"},
        ),
    )
    w.zone(
        "Interactive",
        "goethe_statue",
        "interactable",
        76,
        123,
        5,
        1,
        interactionId="goethe_statue",
        locationId="villa_borghese",
        displayName="Monumento a Goethe",
        landmark=True,
        dialogue="Monumento a Goethe|Um Goethe de mármore no alto do pedestal, cercado por personagens das suas obras.|Alguém deixou um coraçãozinho de papel aos pés dele. ♥|(A special memory will unlock here later.)",
    )
    w.zone(
        "Interactive",
        "temple_aesculapius",
        "interactable",
        64,
        88,
        2,
        1,
        interactionId="temple_aesculapius",
        locationId="villa_borghese",
        displayName="Tempio di Esculapio",
        landmark=True,
        dialogue="Tempio di Esculapio|Um pequeno templo jônico na ilhota do Laghetto.|Cisnes deslizam por perto. Um barquinho bate de leve na margem.",
    )
    w.zone(
        "Interactive",
        "fontana_cavalli_marini",
        "interactable",
        75,
        141,
        6,
        1,
        interactionId="fontana_cavalli_marini",
        locationId="villa_borghese",
        displayName="Fontana dei Cavalli Marini",
        dialogue="Fontana dei Cavalli Marini|Quatro cavalos-marinhos saltam da água. Os respingos refrescam o rosto.",
    )
    w.zone(
        "Interactive",
        "tempietto_diana",
        "interactable",
        93,
        60,
        3,
        1,
        interactionId="tempietto_diana",
        locationId="villa_borghese",
        displayName="Tempietto di Diana",
        dialogue="Tempietto di Diana|Um templozinho redondo escondido entre os pinheiros. Um bom lugar para segredos.",
    )
    w.zone(
        "Interactive",
        "piazza_di_siena",
        "interactable",
        60,
        101,
        1,
        2,
        interactionId="piazza_di_siena",
        locationId="villa_borghese",
        displayName="Piazza di Siena",
        dialogue="Piazza di Siena|Um oval de areia cercado por pinheiros-mansos. Na primavera, tem corrida de cavalos aqui.",
    )
    w.zone(
        "Entrances",
        "galleria_borghese_door",
        "entrance",
        95,
        88,
        2,
        1,
        locationId="villa_borghese",
        displayName="Galleria Borghese",
        targetScene="interior:galleria_borghese",
        targetSpawn="galleria_borghese",
        dialogue="Galleria Borghese|As portas do museu estão fechadas por enquanto. Pelo vidro, dá para ver mármore e ouro.|(Os interiores chegam numa próxima atualização.)",
    )
    w.zone("Transitions", "to_galleria_borghese", "scene_transition", 95, 87, 2, 1, locationId="villa_borghese", targetScene="interior:galleria_borghese", targetSpawn="entrance", enabled=False)
    spawn(w, "villa_borghese", 78, 74, "down")
    return heart


# --- Restaurante Peruano --------------------------------------------------------------
def peruvian_restaurant(w: World) -> None:
    # building centred on x=16.5; patio in front, hedged, with a terracotta walk to the street
    w.place(S.peruvian_restaurant(), 12, 9)
    patio = w.rect(7, 16, 20, 9)
    w.set_terrain(patio + w.rect(15, 25, 4, 8), "terracotta")
    w.reserved.update(patio)
    for x in range(6, 28):
        if not 15 <= x <= 18:
            w.hedge.add((x, 25))
    for y in range(16, 26):
        w.hedge.add((6, y))
        w.hedge.add((27, y))
    for x, y in ((8, 18), (11, 21), (8, 22), (21, 18), (24, 18), (22, 22)):
        w.place(S.cafe_table(MANTA), x, y)
    for x, kind in ((7, "pink"), (10, "cactus"), (13, "red"), (20, "yellow"), (23, "cactus"), (26, "pink")):
        w.place(S.cactus_pot() if kind == "cactus" else S.flower_pot(kind, big=True), x, 16)
    w.place(S.swing_sign("CE|VI|CHE", rgb("2f3a3a"), rgb("f4f1e8")), 19, 22)
    for x in (14, 19):
        w.place(S.lamp("classic"), x, 25)
    # kitchen garden & flowers around the building
    w.set_terrain(w.rect(4, 10, 6, 3), "flowerbed0")
    w.set_terrain(w.rect(24, 10, 6, 3), "flowerbed1")
    w.set_terrain(w.rect(9, 27, 4, 2), "flowerbed3")
    w.set_terrain(w.rect(21, 27, 4, 2), "flowerbed3")
    for x, y in ((3, 18), (30, 18), (3, 23), (30, 23)):
        w.place(S.round_tree("ipe_pink" if y == 18 else "green", x), x - 1, y - 1, strict=False)
    w.zone("Locations", "Restaurante Peruano", "location", 2, 4, 32, 29, locationId="peruvian_restaurant", displayName="Restaurante Peruano", subtitle="Sabores do Peru")
    w.zone(
        "Entrances",
        "peruvian_restaurant_door",
        "entrance",
        16,
        16,
        2,
        1,
        locationId="peruvian_restaurant",
        displayName="Restaurante Peruano",
        targetScene="peruvian_restaurant",
        targetSpawn="entrance",
        dialogue="Restaurante Peruano|Cheiro de ceviche, de lomo saltado e de chicha morada... Uma lanterna quente ilumina o portão.",
    )
    w.zone("Transitions", "to_peruvian_restaurant", "scene_transition", 16, 15, 2, 1, locationId="peruvian_restaurant", targetScene="peruvian_restaurant", targetSpawn="entrance", enabled=True)
    # Exit from the restaurant and fast-travel arrival: on the patio, just outside the gate.
    spawn(w, "peruvian_restaurant", 17, 18, "down")


# --- Residencial Up Club (Luís) --------------------------------------------------------
def up_club(w: World) -> None:
    x0, y0, x1, y1 = 4, 44, 36, 86
    for x in range(x0, x1 + 1):
        for y in (y0, y1):
            if not (y == y1 and 18 <= x <= 22):
                w.fences[(x, y)] = "wall"
    for y in range(y0, y1 + 1):
        w.fences[(x0, y)] = "wall"
        w.fences[(x1, y)] = "wall"
    inner = w.rect(x0 + 1, y0 + 1, x1 - x0 - 1, y1 - y0 - 1)
    w.reserved.update(inner)
    w.place(S.tower(6, 9, "upclub"), 7, 45)
    w.place(S.tower(6, 9, "upclub"), 27, 45)
    w.place(S.upclub_lobby(), 17, 53)
    drive = w.rect(19, 57, 3, 32)
    w.set_terrain(drive, "concrete")
    w.place(S.guardhouse("upclub"), 23, 84)
    # pool, deck and palms
    deck = w.rect(6, 63, 11, 10)
    w.set_terrain(deck, "deck")
    w.set_terrain(w.rect(8, 65, 7, 6), "pool")
    for c in w.rect(9, 66, 5, 4):
        w.terrain_deco[c] = 1 if (c[0] + c[1]) % 3 == 0 else 0
    w.set_terrain(w.rect(17, 66, 2, 3), "deck")
    for x, y in ((6, 74), (14, 74), (28, 64), (33, 72)):
        w.place(S.palm(x), x, y - 2)
    for bx in (25, 30):
        w.place(S.bench("h"), bx, 77)
    w.set_terrain(w.rect(24, 60, 10, 2), "flowerbed2")
    w.set_terrain(w.rect(7, 59, 6, 2), "flowerbed4")
    w.set_terrain(w.rect(22, 60, 2, 21), "concrete")
    w.set_terrain(w.rect(22, 80, 12, 2), "concrete")
    for x, y in ((24, 66), (31, 80)):
        w.place(S.round_tree("ipe_pink", x), x, y - 1, strict=False)
    w.place(S.round_tree("green", 3), 6, 79, strict=False)
    w.place(S.round_tree("jacaranda", 4), 10, 79, strict=False)
    w.place(S.lamp("modern"), 18, 74)
    w.place(S.lamp("modern"), 22, 64 - 4)
    w.place(S.flower_pot("red", big=True), 16, 57)
    w.place(S.flower_pot("red", big=True), 23, 57)
    w.zone("Locations", "Residencial Up Club", "location", 2, 42, 37, 47, locationId="luis_apartment", displayName="Residencial Up Club", subtitle="Apartamento do Guerreiro Luís")
    w.zone(
        "Entrances",
        "luis_apartment_door",
        "entrance",
        19,
        57,
        3,
        1,
        locationId="luis_apartment",
        displayName="Residencial Up Club",
        targetScene="luis_apartment_interior",
        targetSpawn="entrance",
        dialogue="Residencial Up Club|Lar doce lar do Guerreiro Luís.",
    )
    w.zone("Transitions", "to_luis_apartment", "scene_transition", 19, 56, 3, 1, locationId="luis_apartment", targetScene="luis_apartment_interior", targetSpawn="entrance", enabled=True)
    w.zone(
        "Interactive",
        "upclub_guardhouse",
        "interactable",
        22,
        86,
        1,
        2,
        interactionId="upclub_guardhouse",
        locationId="luis_apartment",
        displayName="Portaria",
        dialogue="Portaria|O porteiro acena. \"Bom dia, Luís! Bom passeio.\"",
    )
    spawn(w, "luis_apartment", 20, 59, "down", default=True)


# --- Golden Park (Babi) -------------------------------------------------------------------
def golden_park(w: World) -> None:
    x0, y0, x1, y1 = 121, 79, 156, 124
    for x in range(x0, x1 + 1):
        for y in (y0, y1):
            if not (y == y1 and 129 <= x <= 132):
                w.fences[(x, y)] = "golden_wall"
    for y in range(y0, y1 + 1):
        w.fences[(x0, y)] = "golden_wall"
        w.fences[(x1, y)] = "golden_wall"
    w.reserved.update(w.rect(x0 + 1, y0 + 1, x1 - x0 - 1, y1 - y0 - 1))
    w.place(S.tower(10, 8, "golden"), 126, 80)
    w.place(S.golden_entrance(), 127, 91)
    w.place(S.tower(6, 6, "golden"), 145, 84)
    walk = w.rect(129, 95, 4, 30) + w.rect(129, 125, 4, 2)
    w.set_terrain(walk, "marble")
    w.set_terrain(w.ellipse(131, 108, 6, 4), "marble")
    w.place(S.fountain(big=False), 130, 106)
    for bx, by, k in ((123, 98, 1), (135, 98, 1), (123, 114, 2), (135, 114, 2)):
        w.set_terrain(w.rect(bx, by, 5, 3), f"flowerbed{k}")
    for x, y in ((124, 104), (138, 104), (125, 120), (140, 120), (146, 100), (152, 108), (150, 116)):
        w.place(S.round_tree("ipe_yellow", x * y), x, y - 1, strict=False)
    for x, y in ((143, 94), (152, 94)):
        w.place(S.palm(x), x, y - 2, strict=False)
    w.place(S.bench("h"), 124, 110)
    w.place(S.bench("h"), 136, 110)
    w.place(S.guardhouse("golden"), 133, 122)
    for x in (128, 133):
        w.place(S.lamp("classic"), x, 101)
    w.zone("Locations", "Golden Park", "location", 119, 77, 40, 50, locationId="babi_apartment", displayName="Golden Park", subtitle="Apartamento da Princesa Babi")
    w.zone(
        "Entrances",
        "babi_apartment_door",
        "entrance",
        130,
        95,
        2,
        1,
        locationId="babi_apartment",
        displayName="Golden Park",
        targetScene="babi_apartment_interior",
        targetSpawn="entrance",
        dialogue="Golden Park|O prédio da Princesa Babi. A marquise dourada brilha na luz da tarde.",
    )
    w.zone("Transitions", "to_babi_apartment", "scene_transition", 130, 94, 2, 1, locationId="babi_apartment", targetScene="babi_apartment_interior", targetSpawn="entrance", enabled=True)
    spawn(w, "babi_apartment", 130, 97, "down")
    # BMO Transit's Golden Park stop, outside the condominium across the Rua Golden Park.
    spawn(w, "golden_park_gate", 132, 136, "down")


# --- UBA Taverna (location id `bar_uba`) --------------------------------------------------
UBA_X, UBA_Y = 70, 167  # top-left tile of the building (18x6)


def uba_courtyard() -> list[Cell]:
    """The irregular concrete courtyard in front of the tavern, with paths to the streets."""
    rng = random.Random(1987)  # local: the town's shared RNG must not shift
    cells: set[Cell] = set()
    cx, cy = 79.0, 180.5
    for y in range(172, 192):
        for x in range(54, 106):
            a = math.atan2(y + 0.5 - cy, x + 0.5 - cx)
            # a wobbly outline: the concrete was poured in several sessions, years apart
            rx = 22 + 2.2 * math.sin(a * 3 + 0.7) + 1.4 * math.sin(a * 7)
            ry = 7.5 + 1.2 * math.sin(a * 5 + 1.3)
            if ((x + 0.5 - cx) / rx) ** 2 + ((y + 0.5 - cy) / ry) ** 2 <= 1:
                cells.add((x, y))
    cells.update(World.rect(68, 173, 23, 3))  # the strip along the veranda
    cells.update(World.rect(77, 186, 4, 11))  # down to the crossing on Carrijo Coube
    cells.update(World.rect(66, 167, 3, 7) + World.rect(89, 167, 3, 7))  # side paths to Rua do Bar
    for _ in range(14):  # a few chipped corners where grass took over again
        x, y = rng.randrange(56, 102), rng.randrange(176, 186)
        if abs(x - cx) > 14:
            cells.discard((x, y))
    return sorted(cells)


def bar_uba(w: World) -> None:
    w.place(S.uba_taverna(), UBA_X, UBA_Y)
    yard = [c for c in uba_courtyard() if c not in w.sidewalk and c not in w.asphalt]
    w.set_terrain(yard, "patio")
    for x, y in yard:
        w.terrain_deco[(x, y)] = (x * 7 + y * 13) % 4
    w.reserved.update(yard)
    # big shade trees first (the tables gather under them), then the plastic furniture in an
    # imperfect, informal arrangement
    for x, y, seed in ((57, 174, 1), (95, 183, 2), (66, 185, 3)):
        w.place(S.big_shade_tree(seed), x, y)
    tables = [(61, 179), (70, 181), (58, 184), (77, 185), (86, 181), (92, 177), (99, 180), (88, 186)]
    for i, (x, y) in enumerate(tables):
        w.place(S.uba_round_table(i), x, y)
    w.place(S.plastic_table(rgb("e8b33a"), 11), 79, 178)
    w.place(S.plastic_table(rgb("d9443a"), 12), 64, 177)
    chairs = [(74, 179, "e8b33a", "right"), (83, 184, "e8b33a", "down"), (90, 180, "c9473a", "left"),
              (68, 184, "34383a", "up"), (97, 178, "e8b33a", "down"), (60, 182, "c9473a", "right")]  # fmt: skip
    for x, y, col, facing in chairs:
        w.place(S.plastic_chair(rgb(col), facing), x, y)
    # warm string lights and more trees around the yard
    for x, y in ((56, 181), (101, 183), (72, 189), (86, 189)):
        w.place(S.string_light_post(), x, y - 1)
    for x, y, seed in ((50, 173, 1), (104, 172, 2), (52, 186, 3), (103, 187, 4), (63, 192, 5), (95, 192, 0)):
        w.place(S.round_tree("deep", seed), x, y, strict=False)
    w.place(S.ice_cream_cart(), 97, 171)
    w.place(S.orelhao(), 64, 171)
    w.obj(
        "Locations",
        TiledObject(
            "UBA Taverna",
            "location",
            54 * TILE,
            166 * TILE,
            50 * TILE,
            28 * TILE,
            ellipse=True,
            properties={"locationId": "bar_uba", "displayName": "UBA Taverna", "subtitle": "A taverna universitária"},
        ),
    )
    w.zone(
        "Entrances",
        "bar_uba_door",
        "entrance",
        74,
        173,
        10,
        1,
        locationId="bar_uba",
        displayName="UBA Taverna",
        targetScene="uba_taverna",
        targetSpawn="entrance",
        dialogue="UBA Taverna|Cadeiras de plástico, cerveja gelada e cem conversas ao mesmo tempo.",
    )
    w.zone("Transitions", "to_uba_taverna", "scene_transition", 74, 172, 10, 1, locationId="bar_uba", targetScene="uba_taverna", targetSpawn="entrance", enabled=True)
    w.zone(
        "Interactive",
        "bauru_cart",
        "interactable",
        97,
        173,
        2,
        1,
        interactionId="sorvete_cart",
        locationId="bar_uba",
        displayName="Carrinho de sorvete",
        dialogue="Carrinho de sorvete|Coco, maracujá ou açaí? Fica para outro dia.",
    )
    spawn(w, "bar_uba", 79, 175, "up")


# --- UNESP ---------------------------------------------------------------------------------
def unesp(w: World) -> None:
    # campus fence (alambrado) with the Portaria 1 gap
    for x in range(80, 158):
        if not 86 <= x <= 97:
            w.fences[(x, 203)] = "chain"
    for y in range(203, 256):
        w.fences[(80, y)] = "chain"
    for c in list(w.fences):
        if c in w.asphalt or c in w.sidewalk:
            del w.fences[c]
    # skirt the roundabout bulge so the fence stays continuous
    for c in w.rect(108, 203, 16, 5):
        near_road = any((c[0] + dx, c[1] + dy) in w.sidewalk for dx in (-1, 0, 1) for dy in (-1, 0, 1))
        if near_road and c not in w.sidewalk and c not in w.asphalt and c[1] >= 203:
            w.fences[c] = "chain"
    w.place(S.unesp_gate(), 86, 203)
    w.place(S.guard_booth(), 87, 205)

    # Sector B (yellow): staggered classroom blocks, Central de Salas de Aula at the front
    for i, (x, y) in enumerate(((99, 207), (102, 213), (105, 219))):
        w.place(S.unesp_block(12, "B", i), x, y)
    # Sector C (tan): library square with trees + library + cantina
    w.place(S.unesp_hall(10, 5, "C", "BIBLIOTECA"), 124, 219)
    w.place(S.unesp_block(8, "C", 7), 128, 207)
    praca = w.rect(119, 211, 18, 7)
    w.set_terrain(w.rect(119, 214, 18, 1) + w.rect(127, 211, 2, 8), "concrete")
    w.reserved.update(praca)
    # Sector D (orange): engineering
    # The middle one is "As 40s": sign, posters and Luís's mural on its west wall. It stands
    # past the library, so Luís only meets the mural after the library (Chapter VI order).
    for i, (x, y) in enumerate(((139, 207), (142, 213), (145, 219))):
        w.place(S.unesp_block_40s(12, "D") if i == 1 else S.unesp_block(12, "D", 10 + i), x, y)
    # Sector A (purple): amphitheatre "Guilhermão" + labs south of the avenue
    w.place(S.unesp_hall(8, 6, "A", "ANFITEATRO"), 99, 234)
    w.place(S.unesp_block(10, "A", 20), 83, 238)
    w.place(S.unesp_block(10, "A", 21), 86, 246)
    # Sector E (green): sports
    w.place(S.soccer_field(24, 14), 122, 236)
    w.reserved.update(w.rect(121, 235, 26, 16))
    w.place(S.soccer_goal("e"), 122, 241)
    w.place(S.soccer_goal("w"), 145, 241)

    # Courtyards: concrete walks between the blocks (like the photo), trees and benches
    walks = (
        w.rect(98, 211, 19, 2)
        + w.rect(98, 217, 19, 2)
        + w.rect(97, 207, 2, 19)
        + w.rect(117, 207, 2, 19)
        + w.rect(137, 207, 2, 19)
        + w.rect(138, 211, 19, 2)
        + w.rect(138, 217, 19, 2)
        + w.rect(94, 216, 3, 2)
        + w.rect(97, 230, 2, 25)
        + w.rect(110, 230, 2, 6)
        + w.rect(108, 240, 12, 2)
        + w.rect(119, 230, 2, 25)
    )
    walks = [c for c in walks if c not in w.asphalt and c not in w.sidewalk and c not in w.solid]
    w.set_terrain(walks, "concrete")
    for x, y in ((120, 212), (124, 212), (132, 212), (136, 212), (122, 217), (134, 217)):
        w.place(S.round_tree("deep", x + y), x - 1, y - 1, strict=False)
    for x, y in ((100, 216), (112, 211), (141, 216), (152, 211), (109, 223), (149, 223)):
        w.place(S.picnic_table(), x, y - 1, strict=False)
    for x, y in ((99, 217), (114, 216), (140, 211), (155, 216)):
        w.place(S.bench("h"), x, y, strict=False)

    # sector signs
    for label, x, y in (("A", 95, 232), ("B", 96, 222), ("C", 121, 222), ("D", 141, 223), ("E", 121, 232)):
        w.place(S.signpost(S.SECTOR_COLORS[label], f"SET {label}"), x, y - 1, strict=False)
        w.zone(
            "Interactive",
            f"setor_{label.lower()}",
            "interactable",
            x,
            y + 1,
            1,
            1,
            interactionId=f"setor_{label.lower()}",
            locationId="unesp",
            displayName=f"Setor {label}",
            dialogue={
                "A": "Setor A|Anfiteatro Guilhermão, laboratórios e a antena da Rádio Unesp.",
                "B": "Setor B|Central de Salas de Aula e os prédios da administração.",
                "C": "Setor C|A praça da biblioteca, a cantina e os centros acadêmicos.",
                "D": "Setor D|Departamentos de engenharia. Alguém está testando um robô lá fora.",
                "E": "Setor E|Campos de esporte. A partida de futebol nunca acaba de verdade.",
            }[label],
        )

    campus_trees = [
        lambda: S.round_tree("deep", w.rng.randrange(6)),
        lambda: S.round_tree("green", w.rng.randrange(6)),
        lambda: S.palm(w.rng.randrange(5)),
        lambda: S.round_tree("ipe_pink", w.rng.randrange(3)),
        lambda: S.round_tree("ipe_yellow", w.rng.randrange(3)),
    ]
    w.scatter(w.rect(81, 204, 77, 52), 70, campus_trees, attempts=60)
    w.scatter(w.rect(81, 204, 77, 52), 25, [lambda: S.bush(w.rng.choice(["green", "red", "yellow"]), w.rng.randrange(4))])

    w.zone("Locations", "UNESP", "location", 80, 203, 80, 53, locationId="unesp", displayName="UNESP", subtitle="Câmpus Bauru")
    w.zone(
        "Entrances",
        "unesp_central_de_salas",
        "entrance",
        110,
        223,
        2,
        1,
        locationId="unesp",
        displayName="Central de Salas de Aula",
        targetScene="interior:unesp_classroom",
        targetSpawn="unesp",
        dialogue="Central de Salas de Aula|Pilares azuis, murais pintados e uma brisa pelo corredor.|(As aulas começam numa próxima atualização.)",
    )
    w.zone("Transitions", "to_unesp_classroom", "scene_transition", 110, 222, 2, 1, locationId="unesp", targetScene="interior:unesp_classroom", targetSpawn="entrance", enabled=False)
    w.zone(
        "Interactive",
        "portaria_1",
        "interactable",
        87,
        207,
        2,
        1,
        interactionId="portaria_1",
        locationId="unesp",
        displayName="Portaria 1",
        landmark=True,
        dialogue="Portaria 1|\"Bem-vindo ao Câmpus Bauru!\", diz o vigia, sem tirar os olhos do rádio.",
    )
    # The library (Setor C): its door opens into the `unesp_library` interior.
    w.zone(
        "Entrances",
        "unesp_library_door",
        "entrance",
        128,
        224,
        2,
        1,
        locationId="unesp",
        displayName="Biblioteca da UNESP",
        targetScene="unesp_library",
        targetSpawn="entrance",
        dialogue="Biblioteca da UNESP|Shhh. A biblioteca é silenciosa e cheira a papel antigo.",
    )
    w.zone("Transitions", "to_unesp_library", "scene_transition", 128, 223, 2, 1, locationId="unesp", targetScene="unesp_library", targetSpawn="entrance", enabled=True)
    spawn(w, "unesp_library", 128, 225, "down")

    # "As 40s" (the middle Setor D block, placed at 142,213, past the library): sign, classrooms
    # and the mural.
    # The mural is on the block's west wall; Luís reads it from the walk below the block.
    w.zone(
        "Interactive",
        "unesp_lich_mural",
        "interactable",
        142,
        217,
        2,
        1,
        interactionId="unesp_lich_mural",
        locationId="unesp",
        displayName="Desenho na parede",
        dialogue="Desenho na parede|Um desenho pintado direto no concreto.",
    )
    w.zone(
        "Interactive",
        "unesp_40s_sign",
        "interactable",
        146,
        217,
        2,
        1,
        interactionId="unesp_40s_sign",
        locationId="unesp",
        displayName="As 40s",
        landmark=True,
        dialogue="As 40s|Bloco de salas de aula. A placa diz \"40s\".",
    )
    w.zone(
        "Interactive",
        "unesp_40s_classroom",
        "interactable",
        148,
        217,
        2,
        1,
        interactionId="unesp_40s_classroom",
        locationId="unesp",
        displayName="Sala de aula",
        dialogue="Sala de aula|Carteiras enfileiradas, um quadro meio apagado e um ventilador de teto.",
    )
    spawn(w, "unesp", 91, 210, "down")


# --- in-between town ----------------------------------------------------------------------
def town_fillers(w: World, heart: set[Cell]) -> None:
    # Praça with a coreto (bandstand) south-west of Up Club
    praca = w.ellipse(19, 126, 10, 8)
    w.calcada.update(praca)
    w.reserved.update(praca)
    w.place(S.coreto(), 17, 121)
    for x, y in ((10, 126), (26, 126)):
        w.place(S.bench("v"), x, y - 1)
    for x, y in ((13, 119), (25, 119), (13, 133), (25, 133)):
        w.place(S.lamp(), x, y - 1)
    praca_path = w.path([(19, 134), (19, 140), (30, 146), (38, 150), (39, 155)], 2, "concrete") + w.path(
        [(28, 124), (36, 118), (39, 113)], 2, "concrete"
    )
    w.reserved.update(praca_path)
    w.place(S.banca(), 30, 95)
    w.place(S.orelhao(), 34, 95 - 1)
    w.zone(
        "Interactive",
        "coreto",
        "interactable",
        18,
        125,
        2,
        1,
        interactionId="coreto",
        displayName="Coreto",
        dialogue="Coreto|Um coreto antigo. Aos domingos, sempre tem alguém tocando um chorinho aqui.",
    )
    w.zone(
        "Interactive",
        "banca",
        "interactable",
        31,
        97,
        1,
        1,
        interactionId="banca",
        displayName="Banca de jornal",
        dialogue="Banca de jornal|Gibis, palavras cruzadas e o jornal do dia. O dono cochila na cadeira.",
    )

    # Houses along Rua do Norte (facing the street)
    for i, x in enumerate((46, 55, 87, 96, 105, 124, 133, 142, 151)):
        if x + 6 > W - 2:
            continue
        w.place(S.house(["pink", "blue", "yellow", "green", "white"][i % 5], i), x, 27)
        w.set_terrain(w.rect(x + (1 if i % 2 else 4), 32, 2, 1), "concrete")
    # Houses along Rua do Bar and the Carrijo Coube avenue
    for i, x in enumerate((121, 130, 139, 148)):
        w.place(S.house(["blue", "yellow", "pink", "green"][i], 20 + i), x, 156)
    for i, x in enumerate((4, 13, 22, 31, 104, 122, 131)):
        w.place(S.house(["green", "white", "pink", "blue", "yellow", "pink", "blue"][i], 40 + i), x, 192)
    w.place(S.bus_stop(), 100, 195)
    w.zone(
        "Interactive",
        "ponto_onibus",
        "interactable",
        100,
        197,
        3,
        1,
        interactionId="ponto_onibus",
        displayName="Ponto de ônibus",
        dialogue="Ponto de ônibus|Próximo ônibus: Unesp / Centro. \"A qualquer minuto\", diz a placa. Já faz um tempo que ela diz isso.",
    )
    w.place(S.ice_cream_cart(), 82, 40)
    w.place(S.hydrant(), 38, 32, strict=False)

    # Street lamps along the avenues, trees in the gaps
    for y in range(44, 196, 10):
        for x in (38, 119):
            w.place(S.lamp("modern"), x, y - 1, strict=False)
    for x in range(6, 156, 12):
        for y in (39, 167, 203 - 7):
            w.place(S.lamp("modern"), x, y - 1, strict=False)

    tree_makers = [
        lambda: S.round_tree("green", w.rng.randrange(6)),
        lambda: S.round_tree("deep", w.rng.randrange(6)),
        lambda: S.round_tree("green", w.rng.randrange(6)),
        lambda: S.round_tree("deep", w.rng.randrange(6)),
        lambda: S.round_tree("ipe_yellow", w.rng.randrange(3)),
        lambda: S.round_tree("ipe_pink", w.rng.randrange(3)),
        lambda: S.round_tree("jacaranda", w.rng.randrange(3)),
    ]
    # Pracinha: a pocket garden in the quiet north-east block
    pracinha = w.ellipse(139, 58, 7, 5)
    w.calcada.update(pracinha)
    w.reserved.update(pracinha)
    w.place(S.fountain(big=False), 138, 56)
    for x, y in ((133, 57), (144, 57)):
        w.place(S.bench("v"), x, y)
    for x, y in ((135, 52), (141, 52), (135, 63), (141, 63)):
        w.set_terrain(w.rect(x, y, 3, 1), f"flowerbed{(x + y) % 5}")
    w.path([(139, 63), (139, 70), (128, 74), (119, 76)], 2, "concrete")
    w.path([(139, 52), (139, 39)], 2, "concrete")

    # Street trees (arborização) along the avenues, just outside the sidewalks
    for x, y, rw, rh, orient in w.road_rects:
        if orient == "h":
            for cx in range(x + 2, x + rw - 1, 5):
                for base_y in (y - 3, y + rh + 2):
                    sp = w.rng.choice(tree_makers)()
                    w.place(sp, cx - 1, base_y - 1, strict=False, spacing=True)
        else:
            for cy in range(y + 2, y + rh - 1, 5):
                for base_x in (x - 3, x + rw + 1):
                    sp = w.rng.choice(tree_makers)()
                    w.place(sp, base_x, cy - 1, strict=False, spacing=True)

    town = [c for c in w.rect(0, 0, W, H) if c not in heart]
    w.scatter(town, 650, tree_makers, attempts=40)
    w.scatter(town, 160, [lambda: S.bush(w.rng.choice(["green", "red", "pink", "yellow"]), w.rng.randrange(4))])
    w.scatter(town, 60, [lambda: S.tall_grass(w.rng.randrange(6))])
    # A wilder grove (bosque) in the south-west, with a dirt trail
    trail = w.path([(40, 202), (36, 212), (24, 220), (14, 232), (22, 244), (40, 246), (56, 236), (62, 222), (50, 212), (40, 202)], 2, "dirt")
    w.reserved.update(trail)
    w.scatter(w.rect(2, 204, 76, 50), 90, tree_makers[:2] + [lambda: S.palm(w.rng.randrange(4))], attempts=60)
    w.scatter(w.rect(2, 204, 76, 50), 50, [lambda: S.tall_grass(w.rng.randrange(6)), lambda: S.bush("green", w.rng.randrange(4))])
    for x, y in ((30, 225), (50, 241)):
        w.place(S.bench("h"), x, y, strict=False)


def borders(w: World) -> None:
    """Close the edges of the map with trees (roads simply run into the world bounds)."""
    makers = [lambda: S.round_tree("deep", w.rng.randrange(6)), lambda: S.round_tree("green", w.rng.randrange(6))]
    for x in range(0, W, 2):
        for y in (1, H - 1):
            sp = w.rng.choice(makers)()
            w.place(sp, x, y - 1, strict=False)
    for y in range(1, H, 2):
        for x in (0, W - 2):
            sp = w.rng.choice(makers)()
            w.place(sp, x, y - 1, strict=False)


def spawn(w: World, name: str, x: int, y: int, facing: str, default: bool = False) -> None:
    props: dict[str, object] = {"locationId": name, "facing": facing}
    if default:
        props["default"] = True
    w.obj("Spawns", TiledObject(name, "spawn", x * TILE + TILE / 2, y * TILE + TILE / 2, point=True, properties=props))
