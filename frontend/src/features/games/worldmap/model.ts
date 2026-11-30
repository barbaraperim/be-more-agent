/**
 * Pure (Phaser-free) model of the Mapa de Aventuras: reading the overworld's Tiled zones,
 * the fog-of-war grid, directional navigation between places, safe arrival tiles and the
 * fast-travel rules. Unit-tested in worldmap.test.ts.
 *
 * Tiled (overworld):
 *   Locations → `location`  (rect/ellipse/polygon) locationId: positions the landmark on the map
 *   Discovery → `discovery` (rect/ellipse/polygon) locationId, optional requiresOutfit:
 *               walking in discovers the place (drawn at entrances / park gates)
 *   Spawns    → arrival points named in the LocationRegistry
 */
import {
  containsPoint,
  objectClass,
  prop,
  shapeBounds,
  toShape,
  type Direction,
  type Point,
  type RawTiledObject,
  type Shape,
} from '../overworld/world';
import type { LocationDefinition } from './locations';

export const DISCOVERY_LAYER = 'Discovery';
/** Fog-of-war cell size, in tiles. */
export const FOG_CELL_TILES = 4;

export interface DiscoveryZone {
  name: string;
  locationId: string;
  requiresOutfit?: string;
  shape: Shape;
}

export interface WorldMapData {
  /** World size in px (the overworld). */
  width: number;
  height: number;
  tileSize: number;
  /** Location zone by location id (positions the landmark). */
  zones: Map<string, Shape>;
  discovery: DiscoveryZone[];
}

interface RawLayer {
  name: string;
  type: string;
  objects?: RawTiledObject[];
}

export interface RawTiledMap {
  width: number;
  height: number;
  tilewidth: number;
  tileheight: number;
  layers: RawLayer[];
}

export function parseDiscoveryZones(objects: readonly RawTiledObject[]): DiscoveryZone[] {
  return objects
    .filter((o) => objectClass(o) === 'discovery')
    .map((o) => {
      const id = prop(o, 'locationId');
      const outfit = prop(o, 'requiresOutfit');
      return {
        name: o.name ?? '',
        locationId: typeof id === 'string' ? id : '',
        requiresOutfit: typeof outfit === 'string' && outfit !== '' ? outfit : undefined,
        shape: toShape(o),
      };
    })
    .filter((z) => z.locationId !== '');
}

export function parseWorldMapData(map: RawTiledMap): WorldMapData {
  const objects = (name: string) =>
    map.layers.find((l) => l.name === name && l.type === 'objectgroup')?.objects ?? [];
  const zones = new Map<string, Shape>();
  for (const o of objects('Locations')) {
    if (objectClass(o) !== 'location') continue;
    const id = prop(o, 'locationId');
    if (typeof id === 'string' && !zones.has(id)) zones.set(id, toShape(o));
  }
  return {
    width: map.width * map.tilewidth,
    height: map.height * map.tileheight,
    tileSize: map.tilewidth,
    zones,
    discovery: parseDiscoveryZones(objects(DISCOVERY_LAYER)),
  };
}

/** Where a place's landmark is drawn: the centre of its Locations zone (world px). */
export function landmarkAnchor(data: WorldMapData, locationId: string): Point | null {
  const zone = data.zones.get(locationId);
  if (!zone) return null;
  const b = shapeBounds(zone);
  return { x: b.x + b.width / 2, y: b.y + b.height / 2 };
}

/** The discovery zone the point is in, for a place not discovered yet (first match). */
export function discoveryAt(
  zones: readonly DiscoveryZone[],
  p: Point,
  isDiscovered: (id: string) => boolean,
  outfit: string,
): DiscoveryZone | null {
  for (const z of zones) {
    if (isDiscovered(z.locationId)) continue;
    if (z.requiresOutfit && z.requiresOutfit !== outfit) continue;
    if (containsPoint(z.shape, p.x, p.y)) return z;
  }
  return null;
}

