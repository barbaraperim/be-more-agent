import { recoverPage, RECIPE_PAGES } from '../peru/recipes';
import { objectClass, prop, type Point, type RawTiledObject } from '../overworld/world';
import type { SaveData } from '../state/save';
import {
  BOOKS,
  CATALOG,
  LIGHT_KINDS,
  SHELVES,
  type BookDefinition,
  type LightKind,
} from './content';

/**
 * Pure model of the library and dungeon's extra Tiled layers, and the hooks the future
 * dungeon logic plugs into (no Phaser):
 *
 *   LockedDoors    → `locked_door`     (rect)  doorId, requires ("key:x" | "puzzle:x" | "flag:x")
 *   PuzzleObjects  → `puzzle_object`   (rect)  puzzleId, kind, order, roomId, solution
 *   EnemySpawns    → `enemy_spawn`     (point) enemyType, roomId, count, enabled
 *   Collectibles   → `collectible`     (point/rect) collectibleType, itemId | recipeId, roomId
 *   Areas          → `location`        (rect)  roomId (dungeon rooms)
 *   Lighting       → `light`           (point) kind (see LIGHT_KINDS)
 *   Ambient        → `ambient`         (point) kind (floating_book, dust), roomId
 *
 * Nothing here is gameplay yet: puzzles, enemies and the recipe page only exist as data plus
 * registries, so the dungeon scene stays independent from the library scene.
 */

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

function rect(o: RawTiledObject): Rect {
  return { x: o.x ?? 0, y: o.y ?? 0, width: o.width ?? 0, height: o.height ?? 0 };
}

// --- locked doors -----------------------------------------------------------------------------

export type Requirement =
  | { kind: 'key'; id: string }
  | { kind: 'puzzle'; id: string }
  | { kind: 'flag'; id: string }
  | { kind: 'none' };

/** "key:chave_arquivo" / "puzzle:simbolos" / "flag:library.dungeonUnlocked" / "". */
export function parseRequirement(text: string): Requirement {
  const [kind, id] = text.split(':', 2);
  if (!id) return { kind: 'none' };
  if (kind === 'key' || kind === 'puzzle' || kind === 'flag') return { kind, id };
  return { kind: 'none' };
}

export interface LockedDoor extends Rect {
  id: string;
  requires: Requirement;
  /** Gates whose bars run top-to-bottom (taller than wide). */
  vertical: boolean;
  targetScene: string;
  targetSpawn: string;
}

export function parseLockedDoors(objects: readonly RawTiledObject[]): LockedDoor[] {
  return objects.flatMap((o) => {
    const id = str(o, 'doorId');
    if (objectClass(o) !== 'locked_door' || !id) return [];
    return [
      {
        id,
        ...rect(o),
        requires: parseRequirement(str(o, 'requires')),
        vertical: prop(o, 'vertical') === true,
        targetScene: str(o, 'targetScene'),
        targetSpawn: str(o, 'targetSpawn'),
      },
    ];
  });
}

/** Whether a requirement is met by the save (flags: "library.dungeonUnlocked" or a dungeon flag). */
export function requirementMet(req: Requirement, save: Readonly<SaveData>): boolean {
  switch (req.kind) {
    case 'none':
      return true;
    case 'key':
      return save.inventory.items.includes(req.id);
    case 'puzzle':
      return save.dungeon.puzzlesSolved.includes(req.id);
    case 'flag':
      if (req.id === 'library.dungeonUnlocked') return save.library.dungeonUnlocked;
      // The Lich is the dungeon's boss: beating him opens the treasure.
      if (req.id === 'dungeon.bossDefeated' && save.dungeon.bossesDefeated.length > 0) return true;
      return save.dungeon.flags.includes(req.id.replace(/^dungeon\./, ''));
  }
}

/** A door is open once recorded as open, or when its requirement is met. */
export function doorOpen(door: LockedDoor, save: Readonly<SaveData>): boolean {
  return save.dungeon.doorsOpen.includes(door.id) || requirementMet(door.requires, save);
}

/** The tiles a closed door blocks ("x,y" keys, like HomeScene.blockedTiles). */
export function doorTiles(door: Rect, tile: number): string[] {
  const out: string[] = [];
  for (let y = Math.floor(door.y / tile); y < Math.ceil((door.y + door.height) / tile); y++) {
    for (let x = Math.floor(door.x / tile); x < Math.ceil((door.x + door.width) / tile); x++) {
      out.push(`${x},${y}`);
    }
  }
  return out;
}

// --- puzzles, enemies, collectibles --------------------------------------------------------

