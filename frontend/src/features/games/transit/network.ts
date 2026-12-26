import type { RouteKind } from './content';
import type { LineSave } from './save';

/**
 * BMO Transit, the network as a graph and as a drawing (pure, unit-tested):
 *
 * - routing: the best way between two stations over the active lines (fewest transfers, then
 *   fewest stops), with the legs to show and ride;
 * - geometry: metro-map paths (straight + 45° segments) between stations, side-by-side
 *   offsets where several lines share a stretch;
 * - simulation: where a line's train is at a given time (moving, pausing at stations,
 *   turning back or going around). No passengers, no timetables, nothing to fail.
 */

export interface Pt {
  x: number;
  y: number;
}

// --- routing ------------------------------------------------------------------------------------

interface Edge {
  from: string;
  to: string;
  lineId: string;
}

/** Directed edges of one line: both ways, except a one-way loop. */
export function lineEdges(line: Pick<LineSave, 'id' | 'stations' | 'route'>): Edge[] {
  const s = line.stations;
  const out: Edge[] = [];
  const pairs: [string, string][] = [];
  for (let i = 0; i + 1 < s.length; i++) pairs.push([at(s, i), at(s, i + 1)]);
  if (line.route !== 'shuttle' && s.length >= 3) pairs.push([at(s, s.length - 1), at(s, 0)]);
  for (const [a, b] of pairs) {
    out.push({ from: a, to: b, lineId: line.id });
    if (line.route !== 'loop') out.push({ from: b, to: a, lineId: line.id });
  }
  return out;
}

export interface RouteLeg {
  lineId: string;
  /** From boarding to alighting, inclusive. */
  stations: string[];
}

export interface Route {
  legs: RouteLeg[];
  /** Stations passed (edges ridden). */
  stops: number;
  transfers: number;
}

const TRANSFER_COST = 100;

/**
 * Dijkstra over (station, line) states: riding one stop costs 1, changing lines costs 100,
 * so the route with the fewest transfers wins and, among those, the shortest. Lines must be
 * the operating ones (model.operatingLines). Null when there is no way.
 */
export function findRoute(
  lines: readonly Pick<LineSave, 'id' | 'stations' | 'route'>[],
  from: string,
  to: string,
): Route | null {
  if (from === to) return null;
  const edges = lines.flatMap(lineEdges);
  const key = (station: string, line: string) => `${station}|${line}`;
  const dist = new Map<string, number>();
  const prev = new Map<string, string | null>();
  const open = new Set<string>();
  for (const l of lines) {
    if (!l.stations.includes(from)) continue;
    const k = key(from, l.id);
    dist.set(k, 0);
    prev.set(k, null);
    open.add(k);
  }
  const linesAt = new Map<string, string[]>();
  for (const l of lines) {
    for (const s of l.stations) linesAt.set(s, [...(linesAt.get(s) ?? []), l.id]);
  }
  let goal: string | null = null;
  while (open.size) {
    let current = '';
    let best = Infinity;
    for (const k of open) {
      const v = dist.get(k) ?? Infinity;
      if (v < best) {
        best = v;
        current = k;
      }
    }
    open.delete(current);
    const [station, lineId] = current.split('|') as [string, string];
    if (station === to) {
      goal = current;
      break;
    }
    const relax = (k: string, cost: number) => {
      if (cost < (dist.get(k) ?? Infinity)) {
        dist.set(k, cost);
        prev.set(k, current);
        open.add(k);
      }
    };
    for (const e of edges) {
      if (e.lineId === lineId && e.from === station) relax(key(e.to, lineId), best + 1);
    }
    for (const other of linesAt.get(station) ?? []) {
      if (other !== lineId) relax(key(station, other), best + TRANSFER_COST);
    }
  }
  if (!goal) return null;
  const states: [string, string][] = [];
  for (let k: string | null = goal; k; k = prev.get(k) ?? null) {
    states.unshift(k.split('|') as [string, string]);
  }
  const legs: RouteLeg[] = [];
  for (const [station, lineId] of states) {
    const last = legs[legs.length - 1];
    if (last && last.lineId === lineId) {
      if (last.stations[last.stations.length - 1] !== station) last.stations.push(station);
    } else {
      legs.push({ lineId, stations: [station] });
    }
  }
  // A leg of a single station is just where a transfer happened: fold it away.
  const real = legs.filter((l) => l.stations.length > 1);
  return {
    legs: real,
    stops: real.reduce((n, l) => n + l.stations.length - 1, 0),
    transfers: Math.max(0, real.length - 1),
  };
}

