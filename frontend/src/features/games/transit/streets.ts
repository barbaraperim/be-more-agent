import type { Pt } from './network';

/**
 * BMO Transit's ways on the real town (pure, unit-tested in streets.test.ts): between two
 * stations a trem (or the metro, under it) follows the streets of the overworld instead of
 * cutting across houses, squares and parks. Minha Rede stays a schematic metro map.
 *
 * The town is read once from the overworld's Tiled map (`streetGridFromTiled`): its `Roads`
 * layer (asphalt and sidewalks) is where the way runs, `Buildings` and `Collisions` are never
 * crossed, anything else (grass, a square's paving) only for the short bit between a station's
 * stairs and the nearest street. The search prefers long straights (each turn costs extra) and
 * the middle of wide avenues. Until a grid is known (tests, a scene without the overworld),
 * callers fall back to the octilinear path.
 */

const TILE = 16;
/** Search costs: one tile of street, off the street, each turn, each side next to no street. */
const COST = { step: 1, offRoad: 6, turn: 6, edge: 0.6 } as const;
/** Weighted A*: a slightly greedier search, far fewer tiles looked at (the Pi), nearly the same way. */
const HEURISTIC = 2.5;
const DIRS: readonly [number, number][] = [
  [1, 0],
  [-1, 0],
  [0, 1],
  [0, -1],
];

export interface StreetGrid {
  width: number;
  height: number;
  /** 0 = never crossed, 1 = street, 2 = open ground (grass, paving). */
  cells: Uint8Array;
}

interface TiledLayerLike {
  name?: string;
  type?: string;
  data?: unknown;
}

/** The grid from the overworld's Tiled JSON (null when it has no `Roads` layer). */
export function streetGridFromTiled(json: unknown): StreetGrid | null {
  const map = json as { width?: number; height?: number; layers?: TiledLayerLike[] };
  const width = map?.width ?? 0;
  const height = map?.height ?? 0;
  const layer = (name: string): number[] | null => {
    const l = map?.layers?.find((x) => x.name === name && x.type === 'tilelayer');
    return Array.isArray(l?.data) && l.data.length === width * height ? (l.data as number[]) : null;
  };
  const roads = layer('Roads');
  if (!roads || !width || !height) return null;
  const buildings = layer('Buildings');
  const collisions = layer('Collisions');
  const cells = new Uint8Array(width * height);
  for (let i = 0; i < cells.length; i++) {
    if (buildings?.[i] || collisions?.[i]) cells[i] = 0;
    else cells[i] = roads[i] ? 1 : 2;
  }
  return { width, height, cells };
}

let current: StreetGrid | null = null;
const cache = new Map<string, Pt[] | null>();

/** The town to route on (set once the overworld map is loaded; null clears it, for tests). */
export function setStreetGrid(grid: StreetGrid | null): void {
  current = grid;
  cache.clear();
}

export function streetGrid(): StreetGrid | null {
  return current;
}

/**
 * The way from a to b (pixels) along the streets, both ends included, or null when there is no
 * grid or no way. Cached: the town never changes.
 */
export function streetPath(a: Pt, b: Pt, grid: StreetGrid | null = current): Pt[] | null {
  if (!grid) return null;
  const key = `${Math.round(a.x)},${Math.round(a.y)}>${Math.round(b.x)},${Math.round(b.y)}`;
  if (grid === current && cache.has(key)) return cache.get(key) ?? null;
  const from = nearestOpen(grid, a);
  const to = nearestOpen(grid, b);
  let out: Pt[] | null = null;
  if (from !== null && to !== null) {
    const tiles = search(grid, from, to);
    if (tiles) {
      out = dedupe([{ ...a }, ...centred(grid, simplify(tiles)), { ...b }]);
    }
  }
  if (grid === current) cache.set(key, out);
  return out;
}

/** The tile under p, or the closest one that can be walked on (within a few tiles). */
function nearestOpen(grid: StreetGrid, p: Pt): number | null {
  const cx = Math.floor(p.x / TILE);
  const cy = Math.floor(p.y / TILE);
  let best: number | null = null;
  let bestD = Infinity;
  for (let r = 0; r <= 6 && best === null; r++) {
    for (let y = cy - r; y <= cy + r; y++) {
      for (let x = cx - r; x <= cx + r; x++) {
        if (!open(grid, x, y)) continue;
        const d = Math.abs(x - cx) + Math.abs(y - cy);
        if (d < bestD) {
          bestD = d;
          best = y * grid.width + x;
        }
      }
    }
  }
  return best;
}

function open(grid: StreetGrid, x: number, y: number): boolean {
  return (
    x >= 0 && y >= 0 && x < grid.width && y < grid.height && grid.cells[y * grid.width + x] !== 0
  );
}

