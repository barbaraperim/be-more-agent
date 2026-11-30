import type { RhythmJudgment, RhythmLane } from './types';

/**
 * Dance hooks (pure). The rhythm scene turns what happens in the song into a small, reusable
 * set of moves made from the existing 4-direction walk/idle frames (no new animation sheets
 * needed; a character with dance frames can map a move to them later — docs/rhythm.md).
 *
 * - Luís reacts to the beat, his hits, perfects, combo milestones and (gently) misses.
 * - Babi dances along to the music only: her moves never depend on the player's score.
 * - The audience (UBA patrons) bob, clap or cheer on phrases and milestones.
 * - The vampire outfit swaps a few moves for dramatic, cape-swirling ones.
 */

export type DanceMove =
  | 'bob' // a small hop on the beat
  | 'sway' // face left / right
  | 'step' // a step towards the lane's direction
  | 'spin' // down → right → up → left
  | 'jump' // a bigger hop
  | 'stumble' // a little wobble (a miss — never a fall)
  | 'pose' // facing the "camera", proud
  | 'clap' // quick face changes (audience)
  | 'cheer' // jump + a note (audience)
  | 'cape_swirl' // vampire: a slow spin with a lean
  | 'dramatic_lean'; // vampire: tilt and hold

export type DanceHook =
  | { type: 'start' }
  | { type: 'beat'; beat: number }
  | { type: 'phrase'; phrase: number }
  | { type: 'hit'; lane: RhythmLane; judgment: RhythmJudgment }
  | { type: 'combo'; combo: number }
  | { type: 'miss' }
  | { type: 'complete' };

export type DancerRole = 'player' | 'partner' | 'audience';

export interface DancerStyle {
  role: DancerRole;
  /** Outfit traits (`vampire`). */
  vampire?: boolean;
}

/** Every this many consecutive hits: a celebration. */
export const COMBO_MILESTONE = 25;

export function isComboMilestone(combo: number): boolean {
  return combo > 0 && combo % COMBO_MILESTONE === 0;
}

/** The move for a hook, or null (keep doing what you were doing). */
export function moveFor(hook: DanceHook, style: DancerStyle): DanceMove | null {
  const v = style.vampire === true;
  switch (style.role) {
    case 'player':
      switch (hook.type) {
        case 'start':
          return v ? 'dramatic_lean' : 'pose';
        case 'beat':
          return 'bob';
        case 'phrase':
          return null;
        case 'hit':
          return hook.judgment === 'perfeito' && v && hook.lane === 'up' ? 'cape_swirl' : 'step';
        case 'combo':
          return v ? 'cape_swirl' : 'spin';
        case 'miss':
          return 'stumble';
        case 'complete':
          return v ? 'dramatic_lean' : 'pose';
      }
      return null;
    case 'partner':
      // Babi enjoys the music, whatever the score: hits and misses don't move her.
      switch (hook.type) {
        case 'start':
          return 'pose';
        case 'beat':
          return hook.beat % 2 === 0 ? 'bob' : 'sway';
        case 'phrase':
          return hook.phrase % 4 === 3 ? 'spin' : null;
        case 'complete':
          return 'jump';
        default:
          return null;
      }
    case 'audience':
      switch (hook.type) {
        case 'beat':
          return hook.beat % 2 === 0 ? 'bob' : null;
        case 'phrase':
          return hook.phrase % 2 === 0 ? 'clap' : 'sway';
        case 'combo':
          return 'cheer';
        case 'complete':
          return 'cheer';
        default:
          return null;
      }
  }
}

/** Beat index (from 0) at song time `t`, for a track's BPM and chart offset. */
export function beatAt(t: number, bpm: number, offsetMs = 0): number {
  return Math.floor((t - offsetMs) / (60000 / bpm));
}