/** Every station reachable from `from` over these lines (not including `from`). */
export function reachableFrom(
  lines: readonly Pick<LineSave, 'id' | 'stations' | 'route'>[],
  from: string,
): Set<string> {
  const edges = lines.flatMap(lineEdges);
  const seen = new Set<string>([from]);
  const queue = [from];
  for (let s = queue.shift(); s !== undefined; s = queue.shift()) {
    for (const e of edges) {
      if (e.from === s && !seen.has(e.to)) {
        seen.add(e.to);
        queue.push(e.to);
      }
    }
  }
  seen.delete(from);
  return seen;
}

/** Stations where two or more lines meet. */
export function transferStations(lines: readonly Pick<LineSave, 'stations'>[]): Set<string> {
  const count = new Map<string, number>();
  for (const l of lines) for (const s of new Set(l.stations)) count.set(s, (count.get(s) ?? 0) + 1);
  return new Set([...count].filter(([, n]) => n >= 2).map(([s]) => s));
}

// --- geometry -------------------------------------------------------------------------------------

/**
 * A metro-map path from a to b: straight along the longer axis, then 45° to the end (or a
 * single straight/diagonal piece when that is enough). Points include both ends.
 */
export function octiPath(a: Pt, b: Pt): Pt[] {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const ax = Math.abs(dx);
  const ay = Math.abs(dy);
  if (ax < 0.5 || ay < 0.5 || Math.abs(ax - ay) < 0.5) return [a, b];
  const straight = Math.abs(ax - ay);
  const bend =
    ax > ay
      ? { x: a.x + Math.sign(dx) * straight, y: a.y }
      : { x: a.x, y: a.y + Math.sign(dy) * straight };
  return [a, bend, b];
}

/** Offsets a polyline sideways by `d` px (positive = to the left of travel), mitred joins. */
export function offsetPath(points: readonly Pt[], d: number): Pt[] {
  if (d === 0 || points.length < 2) return points.map((p) => ({ ...p }));
  const normals: Pt[] = [];
  for (let i = 0; i + 1 < points.length; i++) {
    const a = at(points, i);
    const b = at(points, i + 1);
    const len = Math.hypot(b.x - a.x, b.y - a.y) || 1;
    normals.push({ x: (a.y - b.y) / len, y: (b.x - a.x) / len });
  }
  return points.map((p, i) => {
    const n1 = at(normals, Math.max(0, i - 1));
    const n2 = at(normals, Math.min(normals.length - 1, i));
    let nx = n1.x + n2.x;
    let ny = n1.y + n2.y;
    const len = Math.hypot(nx, ny) || 1;
    nx /= len;
    ny /= len;
    const cos = Math.max(0.5, nx * n2.x + ny * n2.y);
    return { x: p.x + (nx * d) / cos, y: p.y + (ny * d) / cos };
  });
}

const pairKey = (a: string, b: string) => (a < b ? `${a}|${b}` : `${b}|${a}`);

/** Consecutive station pairs of a line, including a loop's closing pair. */
export function linePairs(line: Pick<LineSave, 'stations' | 'route'>): [string, string][] {
  const s = line.stations;
  const out: [string, string][] = [];
  for (let i = 0; i + 1 < s.length; i++) out.push([at(s, i), at(s, i + 1)]);
  if (line.route !== 'shuttle' && s.length >= 3) out.push([at(s, s.length - 1), at(s, 0)]);
  return out;
}

/**
 * For every stretch shared by several lines, each line's sideways offset (px), so they run
 * side by side like on a metro map. Keyed by `lineId|pairKey`.
 */
export function sharedOffsets(
  lines: readonly Pick<LineSave, 'id' | 'stations' | 'route'>[],
  spacing: number,
): Map<string, number> {
  const users = new Map<string, string[]>();
  for (const l of lines) {
    for (const [a, b] of linePairs(l)) {
      const k = pairKey(a, b);
      const list = users.get(k) ?? [];
      if (!list.includes(l.id)) list.push(l.id);
      users.set(k, list);
    }
  }
  const out = new Map<string, number>();
  for (const [k, ids] of users) {
    ids.forEach((id, i) => out.set(`${id}|${k}`, (i - (ids.length - 1) / 2) * spacing));
  }
  return out;
}

