/**
 * Pure (Phaser-free) model of the overworld: what the Tiled object layers mean.
 * Everything here is unit-tested against the real exported map.
 *
 * Object layers and the Tiled classes (`type`) they contain:
 *   Locations   → `location`          (rect / ellipse / polygon)  locationId, displayName, subtitle
 *   Interactive → `interactable`      (rect)  interactionId, displayName, dialogue, landmark
 *   Entrances   → `entrance`          (rect)  locationId, displayName, dialogue, targetScene, targetSpawn
 *   Transitions → `scene_transition`  (rect)  locationId, targetScene, targetSpawn, enabled
 *   Spawns      → `spawn`             (point) name = spawn id, facing, default
 */

export const LOCATION_IDS = [
  'peruvian_restaurant',
  'luis_apartment',
  'villa_borghese',
  'babi_apartment',
  'bar_uba',
  'unesp',
] as const;
export type LocationId = (typeof LOCATION_IDS)[number];

export const OBJECT_LAYERS = {
  locations: 'Locations',
  interactive: 'Interactive',
  entrances: 'Entrances',
  transitions: 'Transitions',
  spawns: 'Spawns',
  /** Mapa de Aventuras: walking in discovers a place (see worldmap/model.ts). */
  discovery: 'Discovery',
} as const;

export type Direction = 'up' | 'down' | 'left' | 'right';
export const DIRECTIONS: readonly Direction[] = ['up', 'down', 'left', 'right'];
export const DIRECTION_VECTORS: Readonly<Record<Direction, { x: number; y: number }>> = {
  up: { x: 0, y: -1 },
  down: { x: 0, y: 1 },
  left: { x: -1, y: 0 },
  right: { x: 1, y: 0 },
};

export interface Point {
  x: number;
  y: number;
}

export type Shape =
  | { kind: 'rect'; x: number; y: number; width: number; height: number }
  | { kind: 'ellipse'; x: number; y: number; width: number; height: number }
  | { kind: 'polygon'; points: Point[] }
  | { kind: 'point'; x: number; y: number };

/** The subset of a Tiled JSON object we read. */
export interface RawTiledObject {
  id?: number;
  name?: string;
  type?: string;
  class?: string;
  x?: number;
  y?: number;
  width?: number;
  height?: number;
  point?: boolean;
  ellipse?: boolean;
  polygon?: Point[];
  properties?: unknown;
}

export interface LocationZone {
  id: string;
  name: string;
  subtitle: string;
  shape: Shape;
}

export interface Interaction {
  /** Stable id: `interactionId` for interactables, the object name for entrances. */
  id: string;
  kind: 'entrance' | 'interactable';
  name: string;
  locationId?: string;
  pages: string[];
  landmark: boolean;
  /** Future scene this entrance leads to, e.g. `interior:luis_apartment`. */
  targetScene?: string;
  targetSpawn?: string;
  /** Optional sub-kind from Tiled (`variant`), when several zones share one interactionId
   * (e.g. the tavern's tables or posters). */
  variant?: string;
  shape: Shape;
}

export interface SceneTransition {
  name: string;
  locationId?: string;
  targetScene: string;
  targetSpawn?: string;
  enabled: boolean;
  shape: Shape;
}

export interface SpawnPoint {
  id: string;
  x: number;
  y: number;
  facing: Direction;
  isDefault: boolean;
}

export interface OverworldData {
  locations: LocationZone[];
  interactions: Interaction[];
  transitions: SceneTransition[];
  spawns: SpawnPoint[];
}

// --- properties -------------------------------------------------------------------------

type PropValue = string | number | boolean;

export function prop(obj: { properties?: unknown }, name: string): PropValue | undefined {
  if (!Array.isArray(obj.properties)) return undefined;
  const found = (obj.properties as { name: string; value: PropValue }[]).find(
    (p) => p.name === name,
  );
  return found?.value;
}

function str(obj: RawTiledObject, name: string): string | undefined {
  const v = prop(obj, name);
  return typeof v === 'string' && v !== '' ? v : undefined;
}

export function objectClass(obj: RawTiledObject): string {
  return obj.type || obj.class || '';
}

// --- shapes ---------------------------------------------------------------------------

export function toShape(obj: RawTiledObject): Shape {
  const x = obj.x ?? 0;
  const y = obj.y ?? 0;
  if (obj.polygon) {
    return { kind: 'polygon', points: obj.polygon.map((p) => ({ x: x + p.x, y: y + p.y })) };
  }
  if (obj.point) return { kind: 'point', x, y };
  const width = obj.width ?? 0;
  const height = obj.height ?? 0;
  return obj.ellipse
    ? { kind: 'ellipse', x, y, width, height }
    : { kind: 'rect', x, y, width, height };
}