// --- fog of war ---------------------------------------------------------------------------

/** Explored cells of the overworld, stored as a hex bitset in the save. */
export class FogGrid {
  readonly cols: number;
  readonly rows: number;
  readonly cellPx: number;
  private readonly bits: Uint8Array;

  constructor(worldWidth: number, worldHeight: number, tileSize: number, hex = '') {
    this.cellPx = tileSize * FOG_CELL_TILES;
    this.cols = Math.ceil(worldWidth / this.cellPx);
    this.rows = Math.ceil(worldHeight / this.cellPx);
    this.bits = new Uint8Array(Math.ceil((this.cols * this.rows) / 8));
    for (let i = 0; i < this.bits.length && i * 2 + 1 < hex.length; i++) {
      this.bits[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16) || 0;
    }
  }

  get size(): number {
    return this.cols * this.rows;
  }

  isExplored(col: number, row: number): boolean {
    if (col < 0 || row < 0 || col >= this.cols || row >= this.rows) return false;
    const i = row * this.cols + col;
    return ((this.bits[i >> 3] ?? 0) & (1 << (i & 7))) !== 0;
  }

  set(col: number, row: number): boolean {
    if (col < 0 || row < 0 || col >= this.cols || row >= this.rows) return false;
    const i = row * this.cols + col;
    const before = this.bits[i >> 3] ?? 0;
    const after = before | (1 << (i & 7));
    this.bits[i >> 3] = after;
    return after !== before;
  }

  /** Marks every cell touching the rectangle (world px). Returns true if anything changed. */
  markRect(x: number, y: number, w: number, h: number): boolean {
    let changed = false;
    const c0 = Math.max(0, Math.floor(x / this.cellPx));
    const r0 = Math.max(0, Math.floor(y / this.cellPx));
    const c1 = Math.min(this.cols - 1, Math.floor((x + w - 1) / this.cellPx));
    const r1 = Math.min(this.rows - 1, Math.floor((y + h - 1) / this.cellPx));
    for (let r = r0; r <= r1; r++)
      for (let c = c0; c <= c1; c++) changed = this.set(c, r) || changed;
    return changed;
  }

  count(): number {
    let n = 0;
    for (let r = 0; r < this.rows; r++)
      for (let c = 0; c < this.cols; c++) if (this.isExplored(c, r)) n++;
    return n;
  }

  encode(): string {
    let out = '';
    for (const b of this.bits) out += b.toString(16).padStart(2, '0');
    return out.replace(/(00)+$/, '');
  }

  /** Cells whose centre lies inside the shape, optionally grown by `grow` cells. */
  cellsIn(shape: Shape, grow = 0): number[] {
    const inside = new Set<number>();
    const b = shapeBounds(shape);
    const c0 = Math.max(0, Math.floor(b.x / this.cellPx));
    const r0 = Math.max(0, Math.floor(b.y / this.cellPx));
    const c1 = Math.min(this.cols - 1, Math.floor((b.x + b.width) / this.cellPx));
    const r1 = Math.min(this.rows - 1, Math.floor((b.y + b.height) / this.cellPx));
    for (let r = r0; r <= r1; r++) {
      for (let c = c0; c <= c1; c++) {
        const cx = (c + 0.5) * this.cellPx;
        const cy = (r + 0.5) * this.cellPx;
        if (containsPoint(shape, cx, cy)) inside.add(r * this.cols + c);
      }
    }
    if (grow > 0) {
      for (const i of [...inside]) {
        const c = i % this.cols;
        const r = (i - c) / this.cols;
        for (let dr = -grow; dr <= grow; dr++) {
          for (let dc = -grow; dc <= grow; dc++) {
            const cc = c + dc;
            const rr = r + dr;
            if (cc >= 0 && rr >= 0 && cc < this.cols && rr < this.rows)
              inside.add(rr * this.cols + cc);
          }
        }
      }
    }
    return [...inside].sort((a, b2) => a - b2);
  }
}