/**
 * The drawn path of one stretch a→b, offset sideways. The offset is computed in a fixed
 * direction (by station id) so two lines sharing a stretch never swap sides. `route` draws
 * the bare way (octilinear on Minha Rede, along the streets on the overworld).
 */
export function stretchPath(
  a: string,
  b: string,
  pos: (id: string) => Pt,
  offset: number,
  route: (p: Pt, q: Pt) => Pt[] = octiPath,
): Pt[] {
  const forward = a < b;
  const [p, q] = forward ? [pos(a), pos(b)] : [pos(b), pos(a)];
  const path = offsetPath(route(p, q), offset);
  return forward ? path : path.reverse();
}

// --- simulation -----------------------------------------------------------------------------------

export interface Track {
  points: Pt[];
  /** Cumulative length at each point. */
  cum: number[];
  length: number;
  /** Distance along the track of each station, in line order (a loop repeats the first at the end). */
  stops: number[];
}

/** One polyline through a line's stretches (in order). */
export function buildTrack(stretches: readonly Pt[][]): Track {
  const points: Pt[] = [];
  const cum: number[] = [];
  const stops: number[] = [];
  let total = 0;
  for (const s of stretches) {
    for (let i = 0; i < s.length; i++) {
      const p = at(s, i);
      const last = points[points.length - 1];
      if (last) total += Math.hypot(p.x - last.x, p.y - last.y);
      if (i === 0) stops.push(total);
      points.push(p);
      cum.push(total);
    }
  }
  stops.push(total);
  return { points, cum, length: total, stops };
}

export function pointAt(track: Track, dist: number): { x: number; y: number; angle: number } {
  const { points, cum } = track;
  if (points.length === 0) return { x: 0, y: 0, angle: 0 };
  if (points.length === 1) return { ...at(points, 0), angle: 0 };
  const d = Math.min(Math.max(0, dist), track.length);
  let i = 1;
  while (i < points.length - 1 && at(cum, i) < d) i++;
  // Skip zero-length pieces (joins between stretches).
  let j = i;
  while (j > 1 && at(cum, j) - at(cum, j - 1) < 1e-6) j--;
  const a = at(points, j - 1);
  const b = at(points, j);
  const span = at(cum, j) - at(cum, j - 1) || 1;
  const t = Math.min(1, Math.max(0, (d - at(cum, j - 1)) / span));
  return {
    x: a.x + (b.x - a.x) * t,
    y: a.y + (b.y - a.y) * t,
    angle: Math.atan2(b.y - a.y, b.x - a.x),
  };
}

/** Where p is closest to the track: the distance along it and how far p is from it. */
export function nearestAlong(track: Track, p: Pt): { along: number; off: number } {
  const { points, cum } = track;
  let best = { along: 0, off: Infinity };
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1];
    const b = points[i];
    if (!a || !b) continue;
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const len2 = dx * dx + dy * dy;
    const t = len2 ? Math.min(1, Math.max(0, ((p.x - a.x) * dx + (p.y - a.y) * dy) / len2)) : 0;
    const off = Math.hypot(a.x + dx * t - p.x, a.y + dy * t - p.y);
    if (off < best.off) best = { along: (cum[i - 1] ?? 0) + Math.sqrt(len2) * t, off };
  }
  if (points.length === 1 && points[0])
    best = { along: 0, off: Math.hypot(points[0].x - p.x, points[0].y - p.y) };
  return best;
}

interface Move {
  from: number;
  to: number;
  ms: number;
}

