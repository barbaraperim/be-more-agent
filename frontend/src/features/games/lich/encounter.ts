import type { SaveData } from '../state/save';

/**
 * The encounter's phases and checkpoints (docs/lich.md). The fight itself is combat.ts; this
 * is the lifecycle around it: which phase comes next, where a player resumes after closing
 * the game, and what is saved.
 *
 * Saved in the existing `dungeon` section (no new save schema):
 * - `dungeon.flags`: `lich_started`, `lich_cp_<phase>` (safe points reached), `lich_assist`;
 * - `dungeon.bossesDefeated`: `lich`.
 * Never saved: projectiles, books, timers, the Lich's health within a phase.
 */

export type LichEncounterPhase =
  | 'intro'
  | 'physical_combat'
  | 'memory_corruption'
  | 'network_restoration'
  | 'final_strike'
  | 'aftermath'
  | 'completed';

export interface PhaseDefinition {
  next: LichEncounterPhase | null;
  /** Reaching this phase is a safe point: closing the game resumes here. */
  checkpoint: boolean;
  /** Playable in this build (the others are Milestones 2–5). */
  implemented: boolean;
}

export const PHASES: Readonly<Record<LichEncounterPhase, PhaseDefinition>> = {
  intro: { next: 'physical_combat', checkpoint: false, implemented: true },
  physical_combat: { next: 'memory_corruption', checkpoint: true, implemented: true },
  memory_corruption: { next: 'network_restoration', checkpoint: true, implemented: true },
  network_restoration: { next: 'final_strike', checkpoint: true, implemented: true },
  final_strike: { next: 'aftermath', checkpoint: true, implemented: true },
  aftermath: { next: 'completed', checkpoint: true, implemented: true },
  completed: { next: null, checkpoint: true, implemented: true },
};

export const PHASE_ORDER = Object.keys(PHASES) as LichEncounterPhase[];

const FLAG_STARTED = 'lich_started';
const FLAG_ASSIST = 'lich_assist';
const BOSS_ID = 'lich';
const checkpointFlag = (p: LichEncounterPhase): string => `lich_cp_${p}`;

function addFlag(d: SaveData, flag: string): boolean {
  if (d.dungeon.flags.includes(flag)) return false;
  d.dungeon.flags.push(flag);
  return true;
}

export function hasStarted(d: Readonly<SaveData>): boolean {
  return d.dungeon.flags.includes(FLAG_STARTED);
}

export function markStarted(d: SaveData): boolean {
  return addFlag(d, FLAG_STARTED);
}

/** The furthest safe point reached (null: start from the intro). */
export function lichCheckpoint(d: Readonly<SaveData>): LichEncounterPhase | null {
  let found: LichEncounterPhase | null = null;
  for (const p of PHASE_ORDER) {
    if (PHASES[p].checkpoint && d.dungeon.flags.includes(checkpointFlag(p))) found = p;
  }
  return found;
}

/** Records a safe point (idempotent; never goes backwards). */
export function saveCheckpoint(d: SaveData, phase: LichEncounterPhase): boolean {
  if (!PHASES[phase].checkpoint) return false;
  return addFlag(d, checkpointFlag(phase));
}

/** Where a visit to the chamber begins. */
export function entryPhase(d: Readonly<SaveData>): LichEncounterPhase {
  return lichCheckpoint(d) ?? 'intro';
}

export function isAssistOn(d: Readonly<SaveData>): boolean {
  return d.dungeon.flags.includes(FLAG_ASSIST);
}

export function setAssist(d: SaveData, on: boolean): boolean {
  if (on) return addFlag(d, FLAG_ASSIST);
  const before = d.dungeon.flags.length;
  d.dungeon.flags = d.dungeon.flags.filter((f) => f !== FLAG_ASSIST);
  return d.dungeon.flags.length !== before;
}

export function isLichDefeated(d: Readonly<SaveData>): boolean {
  return d.dungeon.bossesDefeated.includes(BOSS_ID);
}

/**
 * Whether the leaf sword was in Luís's hand when the Lich fell (the title Folha Afiada), in
 * `dungeon.flags`: `checked` once looked at (at the defeat, or later for older saves), `won`
 * when it was equipped then. Never looked at again: equipping it afterwards does not count.
 */
export const LICH_SWORD_FLAGS = { checked: 'lich_espadinha_vista', won: 'lich_espadinha' } as const;

/** Records it once, after the defeat. `equipped`: the sword was in his hand. True if new. */
export function recordLichSword(d: SaveData, equipped: boolean): boolean {
  if (!isLichDefeated(d) || d.dungeon.flags.includes(LICH_SWORD_FLAGS.checked)) return false;
  d.dungeon.flags.push(LICH_SWORD_FLAGS.checked);
  if (equipped) d.dungeon.flags.push(LICH_SWORD_FLAGS.won);
  return true;
}

/** What the boss scene reports back to the dungeon. */
export interface LichOutcome {
  /** The phase the visit ended in. */
  reached: LichEncounterPhase;
  /** Left through the pause menu or after falling. */
  left: boolean;
}

export interface LichInput {
  outfit: string;
  /** The leaf sword is equipped (unesp/leafSword.ts): only the sword's look changes. */
  leafSword?: boolean;
}
