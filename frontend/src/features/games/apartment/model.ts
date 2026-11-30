import { isCharacterId } from '../characters/registry';
import type { CharacterId, Pose } from '../characters/types';
import {
  DIRECTIONS,
  objectClass,
  prop,
  type Direction,
  type Point,
  type RawTiledObject,
} from '../overworld/world';

/**
 * Pure model of the apartment's extra Tiled object layers (no Phaser):
 *
 *   Seats    → `seat`     (point) seatId, facing, pose (sit|lie|stand), occupant, interactionId
 *   CatSpots → `cat_spot` (point) spotId, kind (rest|sleep|eat), near, onFurniture
 *
 * Points are where the feet go (bottom-centre of a tile).
 */
export const APARTMENT_LAYERS = {
  rooms: 'Rooms',
  seats: 'Seats',
  catSpots: 'CatSpots',
  npcs: 'NPCs',
} as const;

export type { Pose };
export type SeatOccupant = 'luis' | 'babi' | 'cat';

export interface Seat extends Point {
  id: string;
  facing: Direction;
  pose: Pose;
  occupant: SeatOccupant;
  interactionId: string;
}

export type CatSpotKind = 'rest' | 'sleep' | 'eat';

export interface CatSpot extends Point {
  id: string;
  kind: CatSpotKind;
  near: string;
  /** On a sofa/bed: cats hop onto it instead of walking there. */
  onFurniture: boolean;
}

function str(o: RawTiledObject, name: string, fallback = ''): string {
  const v = prop(o, name);
  return typeof v === 'string' ? v : fallback;
}

function oneOf<T extends string>(value: string, allowed: readonly T[], fallback: T): T {
  return (allowed as readonly string[]).includes(value) ? (value as T) : fallback;
}

export function parseSeats(objects: readonly RawTiledObject[]): Seat[] {
  return objects
    .filter((o) => objectClass(o) === 'seat')
    .map((o) => ({
      id: str(o, 'seatId', o.name ?? ''),
      x: o.x ?? 0,
      y: o.y ?? 0,
      facing: oneOf(str(o, 'facing'), DIRECTIONS, 'down'),
      pose: oneOf<Pose>(str(o, 'pose'), ['stand', 'sit', 'lie'], 'sit'),
      occupant: oneOf<SeatOccupant>(str(o, 'occupant'), ['luis', 'babi', 'cat'], 'luis'),
      interactionId: str(o, 'interactionId'),
    }));
}

export function parseCatSpots(objects: readonly RawTiledObject[]): CatSpot[] {
  return objects
    .filter((o) => objectClass(o) === 'cat_spot')
    .map((o) => ({
      id: str(o, 'spotId', o.name ?? ''),
      x: o.x ?? 0,
      y: o.y ?? 0,
      kind: oneOf<CatSpotKind>(str(o, 'kind'), ['rest', 'sleep', 'eat'], 'rest'),
      near: str(o, 'near'),
      onFurniture: prop(o, 'onFurniture') === true,
    }));
}

/** The seat a character uses on a piece of furniture. */
export function seatFor(
  seats: readonly Seat[],
  interactionId: string,
  occupant: SeatOccupant,
): Seat | undefined {
  return seats.find((s) => s.interactionId === interactionId && s.occupant === occupant);
}

export function spotsNear(spots: readonly CatSpot[], near: string, kind?: CatSpotKind): CatSpot[] {
  return spots.filter((s) => s.near === near && (kind === undefined || s.kind === kind));
}

/** Cats that live here (Sirius only comes over with Babi). */
export const RESIDENT_CATS: readonly CharacterId[] = ['tocheco', 'virgilio'];

export function isResidentCat(id: string): boolean {
  return isCharacterId(id) && RESIDENT_CATS.includes(id);
}