export const PUZZLE_KINDS = [
  'book_order',
  'movable_shelf',
  'symbol',
  'discipline_match',
  'catalog_clue',
  'key_item',
  'floor_switch',
  'hidden_inscription',
] as const;
export type PuzzleKind = (typeof PUZZLE_KINDS)[number];

export interface PuzzleObject extends Rect {
  name: string;
  puzzleId: string;
  kind: PuzzleKind;
  order: number;
  roomId: string;
  /** Comma-separated answer for kinds that have one (book_order). */
  solution: string[];
  enabled: boolean;
}

export function parsePuzzleObjects(objects: readonly RawTiledObject[]): PuzzleObject[] {
  return objects.flatMap((o) => {
    const kind = str(o, 'kind') as PuzzleKind;
    const puzzleId = str(o, 'puzzleId');
    if (objectClass(o) !== 'puzzle_object' || !puzzleId || !PUZZLE_KINDS.includes(kind)) return [];
    const solution = str(o, 'solution');
    return [
      {
        name: o.name ?? puzzleId,
        ...rect(o),
        puzzleId,
        kind,
        order: num(o, 'order'),
        roomId: str(o, 'roomId'),
        solution: solution ? solution.split(',').map((s) => s.trim()) : [],
        enabled: prop(o, 'enabled') !== false,
      },
    ];
  });
}

/** Pieces of each puzzle, in solution order. */
export function groupPuzzles(pieces: readonly PuzzleObject[]): Map<string, PuzzleObject[]> {
  const out = new Map<string, PuzzleObject[]>();
  for (const p of pieces) out.set(p.puzzleId, [...(out.get(p.puzzleId) ?? []), p]);
  for (const list of out.values()) list.sort((a, b) => a.order - b.order);
  return out;
}

/** Whether a sequence of activated piece orders matches the puzzle (symbols, switches). */
export function sequenceSolved(
  pieces: readonly PuzzleObject[],
  activated: readonly number[],
): boolean {
  const expected = [...pieces].sort((a, b) => a.order - b.order).map((p) => p.order);
  return (
    expected.length > 0 &&
    expected.length === activated.length &&
    expected.every((o, i) => o === activated[i])
  );
}

export const ENEMY_TYPES = [
  'possessed_textbook',
  'floating_cursed_book',
  'ink_creature',
  'academic_ghost',
  'paper_stack',
  'small_creature',
  'boss',
] as const;
export type EnemyType = (typeof ENEMY_TYPES)[number];

export interface EnemySpawn extends Point {
  id: string;
  type: EnemyType;
  roomId: string;
  count: number;
  enabled: boolean;
}

export function parseEnemySpawns(objects: readonly RawTiledObject[]): EnemySpawn[] {
  return objects.flatMap((o) => {
    const type = str(o, 'enemyType') as EnemyType;
    if (objectClass(o) !== 'enemy_spawn' || !ENEMY_TYPES.includes(type)) return [];
    return [
      {
        id: o.name ?? type,
        type,
        x: o.x ?? 0,
        y: o.y ?? 0,
        roomId: str(o, 'roomId'),
        count: Math.max(1, Math.min(3, num(o, 'count', 1))),
        enabled: prop(o, 'enabled') === true,
      },
    ];
  });
}

export type CollectibleType = 'key' | 'clue' | 'recipe_page';

export interface Collectible extends Point {
  id: string;
  type: CollectibleType;
  /** key / clue id. */
  itemId: string;
  /** recipe_page: the recipe it belongs to ('' = not assigned yet). */
  recipeId: string;
  roomId: string;
  enabled: boolean;
}

export function parseCollectibles(objects: readonly RawTiledObject[]): Collectible[] {
  return objects.flatMap((o) => {
    const type = str(o, 'collectibleType') as CollectibleType;
    if (objectClass(o) !== 'collectible' || !['key', 'clue', 'recipe_page'].includes(type))
      return [];
    const r = rect(o);
    return [
      {
        id: o.name ?? type,
        type,
        x: r.x + r.width / 2,
        y: r.y + r.height / 2,
        itemId: str(o, 'itemId'),
        recipeId: str(o, 'recipeId'),
        roomId: str(o, 'roomId'),
        enabled: prop(o, 'enabled') === true,
      },
    ];
  });
}

/** Collectibles that should appear: enabled, not picked up, and (pages) assigned to a recipe. */
export function activeCollectibles(
  items: readonly Collectible[],
  save: Readonly<SaveData>,
): Collectible[] {
  return items.filter(
    (c) =>
      c.enabled &&
      !save.dungeon.collected.includes(c.id) &&
      (c.type !== 'recipe_page' || RECIPE_PAGES.some((p) => p.recipeId === c.recipeId)),
  );
}

