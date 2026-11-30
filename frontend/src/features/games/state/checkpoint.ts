import type { Direction } from '../overworld/world';
import type { SaveData } from './save';

/**
 * Where to put the player when an adventure continues (pure; the scene applies it).
 *
 * Order of preference:
 * 1. the saved position, if its map still exists (the scene then checks it is not inside a
 *    wall: see `positionIsSafe`, falling back to the checkpoint or the map's entrance);
 * 2. the last safe checkpoint (a map + one of its spawn points);
 * 3. the configurable starting place (Luís's apartment).
 *
 * The position is only ever saved while Luís stands still with nothing running (no dialogue,
 * transition, teleport, cooking or combat: see ExplorationScene.savePosition) and is cleared
 * when a fast travel starts, so a restore never lands mid-action. Progress is never touched.
 */
export const START_SCENE = 'luis_apartment_interior';

export type RestoreTarget =
  | { kind: 'position'; scene: string; x: number; y: number; facing: Direction }
  | { kind: 'checkpoint'; scene: string; spawn: string; facing: Direction }
  | { kind: 'start'; scene: string };

export function resolveRestore(
  save: Readonly<SaveData>,
  sceneExists: (key: string) => boolean,
  startScene: string = START_SCENE,
): RestoreTarget {
  const p = save.position;
  if (p && sceneExists(p.scene)) return { kind: 'position', ...p };
  const c = save.checkpoint;
  if (c && sceneExists(c.scene)) return { kind: 'checkpoint', ...c };
  return { kind: 'start', scene: startScene };
}

/** A saved position is usable when the tile under the feet (and the map) allow standing there. */
export function positionIsSafe(
  p: { x: number; y: number },
  map: { width: number; height: number; tileSize: number },
  isSolid: (tx: number, ty: number) => boolean,
): boolean {
  if (!(p.x >= 0 && p.y >= 0 && p.x < map.width && p.y < map.height)) return false;
  const tx = Math.floor(p.x / map.tileSize);
  const ty = Math.floor((p.y - 2) / map.tileSize);
  return !isSolid(tx, ty);
}