export function containsPoint(shape: Shape, px: number, py: number): boolean {
  switch (shape.kind) {
    case 'rect':
      return (
        px >= shape.x && px < shape.x + shape.width && py >= shape.y && py < shape.y + shape.height
      );
    case 'ellipse': {
      const rx = shape.width / 2;
      const ry = shape.height / 2;
      if (rx <= 0 || ry <= 0) return false;
      const dx = (px - (shape.x + rx)) / rx;
      const dy = (py - (shape.y + ry)) / ry;
      return dx * dx + dy * dy <= 1;
    }
    case 'polygon': {
      let inside = false;
      const pts = shape.points;
      for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
        const a = pts[i];
        const b = pts[j];
        if (!a || !b) continue;
        if (a.y > py !== b.y > py && px < ((b.x - a.x) * (py - a.y)) / (b.y - a.y) + a.x) {
          inside = !inside;
        }
      }
      return inside;
    }
    case 'point':
      return false;
  }
}

export function shapeBounds(shape: Shape): { x: number; y: number; width: number; height: number } {
  if (shape.kind === 'polygon') {
    const xs = shape.points.map((p) => p.x);
    const ys = shape.points.map((p) => p.y);
    const x = Math.min(...xs);
    const y = Math.min(...ys);
    return { x, y, width: Math.max(...xs) - x, height: Math.max(...ys) - y };
  }
  if (shape.kind === 'point') return { x: shape.x, y: shape.y, width: 0, height: 0 };
  return { x: shape.x, y: shape.y, width: shape.width, height: shape.height };
}

export function shapeCenter(shape: Shape): Point {
  const b = shapeBounds(shape);
  return { x: b.x + b.width / 2, y: b.y + b.height / 2 };
}

/** Distance from a point to the nearest edge of a shape's bounding box (0 inside). */
export function distanceToShape(shape: Shape, px: number, py: number): number {
  const b = shapeBounds(shape);
  const dx = Math.max(b.x - px, 0, px - (b.x + b.width));
  const dy = Math.max(b.y - py, 0, py - (b.y + b.height));
  return Math.hypot(dx, dy);
}

// --- dialogue ---------------------------------------------------------------------------

/** Dialogue is authored in Tiled as one string, pages separated by `|`. */
export function splitDialogue(text: string | undefined): string[] {
  if (!text) return [];
  return text
    .split('|')
    .map((page) => page.trim())
    .filter((page) => page.length > 0);
}

/** Group wrapped lines into pages of at most `linesPerPage` lines. */
export function paginate(lines: string[], linesPerPage: number): string[] {
  const pages: string[] = [];
  for (let i = 0; i < lines.length; i += linesPerPage) {
    pages.push(lines.slice(i, i + linesPerPage).join('\n'));
  }
  return pages;
}

// --- parsing ------------------------------------------------------------------------

function asDirection(value: PropValue | undefined): Direction {
  return DIRECTIONS.includes(value as Direction) ? (value as Direction) : 'down';
}

export function parseOverworld(
  layers: Record<string, RawTiledObject[] | undefined>,
): OverworldData {
  const locations: LocationZone[] = (layers[OBJECT_LAYERS.locations] ?? [])
    .filter((o) => objectClass(o) === 'location')
    .map((o) => ({
      id: str(o, 'locationId') ?? o.name ?? '',
      name: str(o, 'displayName') ?? o.name ?? '',
      subtitle: str(o, 'subtitle') ?? '',
      shape: toShape(o),
    }));

  const fallbackPage = '...';
  const interactions: Interaction[] = [
    ...(layers[OBJECT_LAYERS.entrances] ?? [])
      .filter((o) => objectClass(o) === 'entrance')
      .map((o): Interaction => ({
        id: o.name ?? '',
        kind: 'entrance',
        name: str(o, 'displayName') ?? o.name ?? '',
        locationId: str(o, 'locationId'),
        pages: splitDialogue(str(o, 'dialogue')).length
          ? splitDialogue(str(o, 'dialogue'))
          : [fallbackPage],
        landmark: false,
        targetScene: str(o, 'targetScene'),
        targetSpawn: str(o, 'targetSpawn'),
        shape: toShape(o),
      })),
    ...(layers[OBJECT_LAYERS.interactive] ?? [])
      .filter((o) => objectClass(o) === 'interactable')
      .map((o): Interaction => ({
        id: str(o, 'interactionId') ?? o.name ?? '',
        kind: 'interactable',
        name: str(o, 'displayName') ?? o.name ?? '',
        locationId: str(o, 'locationId'),
        pages: splitDialogue(str(o, 'dialogue')).length
          ? splitDialogue(str(o, 'dialogue'))
          : [fallbackPage],
        landmark: prop(o, 'landmark') === true,
        ...(str(o, 'variant') ? { variant: str(o, 'variant') } : {}),
        shape: toShape(o),
      })),
  ];

  const transitions: SceneTransition[] = (layers[OBJECT_LAYERS.transitions] ?? [])
    .filter((o) => objectClass(o) === 'scene_transition')
    .map((o) => ({
      name: o.name ?? '',
      locationId: str(o, 'locationId'),
      targetScene: str(o, 'targetScene') ?? '',
      targetSpawn: str(o, 'targetSpawn'),
      enabled: prop(o, 'enabled') === true,
      shape: toShape(o),
    }));

  const spawns: SpawnPoint[] = (layers[OBJECT_LAYERS.spawns] ?? [])
    .filter((o) => objectClass(o) === 'spawn')
    .map((o) => ({
      id: o.name ?? '',
      x: o.x ?? 0,
      y: o.y ?? 0,
      facing: asDirection(prop(o, 'facing')),
      isDefault: prop(o, 'default') === true,
    }));

  return { locations, interactions, transitions, spawns };
}

