import type { Pose } from '../characters/types';
import {
  DIRECTIONS,
  objectClass,
  prop,
  type Direction,
  type Point,
  type RawTiledObject,
} from '../overworld/world';

/**
 * Pure model of the extra Tiled object layers in Babi's apartment (no Phaser):
 *
 *   NpcSpots → `npc_spot`     (point) spotId, characterId, facing, pose (stand|sit), near
 *   Privacy  → `private_room` (rect)  roomId, displayName, backX/backY (tile to send Luís back to)
 */
export interface NpcSpot extends Point {
  id: string;
  characterId: string;
  facing: Direction;
  pose: Extract<Pose, 'stand' | 'sit'>;
  /** The interaction it is next to (e.g. `babi_sofa`), or ''. */
  near: string;
}

export interface PrivateRoom {
  id: string;
  name: string;
  /** Doorway rectangle in pixels. */
  x: number;
  y: number;
  width: number;
  height: number;
  /** The floor tile outside the door. */
  back: { tx: number; ty: number };
}

function str(o: RawTiledObject, name: string, fallback = ''): string {
  const v = prop(o, name);
  return typeof v === 'string' ? v : fallback;
}

function num(o: RawTiledObject, name: string): number {
  const v = prop(o, name);
  return typeof v === 'number' && Number.isFinite(v) ? v : 0;
}

export function parseNpcSpots(objects: readonly RawTiledObject[]): NpcSpot[] {
  return objects
    .filter((o) => objectClass(o) === 'npc_spot')
    .map((o) => {
      const facing = str(o, 'facing');
      return {
        id: str(o, 'spotId', o.name ?? ''),
        characterId: str(o, 'characterId', 'babi'),
        x: o.x ?? 0,
        y: o.y ?? 0,
        facing: DIRECTIONS.includes(facing as Direction) ? (facing as Direction) : 'down',
        pose: str(o, 'pose') === 'sit' ? 'sit' : 'stand',
        near: str(o, 'near'),
      };
    });
}

export function parsePrivateRooms(objects: readonly RawTiledObject[]): PrivateRoom[] {
  return objects
    .filter((o) => objectClass(o) === 'private_room')
    .map((o) => ({
      id: str(o, 'roomId', o.name ?? ''),
      name: str(o, 'displayName', o.name ?? ''),
      x: o.x ?? 0,
      y: o.y ?? 0,
      width: o.width ?? 0,
      height: o.height ?? 0,
      back: { tx: num(o, 'backX'), ty: num(o, 'backY') },
    }));
}

/** Picks Babi's next spot: never the one she is at; `roll` in [0, 1). */
export function nextSpot<T extends { id: string }>(
  spots: readonly T[],
  current: string | null,
  roll: number,
): T | undefined {
  const options = spots.filter((s) => s.id !== current);
  if (options.length === 0) return spots[0];
  return options[Math.min(options.length - 1, Math.floor(roll * options.length))];
}
