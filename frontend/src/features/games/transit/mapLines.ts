import type { SaveData } from '../state/save';
import { entranceOf, stationById, trainById } from './model';
import {
  at,
  buildTrack,
  linePairs,
  octiPath,
  pointAt,
  sharedOffsets,
  stretchPath,
  type Pt,
  type Track,
} from './network';
import type { LineSave } from './save';
import { streetPath } from './streets';

/**
 * The trem lines as the overworld shows them (docs/transit.md): which lines, their paths in
 * map pixels, and the small geometry the map needs. No Phaser here (see overworldTrains.ts).
 */

const TILE = 16;
/** Train speed on the map (px per ms) and the stop at each station (ms). */
export const MAP_TRAIN = { speed: 0.09, dwell: 2200, spacing: 11 } as const;
/** Luís closer than this (px) to a track: the viaduct turns see-through. */
const UNDER = 14;

/** A trem line laid out on the overworld, in pixels. */
export interface MapLine {
  line: LineSave;
  /** One path per stretch (station to station), in the line's order. */
  stretches: Pt[][];
  track: Track;
}

/**
 * Where a station is on the overworld, in pixels: right above its entrance's stairs (the trem
 * climbs them to its platform), else the station's tile. The same point for the journey's
 * view from outside, so both show the station in one place.
 */
export function platformPoint(id: string): Pt {
  const e = entranceOf(id);
  if (e?.scene === 'overworld') return { x: e.tile.x * TILE + 32, y: e.tile.y * TILE - 2 };
  const s = stationById(id);
  return s ? { x: s.x * TILE + TILE / 2, y: s.y * TILE + TILE / 2 } : { x: 0, y: 0 };
}

/**
 * The way between two stations on the overworld, in pixels: along the streets once the town is
 * known (streets.ts), else the octilinear shape of Minha Rede.
 */
export function wayBetween(p: Pt, q: Pt): Pt[] {
  return streetPath(p, q) ?? octiPath(p, q);
}

/** Which lines show on the map: active trem lines with two stations or more. */
export function mapLines(lines: readonly LineSave[]): MapLine[] {
  const shown = lines.filter((l) => l.active && l.kind === 'trem' && l.stations.length >= 2);
  // lines sharing a stretch run side by side, like on the network map
  const offsets = sharedOffsets(shown, MAP_TRAIN.spacing);
  return shown.map((line) => {
    const stretches = linePairs(line).map(([a, b]) => {
      const key = a < b ? `${a}|${b}` : `${b}|${a}`;
      return stretchPath(a, b, platformPoint, offsets.get(`${line.id}|${key}`) ?? 0, wayBetween);
    });
    return { line, stretches, track: buildTrack(stretches) };
  });
}

/** What the map shows changes only with these (a key to know when to redraw). */
export function mapKey(d: Readonly<SaveData>): string {
  return JSON.stringify(
    d.transit.lines
      .filter((l) => l.active && l.kind === 'trem')
      .map((l) => {
        const t = trainById(d, l.trainId);
        return [l.id, l.color, l.route, l.stations, t?.colors, t?.cars.length];
      }),
  );
}

/** Distance from p to the segment a–b. */
function segmentDistance(p: Pt, a: Pt, b: Pt): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const len = dx * dx + dy * dy;
  const t = len ? Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / len)) : 0;
  return Math.hypot(p.x - (a.x + dx * t), p.y - (a.y + dy * t));
}

/** True when p is within `r` px of any of the lines' tracks. */
export function isUnderTrack(lines: readonly MapLine[], p: Pt, r = UNDER): boolean {
  for (const { stretches } of lines)
    for (const s of stretches)
      for (let i = 0; i + 1 < s.length; i++)
        if (segmentDistance(p, at(s, i), at(s, i + 1)) < r) return true;
  return false;
}

/** A stable start offset per line, so trains of different lines don't move in step. */
export function phaseOf(id: string): number {
  let h = 0;
  for (const c of id) h = (h * 31 + c.charCodeAt(0)) | 0;
  return Math.abs(h) % 60_000;
}

/** The point `dist` along the track, continuing straight past either end. */
export function pointBeyond(track: Track, dist: number): Pt {
  if (dist >= 0 && dist <= track.length) return pointAt(track, dist);
  const end = dist < 0 ? 0 : track.length;
  const p = pointAt(track, end);
  const q = pointAt(track, dist < 0 ? 0.01 : track.length - 0.01);
  const over = dist < 0 ? dist : dist - track.length;
  const angle = dist < 0 ? q.angle : p.angle;
  return { x: p.x + Math.cos(angle) * over, y: p.y + Math.sin(angle) * over };
}