/**
 * Picks a collectible up, through the existing systems: keys and clues go to
 * `inventory.items`; a lost recipe page goes through the restaurant's `recoverPage`
 * (the chef then restores it). True when something new was picked up.
 */
export function collect(draft: SaveData, item: Collectible): boolean {
  if (draft.dungeon.collected.includes(item.id)) return false;
  if (item.type === 'recipe_page') {
    const page = RECIPE_PAGES.find((p) => p.recipeId === item.recipeId);
    if (!page || !recoverPage(draft, page.id)) return false;
  } else if (item.itemId && !draft.inventory.items.includes(item.itemId)) {
    draft.inventory.items.push(item.itemId);
  }
  draft.dungeon.collected.push(item.id);
  return true;
}

// --- rooms, lights, ambient ------------------------------------------------------------------

export interface Room extends Rect {
  id: string;
  name: string;
}

export function parseRooms(objects: readonly RawTiledObject[]): Room[] {
  return objects.flatMap((o) => {
    const id = str(o, 'roomId');
    if (objectClass(o) !== 'location' || !id) return [];
    return [{ id, name: str(o, 'displayName', id), ...rect(o) }];
  });
}

/** The room a point is in (rooms do not overlap); null in a corridor. */
export function roomAt(rooms: readonly Room[], p: Point): Room | null {
  return (
    rooms.find((r) => p.x >= r.x && p.x < r.x + r.width && p.y >= r.y && p.y < r.y + r.height) ??
    null
  );
}

export interface UnespLight extends Point {
  kind: LightKind;
}

export function parseUnespLights(objects: readonly RawTiledObject[]): UnespLight[] {
  return objects.flatMap((o) => {
    const kind = str(o, 'kind');
    if (objectClass(o) !== 'light' || !(kind in LIGHT_KINDS)) return [];
    return [{ kind: kind as LightKind, x: o.x ?? 0, y: o.y ?? 0 }];
  });
}

export interface AmbientPoint extends Point {
  kind: 'floating_book' | 'dust';
  roomId: string;
}

export function parseAmbient(objects: readonly RawTiledObject[]): AmbientPoint[] {
  return objects.flatMap((o) => {
    const kind = str(o, 'kind');
    if (objectClass(o) !== 'ambient' || (kind !== 'floating_book' && kind !== 'dust')) return [];
    return [{ kind, x: o.x ?? 0, y: o.y ?? 0, roomId: str(o, 'roomId') }];
  });
}

// --- the library's books and catalogue --------------------------------------------------------

export function booksOnShelf(shelfId: string): BookDefinition[] {
  const ids = SHELVES[shelfId]?.books ?? [];
  return ids.flatMap((id) => BOOKS.filter((b) => b.id === id));
}

export function catalogSearch(id: string): (typeof CATALOG.searches)[number] | undefined {
  return CATALOG.searches.find((s) => s.id === id);
}

// --- hooks for the future dungeon logic ---------------------------------------------------------

/**
 * Handlers the future dungeon modules register. The scene calls them when Luís interacts with
 * a puzzle piece, enters a room with enemy spawns, and so on. With nothing registered, the
 * scene just shows the piece's description: nothing is mandatory and nothing can fail.
 */
export interface PuzzleContext {
  piece: PuzzleObject;
  pieces: readonly PuzzleObject[];
  save: Readonly<SaveData>;
}
export type PuzzleHandler = (context: PuzzleContext) => Promise<'solved' | 'progress' | 'none'>;
export type EnemySpawner = (spawn: EnemySpawn) => { destroy(): void };

const puzzleHandlers = new Map<PuzzleKind, PuzzleHandler>();
const enemySpawners = new Map<EnemyType, EnemySpawner>();

export function registerPuzzle(kind: PuzzleKind, handler: PuzzleHandler): () => void {
  puzzleHandlers.set(kind, handler);
  return () => {
    if (puzzleHandlers.get(kind) === handler) puzzleHandlers.delete(kind);
  };
}

export function puzzleHandler(kind: PuzzleKind): PuzzleHandler | undefined {
  return puzzleHandlers.get(kind);
}

export function registerEnemy(type: EnemyType, spawner: EnemySpawner): () => void {
  enemySpawners.set(type, spawner);
  return () => {
    if (enemySpawners.get(type) === spawner) enemySpawners.delete(type);
  };
}

export function enemySpawner(type: EnemyType): EnemySpawner | undefined {
  return enemySpawners.get(type);
}