function isRoad(grid: StreetGrid, x: number, y: number): boolean {
  return (
    x >= 0 && y >= 0 && x < grid.width && y < grid.height && grid.cells[y * grid.width + x] === 1
  );
}

/** Per-grid scratch, reused by every search (a stamp says which entries are current). */
interface Scratch {
  /** Cost of stepping onto each tile (Infinity: never). */
  step: Float32Array;
  g: Float32Array;
  prev: Int32Array;
  stamp: Uint32Array;
  /** Stamp of the states already expanded (a heap may hold stale copies). */
  done: Uint32Array;
  run: number;
}

const scratches = new WeakMap<StreetGrid, Scratch>();

function scratchFor(grid: StreetGrid): Scratch {
  let sc = scratches.get(grid);
  if (sc) return sc;
  const { width: W, height: H } = grid;
  const step = new Float32Array(W * H);
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      let cost: number = COST.step;
      if (!open(grid, x, y)) cost = Infinity;
      else if (isRoad(grid, x, y)) {
        for (const [ex, ey] of DIRS) if (!isRoad(grid, x + ex, y + ey)) cost += COST.edge;
      } else cost += COST.offRoad;
      step[y * W + x] = cost;
    }
  }
  const states = W * H * 5;
  sc = {
    step,
    g: new Float32Array(states),
    prev: new Int32Array(states),
    stamp: new Uint32Array(states),
    done: new Uint32Array(states),
    run: 0,
  };
  scratches.set(grid, sc);
  return sc;
}

/** A* over (tile, heading): turning costs extra, so the way keeps to long straights. */
function search(grid: StreetGrid, from: number, to: number): number[] | null {
  const { width: W, height: H } = grid;
  const sc = scratchFor(grid);
  const run = ++sc.run;
  const { step, g, prev, stamp, done } = sc;
  // heading 4 = none yet (the start)
  const cost0 = (k: number) => (stamp[k] === run ? (g[k] as number) : Infinity);
  const tx = to % W;
  const ty = Math.floor(to / W);
  const heap = new Heap();
  const start = from * 5 + 4;
  g[start] = 0;
  prev[start] = -1;
  stamp[start] = run;
  heap.push(start, 0);
  while (heap.size) {
    const s = heap.pop();
    if (done[s] === run) continue;
    done[s] = run;
    const tile = Math.floor(s / 5);
    const dir = s % 5;
    if (tile === to) {
      const out: number[] = [];
      for (let k = s; k !== -1; k = prev[k] ?? -1) out.push(Math.floor(k / 5));
      return out.reverse();
    }
    const x = tile % W;
    const y = Math.floor(tile / W);
    const base = cost0(s);
    for (let i = 0; i < 4; i++) {
      const [dx, dy] = DIRS[i] as [number, number];
      const nx = x + dx;
      const ny = y + dy;
      if (nx < 0 || ny < 0 || nx >= W || ny >= H) continue;
      let cost = step[ny * W + nx] as number;
      if (cost === Infinity) continue;
      if (dir !== 4 && dir !== i) cost += COST.turn;
      const ns = (ny * W + nx) * 5 + i;
      const ng = base + cost;
      if (ng < cost0(ns)) {
        g[ns] = ng;
        prev[ns] = s;
        stamp[ns] = run;
        heap.push(ns, ng + HEURISTIC * (Math.abs(nx - tx) + Math.abs(ny - ty)));
      }
    }
  }
  return null;
}

/** Keeps only the tiles where the way turns (and both ends). */
function simplify(tiles: number[]): number[] {
  if (tiles.length <= 2) return tiles;
  const out = [tiles[0] as number];
  for (let i = 1; i + 1 < tiles.length; i++) {
    const a = tiles[i - 1] as number;
    const b = tiles[i] as number;
    const c = tiles[i + 1] as number;
    if (b - a !== c - b) out.push(b);
  }
  out.push(tiles[tiles.length - 1] as number);
  return out;
}

function centres(grid: StreetGrid, corners: number[]): Pt[] {
  return corners.map((i) => ({
    x: (i % grid.width) * TILE + TILE / 2,
    y: Math.floor(i / grid.width) * TILE + TILE / 2,
  }));
}

/** The first piece of the polyline over a tile that is never crossed, or -1. */
function blocked(grid: StreetGrid, points: Pt[]): number {
  for (let i = 0; i + 1 < points.length; i++) {
    const p = points[i] as Pt;
    const q = points[i + 1] as Pt;
    const n = Math.max(1, Math.ceil(Math.hypot(q.x - p.x, q.y - p.y) / 4));
    for (let j = 0; j <= n; j++) {
      const x = Math.floor((p.x + ((q.x - p.x) * j) / n) / TILE);
      const y = Math.floor((p.y + ((q.y - p.y) * j) / n) / TILE);
      if (!open(grid, x, y)) return i;
    }
  }
  return -1;
}