/** Requested spawn id if it exists, else the configured default, else the one marked default. */
export function pickSpawn(
  spawns: SpawnPoint[],
  requested: string | null | undefined,
  configuredDefault: string,
): SpawnPoint | undefined {
  return (
    spawns.find((s) => s.id === requested) ??
    spawns.find((s) => s.id === configuredDefault) ??
    spawns.find((s) => s.isDefault) ??
    spawns[0]
  );
}

export function locationAt(locations: LocationZone[], x: number, y: number): LocationZone | null {
  return locations.find((l) => containsPoint(l.shape, x, y)) ?? null;
}

/**
 * The interaction the player can trigger: the zone under the point just in front of them,
 * or the zone they are standing on.
 */
export function interactionAt(
  interactions: Interaction[],
  feet: Point,
  facing: Direction,
  reach: number,
): Interaction | null {
  const v = DIRECTION_VECTORS[facing];
  const probe = { x: feet.x + v.x * reach, y: feet.y + v.y * reach };
  return (
    interactions.find((i) => containsPoint(i.shape, probe.x, probe.y)) ??
    interactions.find((i) => containsPoint(i.shape, feet.x, feet.y)) ??
    null
  );
}

// --- launch options ---------------------------------------------------------------------

export interface LaunchOptions {
  spawn: string | null;
  debug: boolean;
  /** Start in another map, e.g. `?map=luis_apartment_interior`. */
  map: string | null;
  /** Force a visit, e.g. `?visit=babi` (dev: test future narrative events). */
  visit: string | null;
  /**
   * O Impostor do UBA straight away, in dev (`?map=uba_taverna&impostor=1&seed=42&role=impostor`):
   * a reproducible match with Luís's role forced (`impostor` or `investigador`).
   */
  impostor: {
    seed: number | null;
    role: 'impostor' | 'investigador' | null;
    /** `&guests=annie,vic,lestat`: three guest ids (impostor/guests.ts), checked there. */
    guests: string | null;
  } | null;
}

/** `?spawn=bar_uba&debug=1&map=...&visit=babi` (dev convenience; also works on the device). */
export function readLaunchOptions(search: string): LaunchOptions {
  const params = new URLSearchParams(search);
  const debug = params.get('debug');
  return {
    spawn: params.get('spawn'),
    debug: debug !== null && debug !== '0' && debug !== 'false',
    map: params.get('map'),
    visit: params.get('visit'),
    impostor: params.has('impostor') ? readImpostor(params) : null,
  };
}

function readImpostor(params: URLSearchParams): NonNullable<LaunchOptions['impostor']> {
  const seed = Number.parseInt(params.get('seed') ?? '', 10);
  const role = params.get('role');
  return {
    seed: Number.isFinite(seed) ? seed : null,
    role: role === 'impostor' || role === 'investigador' ? role : null,
    guests: params.get('guests'),
  };
}

// --- navigation (used by tests and the debug view) ---------------------------------------

/** Flood-fill walkable tiles (4-neighbour) from a start tile. `solid[i]` is row-major. */
export function reachableTiles(
  solid: ArrayLike<boolean>,
  width: number,
  height: number,
  start: { tx: number; ty: number },
): Set<number> {
  const seen = new Set<number>();
  const startIndex = start.ty * width + start.tx;
  if (solid[startIndex]) return seen;
  const queue = [startIndex];
  seen.add(startIndex);
  for (let i = queue.pop(); i !== undefined; i = queue.pop()) {
    const x = i % width;
    const y = (i - x) / width;
    const next = [
      x > 0 ? i - 1 : -1,
      x < width - 1 ? i + 1 : -1,
      y > 0 ? i - width : -1,
      y < height - 1 ? i + width : -1,
    ];
    for (const n of next) {
      if (n >= 0 && !solid[n] && !seen.has(n)) {
        seen.add(n);
        queue.push(n);
      }
    }
  }
  return seen;
}