// --- navigation ------------------------------------------------------------------------------

export interface MapPoint extends Point {
  id: string;
}

const DIR_VEC: Record<Direction, Point> = {
  up: { x: 0, y: -1 },
  down: { x: 0, y: 1 },
  left: { x: -1, y: 0 },
  right: { x: 1, y: 0 },
};

/**
 * The place to select when pressing a direction: the closest one roughly in that direction
 * (within ±70°), favouring straight lines. Returns null when nothing lies that way.
 */
export function pickNeighbour(
  points: readonly MapPoint[],
  fromId: string,
  direction: Direction,
): string | null {
  const from = points.find((p) => p.id === fromId);
  if (!from) return points[0]?.id ?? null;
  const v = DIR_VEC[direction];
  let best: string | null = null;
  let bestScore = Infinity;
  for (const p of points) {
    if (p.id === fromId) continue;
    const dx = p.x - from.x;
    const dy = p.y - from.y;
    const dist = Math.hypot(dx, dy);
    if (dist === 0) continue;
    const cos = (dx * v.x + dy * v.y) / dist;
    if (cos < Math.cos((70 * Math.PI) / 180)) continue;
    const score = dist * (2 - cos);
    if (score < bestScore) {
      bestScore = score;
      best = p.id;
    }
  }
  return best;
}

// --- arrival safety --------------------------------------------------------------------------

/**
 * Nearest walkable tile to (tx, ty), searching outwards (BFS over all tiles, so it also finds
 * a free tile on the other side of a wall). Null if none within `maxRadius` tiles.
 */
export function nearestOpenTile(
  isSolid: (tx: number, ty: number) => boolean,
  width: number,
  height: number,
  tx: number,
  ty: number,
  maxRadius = 12,
): { tx: number; ty: number } | null {
  const inside = (x: number, y: number) => x >= 0 && y >= 0 && x < width && y < height;
  const sx = Math.min(width - 1, Math.max(0, tx));
  const sy = Math.min(height - 1, Math.max(0, ty));
  const seen = new Set<number>([sy * width + sx]);
  let frontier: [number, number][] = [[sx, sy]];
  for (let r = 0; r <= maxRadius && frontier.length > 0; r++) {
    for (const [x, y] of frontier) if (!isSolid(x, y)) return { tx: x, ty: y };
    const next: [number, number][] = [];
    for (const [x, y] of frontier) {
      for (const [dx, dy] of [
        [1, 0],
        [-1, 0],
        [0, 1],
        [0, -1],
      ] as const) {
        const nx = x + dx;
        const ny = y + dy;
        if (inside(nx, ny) && !seen.has(ny * width + nx)) {
          seen.add(ny * width + nx);
          next.push([nx, ny]);
        }
      }
    }
    frontier = next;
  }
  return null;
}

// --- fast travel -----------------------------------------------------------------------------

export type TravelCheck =
  { ok: true } | { ok: false; reason: 'undiscovered' | 'here' | 'no_destination' | 'busy' };

/**
 * FastTravelService rules: free and unlimited, only to discovered places with a configured
 * arrival point, never to where the player already is, never during another transition.
 */
export function checkTravel(
  location: LocationDefinition | undefined,
  state: {
    isDiscovered: (id: string) => boolean;
    currentLocationId: string | null;
    sceneExists: (key: string) => boolean;
    busy: boolean;
  },
): TravelCheck {
  if (!location || !state.isDiscovered(location.id)) return { ok: false, reason: 'undiscovered' };
  if (!location.fastTravel || !location.arrival || !state.sceneExists(location.arrival.scene)) {
    return { ok: false, reason: 'no_destination' };
  }
  if (state.currentLocationId === location.id) return { ok: false, reason: 'here' };
  if (state.busy) return { ok: false, reason: 'busy' };
  return { ok: true };
}