/**
 * The corners in pixels, each straight piece moved to the middle of its street (the search
 * runs on tiles and likes the sidewalk as much as the asphalt). A piece's street is measured
 * across it where it is narrowest, so crossings never pull it sideways; a piece that leaves
 * the street (the way out of a station) does not move.
 */
function centred(grid: StreetGrid, corners: number[]): Pt[] {
  const W = grid.width;
  const xy = corners.map((i) => ({ x: i % W, y: Math.floor(i / W) }));
  if (xy.length === 1)
    return xy.map((p) => ({ x: p.x * TILE + TILE / 2, y: p.y * TILE + TILE / 2 }));
  // for each piece: horizontal or not, and the line it runs on (px)
  const pieces = xy.slice(1).map((q, k) => {
    const p = xy[k] as { x: number; y: number };
    const horizontal = p.y === q.y;
    let best = Infinity;
    let line = (horizontal ? p.y : p.x) * TILE + TILE / 2;
    const n = Math.abs(horizontal ? q.x - p.x : q.y - p.y);
    for (let j = 0; j <= n; j++) {
      const x = horizontal ? p.x + Math.sign(q.x - p.x) * j : p.x;
      const y = horizontal ? p.y : p.y + Math.sign(q.y - p.y) * j;
      // a piece that leaves the street (out of a station) stays where it is
      if (!isRoad(grid, x, y)) {
        line = (horizontal ? p.y : p.x) * TILE + TILE / 2;
        break;
      }
      let lo = horizontal ? y : x;
      let hi = lo;
      const road = (v: number) => (horizontal ? isRoad(grid, x, v) : isRoad(grid, v, y));
      while (road(lo - 1)) lo--;
      while (road(hi + 1)) hi++;
      if (hi - lo < best) {
        best = hi - lo;
        line = ((lo + hi + 1) / 2) * TILE;
      }
    }
    return { horizontal, line, home: (horizontal ? p.y : p.x) * TILE + TILE / 2 };
  });
  const place = () =>
    xy.map((p, k) => {
      let x = p.x * TILE + TILE / 2;
      let y = p.y * TILE + TILE / 2;
      for (const piece of [pieces[k - 1], pieces[k]]) {
        if (!piece) continue;
        if (piece.horizontal) y = piece.line;
        else x = piece.line;
      }
      return { x, y };
    });
  // a moved piece that ends up over a wall (a street that jogs, a corner pulled into a
  // building) goes back home, with its neighbours if that is not enough
  for (let tries = 0; tries <= pieces.length * 3; tries++) {
    const points = place();
    const bad = blocked(grid, points);
    if (bad < 0) return points;
    const near = [bad, bad - 1, bad + 1].map((i) => pieces[i]);
    const moved = near.find((piece) => piece && piece.line !== piece.home);
    if (!moved) return centres(grid, corners);
    moved.line = moved.home;
  }
  return centres(grid, corners);
}

function dedupe(points: Pt[]): Pt[] {
  return points.filter((p, i) => {
    const q = points[i - 1];
    return !q || Math.abs(q.x - p.x) > 0.5 || Math.abs(q.y - p.y) > 0.5;
  });
}

/** A small binary min-heap of state ids by priority. */
class Heap {
  private ids: number[] = [];
  private keys: number[] = [];

  get size(): number {
    return this.ids.length;
  }

  push(id: number, key: number): void {
    const ids = this.ids;
    const keys = this.keys;
    let i = ids.length;
    ids.push(id);
    keys.push(key);
    while (i > 0) {
      const p = (i - 1) >> 1;
      if ((keys[p] as number) <= key) break;
      ids[i] = ids[p] as number;
      keys[i] = keys[p] as number;
      i = p;
    }
    ids[i] = id;
    keys[i] = key;
  }

  pop(): number {
    const ids = this.ids;
    const keys = this.keys;
    const top = ids[0] as number;
    const lastId = ids.pop() as number;
    const lastKey = keys.pop() as number;
    const n = ids.length;
    if (n > 0) {
      let i = 0;
      for (;;) {
        const l = i * 2 + 1;
        if (l >= n) break;
        const r = l + 1;
        const c = r < n && (keys[r] as number) < (keys[l] as number) ? r : l;
        if ((keys[c] as number) >= lastKey) break;
        ids[i] = ids[c] as number;
        keys[i] = keys[c] as number;
        i = c;
      }
      ids[i] = lastId;
      keys[i] = lastKey;
    }
    return top;
  }
}
