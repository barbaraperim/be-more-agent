import {
  DIRECTIONS,
  objectClass,
  prop,
  type Direction,
  type RawTiledObject,
  type SpawnPoint,
} from '../overworld/world';
import { isCharacterId } from './registry';
import type { CharacterId } from './types';

/**
 * Where NPCs stand. Two sources, in order of preference:
 *
 * 1. An optional `NPCs` object layer in Tiled, with point objects of class `npc` and the
 *    properties `characterId`, `facing`, `behavior` (`idle` | `wander` | `cat`), `wanderRadius`
 *    and `visitOnly` (bool: only spawned during a visit).
 * 2. `DEFAULT_NPCS` below, anchored to spawn points, used while the map has no NPC layer.
 */
export const NPC_LAYER = 'NPCs';

/**
 * `cat`: the full cat routine (wander, sit, sleep, follow, eat) used indoors.
 * `resident`: someone at home moving between resting points (Babi; see entities/Resident).
 */
export type NpcBehavior = 'idle' | 'wander' | 'cat' | 'resident';

export interface NpcPlacement {
  characterId: CharacterId;
  /** Feet position in world pixels. */
  x: number;
  y: number;
  facing: Direction;
  behavior: NpcBehavior;
  /** Max distance from the start point while wandering (px). */
  wanderRadius: number;
  /** Only present during a visit (e.g. Babi at Luís's apartment). */
  visitOnly?: boolean;
}

export interface AnchoredNpc extends Omit<NpcPlacement, 'x' | 'y'> {
  /** Spawn id from the `Spawns` layer. */
  nearSpawn: string;
  /** Offset from the spawn, in pixels. */
  dx: number;
  dy: number;
}

export const DEFAULT_NPCS: readonly AnchoredNpc[] = [
  {
    characterId: 'babi',
    nearSpawn: 'babi_apartment',
    dx: 24,
    dy: 0,
    facing: 'down',
    behavior: 'idle',
    wanderRadius: 0,
  },
  {
    characterId: 'sirius',
    nearSpawn: 'babi_apartment',
    dx: 44,
    dy: 10,
    facing: 'left',
    behavior: 'wander',
    wanderRadius: 32,
  },
  {
    characterId: 'tocheco',
    nearSpawn: 'luis_apartment',
    dx: -40,
    dy: 32,
    facing: 'right',
    behavior: 'wander',
    wanderRadius: 48,
  },
  {
    characterId: 'virgilio',
    nearSpawn: 'luis_apartment',
    dx: 40,
    dy: 40,
    facing: 'left',
    behavior: 'wander',
    wanderRadius: 40,
  },
];

const BEHAVIORS: readonly NpcBehavior[] = ['idle', 'wander', 'cat', 'resident'];

/** Reads `npc` objects from the Tiled `NPCs` layer; invalid entries are skipped. */
export function parseNpcObjects(objects: readonly RawTiledObject[]): NpcPlacement[] {
  return objects.flatMap((o) => {
    const characterId = prop(o, 'characterId');
    if (objectClass(o) !== 'npc' || !isCharacterId(characterId)) return [];
    const facing = prop(o, 'facing');
    const behavior = prop(o, 'behavior');
    const radius = prop(o, 'wanderRadius');
    return [
      {
        characterId,
        x: o.x ?? 0,
        y: o.y ?? 0,
        facing: DIRECTIONS.includes(facing as Direction) ? (facing as Direction) : 'down',
        behavior: BEHAVIORS.includes(behavior as NpcBehavior) ? (behavior as NpcBehavior) : 'idle',
        wanderRadius: typeof radius === 'number' ? radius : 40,
        visitOnly: prop(o, 'visitOnly') === true,
      },
    ];
  });
}

/**
 * Resolves anchored NPCs into positions. If the requested spot is blocked, the nearest free
 * tile (searching outwards up to `maxSearch` tiles) is used instead, so map edits never
 * leave a character stuck inside a wall. NPCs whose spawn no longer exists are skipped.
 */
export function placeAnchoredNpcs(
  anchored: readonly AnchoredNpc[],
  spawns: readonly SpawnPoint[],
  isSolidTile: (tx: number, ty: number) => boolean,
  tileSize = 16,
  maxSearch = 4,
): NpcPlacement[] {
  const taken = new Set<string>();
  return anchored.flatMap((npc) => {
    const spawn = spawns.find((s) => s.id === npc.nearSpawn);
    if (!spawn) return [];
    const tx = Math.floor((spawn.x + npc.dx) / tileSize);
    const ty = Math.floor((spawn.y + npc.dy) / tileSize);
    const spawnTile = `${Math.floor(spawn.x / tileSize)},${Math.floor(spawn.y / tileSize)}`;
    for (let r = 0; r <= maxSearch; r++) {
      for (let oy = -r; oy <= r; oy++) {
        for (let ox = -r; ox <= r; ox++) {
          if (Math.max(Math.abs(ox), Math.abs(oy)) !== r) continue; // ring only
          const key = `${tx + ox},${ty + oy}`;
          if (key === spawnTile || taken.has(key) || isSolidTile(tx + ox, ty + oy)) continue;
          taken.add(key);
          const { characterId, facing, behavior, wanderRadius } = npc;
          // Feet at the bottom-centre of the tile, slightly raised so the body fits.
          return [
            {
              characterId,
              facing,
              behavior,
              wanderRadius,
              x: (tx + ox) * tileSize + tileSize / 2,
              y: (ty + oy + 1) * tileSize - 2,
            },
          ];
        }
      }
    }
    return [];
  });
}
