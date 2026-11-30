import { LANES, type RhythmLane } from './types';

/**
 * Screen layout of the rhythm game at 400x240 (pure). The dancers use the upper half; the four
 * lanes the lower half, with the receptors at the top of the lanes and the notes rising
 * towards them (as in the concept art). Every position is a function of song time, so it can
 * never drift from the audio.
 */

export const STAGE = { x: 0, y: 0, w: 400, h: 118 } as const;
export const LANE_W = 34;
export const LANE_GAP = 4;
export const LANES_X = Math.round(
  200 - (LANES.length * LANE_W + (LANES.length - 1) * LANE_GAP) / 2,
);
export const LANES_TOP = 118;
export const LANES_BOTTOM = 240;
/** Centre of the receptors. */
export const RECEPTOR_Y = 132;
export const NOTE_W = 28;
export const NOTE_H = 18;
/** Notes appear just below the screen and travel up to the receptors. */
export const SPAWN_Y = LANES_BOTTOM + NOTE_H / 2;

/** How long a note is on screen before its time (ms), by note speed 1–5. */
export const LEAD_MS: Readonly<Record<number, number>> = {
  1: 1700,
  2: 1350,
  3: 1100,
  4: 900,
  5: 720,
};

export function leadTime(speed: number): number {
  return LEAD_MS[speed] ?? LEAD_MS[3] ?? 1100;
}

export function laneX(lane: RhythmLane): number {
  const i = LANES.indexOf(lane);
  return LANES_X + i * (LANE_W + LANE_GAP) + LANE_W / 2;
}

/** Pixels per ms for a note speed. */
export function pxPerMs(speed: number): number {
  return (SPAWN_Y - RECEPTOR_Y) / leadTime(speed);
}

/** Y of a note (its centre) due at `noteAt`, at song time `t`. Past notes go above. */
export function noteY(noteAt: number, t: number, speed: number): number {
  return RECEPTOR_Y + (noteAt - t) * pxPerMs(speed);
}

/** Song-time window of notes to draw at `t` (a little after the receptor, for misses). */
export function visibleWindow(t: number, speed: number): { from: number; to: number } {
  const tail = (RECEPTOR_Y - LANES_TOP + NOTE_H) / pxPerMs(speed);
  return { from: t - tail, to: t + leadTime(speed) };
}