/** The train's moves over one period: station to station, with a pause at each. */
export function schedule(track: Track, route: RouteKind, speed: number, dwellMs: number): Move[] {
  const s = track.stops;
  // Without the repeated end, a shuttle's last stop is its last station.
  const forward: Move[] = [];
  for (let i = 0; i + 1 < s.length; i++) {
    const len = Math.abs(at(s, i + 1) - at(s, i));
    if (len > 0) forward.push({ from: at(s, i), to: at(s, i + 1), ms: len / speed + dwellMs });
  }
  if (route === 'shuttle') {
    const back = [...forward].reverse().map((m) => ({ from: m.to, to: m.from, ms: m.ms }));
    return [...forward, ...back];
  }
  if (route === 'loop') return forward;
  const back = [...forward].reverse().map((m) => ({ from: m.to, to: m.from, ms: m.ms }));
  return [...forward, ...back];
}

/**
 * How far along the track the train is at `tMs` (any value: the schedule repeats), and which
 * way it is heading (1 forward, -1 back). It pauses `dwellMs` at the start of each move (at a
 * station), then travels with an ease in/out.
 */
export function trainProgress(
  moves: readonly Move[],
  tMs: number,
  dwellMs: number,
): { dist: number; dir: 1 | -1; stopped: boolean } {
  const period = moves.reduce((n, m) => n + m.ms, 0);
  if (!moves.length || period <= 0) return { dist: 0, dir: 1, stopped: true };
  let t = ((tMs % period) + period) % period;
  for (const m of moves) {
    if (t > m.ms) {
      t -= m.ms;
      continue;
    }
    const dir = m.to >= m.from ? 1 : -1;
    if (t <= dwellMs) return { dist: m.from, dir, stopped: true };
    const u = (t - dwellMs) / (m.ms - dwellMs);
    const eased = u < 0.5 ? 2 * u * u : 1 - Math.pow(-2 * u + 2, 2) / 2;
    return { dist: m.from + (m.to - m.from) * eased, dir, stopped: false };
  }
  const first = at(moves, 0);
  return { dist: first.from, dir: first.to >= first.from ? 1 : -1, stopped: true };
}

/** Where the train is at `tMs` (see `trainProgress`), facing the way it goes. */
export function trainAt(
  track: Track,
  moves: readonly Move[],
  tMs: number,
  dwellMs: number,
): { x: number; y: number; angle: number; stopped: boolean } {
  const { dist, dir, stopped } = trainProgress(moves, tMs, dwellMs);
  return { ...facing(track, dist, dir), stopped };
}

/** The point `dist` along the track, its angle turned to face `dir`. */
export function facing(
  track: Track,
  dist: number,
  dir: 1 | -1,
): { x: number; y: number; angle: number } {
  const p = pointAt(track, dist);
  // at a station the segment ahead tells the way (the one behind may be a turn)
  const ahead = pointAt(track, dist + dir * 0.01);
  const angle = dir === 1 ? ahead.angle : ahead.angle + Math.PI;
  return { x: p.x, y: p.y, angle };
}

// --- navigation (D-pad between stations) -----------------------------------------------------------

export type Dir = 'up' | 'down' | 'left' | 'right';
const DIRS: Record<Dir, Pt> = {
  up: { x: 0, y: -1 },
  down: { x: 0, y: 1 },
  left: { x: -1, y: 0 },
  right: { x: 1, y: 0 },
};

/**
 * The next station in a direction: the closest within a 60° cone (straight ahead wins), or,
 * when there is none, the best one within a wider cone, so every station stays reachable.
 */
export function stationInDirection<T extends { id: string; x: number; y: number }>(
  items: readonly T[],
  fromId: string | null,
  dir: Dir,
): T | null {
  const from = items.find((n) => n.id === fromId);
  if (!from) return items[0] ?? null;
  const v = DIRS[dir];
  for (const minCos of [0.5, 0.05]) {
    let best: T | null = null;
    let bestScore = Infinity;
    for (const n of items) {
      if (n.id === from.id) continue;
      const dx = n.x - from.x;
      const dy = n.y - from.y;
      const dist = Math.hypot(dx, dy);
      if (dist === 0) continue;
      const cos = (dx * v.x + dy * v.y) / dist;
      if (cos < minCos) continue;
      const score = dist * (2 - cos);
      if (score < bestScore) {
        bestScore = score;
        best = n;
      }
    }
    if (best) return best;
  }
  return null;
}

/** `list[i]`, for indices known to be in range (throws instead of returning undefined). */
export function at<T>(list: readonly T[], i: number): T {
  const v = list[i];
  if (v === undefined) throw new RangeError(`index ${i} out of range`);
  return v;
}
