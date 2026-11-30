import type { Direction, Point } from '../overworld/world';
import type { FollowConfig } from './definitions';

/**
 * Following, as pure functions (unit-tested without Phaser). The controller records Luís's
 * footsteps (breadcrumbs), asks `planFollow` a few times per second where to go, and steers
 * there with `steerAxis`. Paths through the NavGrid are only planned when she is blocked.
 */

/** Luís's recent positions, newest last. Recorded only when he moved `spacing` px. */
export class Breadcrumbs {
  private points: Point[] = [];

  constructor(
    private readonly spacing: number,
    private readonly max: number,
  ) {}

  get length(): number {
    return this.points.length;
  }

  get all(): readonly Point[] {
    return this.points;
  }

  reset(at?: Point): void {
    this.points = at ? [{ x: at.x, y: at.y }] : [];
  }

  /** True when a new crumb was added. */
  record(p: Point): boolean {
    const last = this.points[this.points.length - 1];
    if (last && Math.hypot(p.x - last.x, p.y - last.y) < this.spacing) return false;
    this.points.push({ x: p.x, y: p.y });
    if (this.points.length > this.max) this.points.shift();
    return true;
  }

  /** The point `distance` px back along the trail from `from` (Luís now), or the oldest. */
  pointBehind(from: Point, distance: number): Point | null {
    let left = distance;
    let prev = from;
    for (let i = this.points.length - 1; i >= 0; i--) {
      const p = this.points[i] as Point;
      const seg = Math.hypot(prev.x - p.x, prev.y - p.y);
      if (seg >= left && seg > 0) {
        const t = left / seg;
        return { x: prev.x + (p.x - prev.x) * t, y: prev.y + (p.y - prev.y) * t };
      }
      left -= seg;
      prev = p;
    }
    return this.points[0] ? { ...this.points[0] } : null;
  }
}

/** Beside Luís, on the side she is already on (stable), perpendicular to where he faces. */
export function sideBySidePoint(
  hero: Point,
  facing: Direction,
  self: Point,
  offset: number,
): Point {
  if (facing === 'left' || facing === 'right') {
    const side = self.y >= hero.y ? 1 : -1;
    return { x: hero.x, y: hero.y + side * offset };
  }
  const side = self.x >= hero.x ? 1 : -1;
  return { x: hero.x + side * offset, y: hero.y };
}

export type FollowPlan =
  | { kind: 'stay'; face: Direction | null }
  | { kind: 'move'; to: Point; fast: boolean }
  | { kind: 'reposition'; to: Point };

export interface FollowInput {
  self: Point;
  hero: Point;
  heroFacing: Direction;
  heroMoving: boolean;
  /** Was walking last plan (hysteresis between `distance` and `resumeDistance`). */
  walking: boolean;
  trail: Breadcrumbs;
  config: FollowConfig;
  /** Open area (Villa Borghese...) where walking side by side is allowed. */
  sideBySide: boolean;
  isOpen(p: Point): boolean;
  /** Off camera (a reposition is never seen). */
  isHidden(p: Point): boolean;
  now: number;
  lastReposition: number;
}

function towards(from: Point, to: Point): Direction {
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  return Math.abs(dx) > Math.abs(dy) ? (dx > 0 ? 'right' : 'left') : dy > 0 ? 'down' : 'up';
}

/** Decides what the follower does next. Pure: same input, same plan. */
export function planFollow(i: FollowInput): FollowPlan {
  const { self, hero, config: c } = i;
  const dist = Math.hypot(hero.x - self.x, hero.y - self.y);

  // Lost (far behind, e.g. blocked by a wall): put her back on the trail, never in sight.
  if (
    dist > c.lostDistance &&
    i.isHidden(self) &&
    i.now - i.lastReposition >= c.repositionCooldownMs
  ) {
    const back = hiddenTrailPoint(i) ?? null;
    if (back) return { kind: 'reposition', to: back };
  }

  if (i.sideBySide) {
    const side = sideBySidePoint(hero, i.heroFacing, self, c.sideOffset);
    const mid = { x: (side.x + self.x) / 2, y: (side.y + self.y) / 2 };
    if (i.isOpen(side) && i.isOpen(mid)) {
      const d = Math.hypot(side.x - self.x, side.y - self.y);
      if (d <= 3) return { kind: 'stay', face: i.heroMoving ? i.heroFacing : towards(self, hero) };
      return { kind: 'move', to: side, fast: d > c.catchUpDistance };
    }
  }

  const threshold = i.walking ? c.distance : c.resumeDistance;
  if (dist <= threshold) return { kind: 'stay', face: i.heroMoving ? null : towards(self, hero) };
  const target = i.trail.pointBehind(hero, c.distance) ?? hero;
  return { kind: 'move', to: target, fast: dist > c.catchUpDistance };
}

/** The newest breadcrumb that is off camera and walkable (to come back into view walking). */
function hiddenTrailPoint(i: FollowInput): Point | null {
  const all = i.trail.all;
  for (let k = all.length - 1; k >= 0; k--) {
    const p = all[k] as Point;
    if (i.isHidden(p) && i.isOpen(p)) return p;
  }
  return null;
}

/**
 * 4-directional steering without zig-zag: keeps the current axis until it is lined up
 * (within `snap` px), then switches. Returns the direction, or null when arrived.
 */
export function steerAxis(
  from: Point,
  to: Point,
  axis: 'x' | 'y',
  snap = 2,
): { dir: Direction | null; axis: 'x' | 'y' } {
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  if (Math.abs(dx) <= snap && Math.abs(dy) <= snap) return { dir: null, axis };
  let a = axis;
  if (a === 'x' && Math.abs(dx) <= snap) a = 'y';
  else if (a === 'y' && Math.abs(dy) <= snap) a = 'x';
  const dir: Direction = a === 'x' ? (dx > 0 ? 'right' : 'left') : dy > 0 ? 'down' : 'up';
  return { dir, axis: a };
}

/**
 * Where a companion appears when Luís enters a map: a Tiled spawn `<spawn>_companion` when
 * the map has one, else the first walkable tile behind/beside him (never on him).
 */
export function arrivalPoint(
  hero: Point,
  facing: Direction,
  tile: number,
  isOpen: (p: Point) => boolean,
  companionSpawn?: Point | null,
): Point {
  if (companionSpawn && isOpen(companionSpawn)) return companionSpawn;
  const back: Record<Direction, Point> = {
    up: { x: 0, y: 1 },
    down: { x: 0, y: -1 },
    left: { x: 1, y: 0 },
    right: { x: -1, y: 0 },
  };
  const b = back[facing];
  const side = { x: b.y, y: b.x };
  const candidates = [
    b,
    side,
    { x: -side.x, y: -side.y },
    { x: b.x + side.x, y: b.y + side.y },
    { x: b.x - side.x, y: b.y - side.y },
    { x: -b.x, y: -b.y },
  ];
  for (const c of candidates) {
    const p = { x: hero.x + c.x * tile, y: hero.y + c.y * tile };
    if (isOpen(p)) return p;
  }
  return { x: hero.x, y: hero.y };
}
