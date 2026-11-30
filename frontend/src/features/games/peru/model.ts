import type { NpcSpot } from '../babi/model';
import { objectClass, prop, type RawTiledObject } from '../overworld/world';
import { isCookingStationId, type CookingStationId } from './recipes';
import { LIGHT_KINDS, type BabiSpotId, type LightKind } from './content';

/**
 * Pure model of the restaurant's own Tiled objects (no Phaser):
 *
 *   CookingStations → `cooking_station` (rect) stationId: where each station is
 *   Lighting        → `light` (point) kind (see LIGHT_KINDS)
 *
 * NPCs, routes, seats and Babi's spots reuse the tavern's and apartment's parsers.
 */
export interface StationZone {
  id: CookingStationId;
  x: number;
  y: number;
  width: number;
  height: number;
}

export function parseStations(objects: readonly RawTiledObject[]): StationZone[] {
  return objects.flatMap((o) => {
    const id = prop(o, 'stationId');
    if (objectClass(o) !== 'cooking_station' || !isCookingStationId(id)) return [];
    return [{ id, x: o.x ?? 0, y: o.y ?? 0, width: o.width ?? 0, height: o.height ?? 0 }];
  });
}

export interface PeruLight {
  kind: LightKind;
  x: number;
  y: number;
}

export function parsePeruLights(objects: readonly RawTiledObject[]): PeruLight[] {
  return objects.flatMap((o) => {
    const kind = prop(o, 'kind');
    if (objectClass(o) !== 'light' || typeof kind !== 'string' || !(kind in LIGHT_KINDS)) return [];
    return [{ kind: kind as LightKind, x: o.x ?? 0, y: o.y ?? 0 }];
  });
}

/**
 * Babi's spots for this visit: kitchen spots only once the kitchen is open. `wanted` is a
 * spot id or 'random' (`roll` in [0, 1)).
 */
export function babiRestaurantSpots(
  spots: readonly NpcSpot[],
  kitchenUnlocked: boolean,
  kitchenSpots: readonly BabiSpotId[],
): NpcSpot[] {
  return spots.filter(
    (s) =>
      s.characterId === 'babi' && (kitchenUnlocked || !kitchenSpots.includes(s.id as BabiSpotId)),
  );
}

export function pickRestaurantSpot(
  spots: readonly NpcSpot[],
  wanted: string,
  roll: number,
): NpcSpot | undefined {
  const exact = spots.find((s) => s.id === wanted);
  if (exact) return exact;
  if (spots.length === 0) return undefined;
  return spots[Math.min(spots.length - 1, Math.floor(roll * spots.length))];
}

/** Wraps a carousel index (TV slides, book pages). */
export function wrapIndex(index: number, length: number): number {
  return length > 0 ? ((index % length) + length) % length : 0;
}
