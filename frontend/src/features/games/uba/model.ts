import { isCharacterId } from '../characters/registry';
import type { CharacterId } from '../characters/types';
import type { Seat } from '../apartment/model';
import type { NpcSpot } from '../babi/model';
import {
  DIRECTIONS,
  objectClass,
  prop,
  type Direction,
  type Point,
  type RawTiledObject,
} from '../overworld/world';
import { LIGHT_KINDS, PATRON_NAMES, type LightKind, type PatronRole } from './content';

/**
 * Pure model of the tavern's extra Tiled object layers (no Phaser):
 *
 *   NPCs      → `npc`         (point) characterId, facing, pose, role, route, behavior
 *   NpcRoutes → `route_point` (point) routeId, order, waitMs
 *   RoofZones → `roof_zone`   (rect)  the roof fades out while Luís's feet are inside
 *   Lighting  → `light`       (point) kind (see LIGHT_KINDS)
 *
 * Seats and NpcSpots reuse the apartment/babi parsers.
 */
export interface RoutePoint extends Point {
  waitMs: number;
  /** Where to look while waiting there (e.g. the chef faces the stove). */
  facing?: Direction;
}

/** `R` is the scene's set of roles (the tavern's by default). */
export interface PatronPlacement<R extends string = PatronRole> extends Point {
  id: string;
  characterId: CharacterId;
  role: R;
  facing: Direction;
  pose: 'stand' | 'sit';
  /** Route id ('' = stays put). */
  route: string;
}

export interface Light extends Point {
  kind: LightKind;
}

export interface Rect {
  x: number;
  y: number;
  width: number;
  height: number;
}

function str(o: RawTiledObject, name: string, fallback = ''): string {
  const v = prop(o, name);
  return typeof v === 'string' ? v : fallback;
}

function num(o: RawTiledObject, name: string, fallback = 0): number {
  const v = prop(o, name);
  return typeof v === 'number' && Number.isFinite(v) ? v : fallback;
}

const ROLES = Object.keys(PATRON_NAMES) as PatronRole[];

export function parsePatrons<R extends string = PatronRole>(
  objects: readonly RawTiledObject[],
  roles: readonly R[] = ROLES as unknown as readonly R[],
): PatronPlacement<R>[] {
  return objects.flatMap((o) => {
    const characterId = str(o, 'characterId');
    const role = str(o, 'role') as R;
    if (objectClass(o) !== 'npc' || !isCharacterId(characterId) || !roles.includes(role)) return [];
    const facing = str(o, 'facing') as Direction;
    return [
      {
        id: o.name ?? role,
        characterId,
        role,
        x: o.x ?? 0,
        y: o.y ?? 0,
        facing: DIRECTIONS.includes(facing) ? facing : 'down',
        pose: str(o, 'pose') === 'sit' ? 'sit' : 'stand',
        route: str(o, 'route'),
      },
    ];
  });
}

/** Route points grouped by route id, in `order`. */
export function parseRoutes(objects: readonly RawTiledObject[]): Map<string, RoutePoint[]> {
  const byRoute = new Map<string, { order: number; point: RoutePoint }[]>();
  for (const o of objects) {
    if (objectClass(o) !== 'route_point') continue;
    const id = str(o, 'routeId');
    if (!id) continue;
    const list = byRoute.get(id) ?? [];
    const facing = str(o, 'facing') as Direction;
    list.push({
      order: num(o, 'order'),
      point: {
        x: o.x ?? 0,
        y: o.y ?? 0,
        waitMs: Math.max(0, num(o, 'waitMs')),
        ...(DIRECTIONS.includes(facing) ? { facing } : {}),
      },
    });
    byRoute.set(id, list);
  }
  const routes = new Map<string, RoutePoint[]>();
  for (const [id, list] of byRoute) {
    routes.set(
      id,
      list.sort((a, b) => a.order - b.order).map((e) => e.point),
    );
  }
  return routes;
}

export function parseLights(objects: readonly RawTiledObject[]): Light[] {
  return objects.flatMap((o) => {
    const kind = str(o, 'kind') as LightKind;
    if (objectClass(o) !== 'light' || !(kind in LIGHT_KINDS)) return [];
    return [{ kind, x: o.x ?? 0, y: o.y ?? 0 }];
  });
}

export function parseRoofZones(objects: readonly RawTiledObject[]): Rect[] {
  return objects
    .filter((o) => objectClass(o) === 'roof_zone')
    .map((o) => ({ x: o.x ?? 0, y: o.y ?? 0, width: o.width ?? 0, height: o.height ?? 0 }));
}

export function underRoof(zones: readonly Rect[], p: Point): boolean {
  return zones.some((z) => p.x >= z.x && p.x < z.x + z.width && p.y >= z.y && p.y < z.y + z.height);
}

/** Eases the roof's alpha towards hidden (0) or shown (1); `delta` in ms. */
export function roofAlpha(current: number, hidden: boolean, delta: number): number {
  const target = hidden ? 0 : 1;
  const step = delta / 220;
  return current < target ? Math.min(target, current + step) : Math.max(target, current - step);
}

/** Luís's and Babi's chairs at a table (variant = table id), e.g. `mesa_quieta`. */
export function tableSeats(seats: readonly Seat[], table: string): { luis?: Seat; babi?: Seat } {
  return {
    luis: seats.find((s) => s.id === `${table}:luis`),
    babi: seats.find((s) => s.id === `${table}:babi`),
  };
}

/** Where Babi starts: a configured spot id, or a random one (`roll` in [0, 1)). */
export function pickBabiSpot(
  spots: readonly NpcSpot[],
  wanted: string,
  roll: number,
): NpcSpot | undefined {
  const own = spots.filter((s) => s.characterId === 'babi');
  const exact = own.find((s) => s.id === wanted);
  if (exact) return exact;
  if (own.length === 0) return undefined;
  return own[Math.min(own.length - 1, Math.floor(roll * own.length))];
}

/** Whether Babi is here this visit. */
export function babiPresent(presence: 'present' | 'absent' | 'random', roll: number): boolean {
  return presence === 'present' || (presence === 'random' && roll < 0.5);
}

/** The next line in a pool, cycling (`index` is how many were said before). */
export function cycleLine(lines: readonly string[], index: number): string {
  return lines.length ? (lines[((index % lines.length) + lines.length) % lines.length] ?? '') : '';
}
