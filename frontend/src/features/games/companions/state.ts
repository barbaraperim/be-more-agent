import type { CompanionProgress, CompanionWaitSpot, SaveData } from '../state/save';
import { catLivesIn, isCatId } from '../cats/definitions';
import { COMPANIONS, policyFor, type CompanionDefinition } from './definitions';
import { IMPOSTOR_SCENE_HOST, impostorChapterActive } from '../impostor/quest';

/**
 * Companion persistence (pure: draft functions for `SaveStore.update`). Every function is
 * idempotent and returns whether something changed. Only assignments are stored: who
 * accompanies Luís, where a companion waits, which map her independent routine is in.
 */

export function companionProgress(d: Readonly<SaveData>, id: string): Readonly<CompanionProgress> {
  return d.companions.members[id] ?? { mode: 'independent', waitingAt: null, location: null };
}

function member(d: SaveData, id: string): CompanionProgress {
  return (d.companions.members[id] ??= { mode: 'independent', waitingAt: null, location: null });
}

/** "Vamos passear?": she accompanies Luís. False if someone else already does. */
export function inviteCompanion(d: SaveData, id: string): boolean {
  const active = d.companions.active;
  if (active && active !== id) return false;
  const m = member(d, id);
  if (m.mode === 'following') return false;
  m.mode = 'following';
  m.waitingAt = null;
  d.companions.active = id;
  return true;
}

/** "Esperar aqui": she stays at this tile until Luís comes back. */
export function waitHere(d: SaveData, id: string, spot: CompanionWaitSpot): boolean {
  if (d.companions.active !== id) return false;
  const m = member(d, id);
  const same =
    m.mode === 'waiting' &&
    m.waitingAt?.scene === spot.scene &&
    m.waitingAt.tx === spot.tx &&
    m.waitingAt.ty === spot.ty;
  if (same) return false;
  m.mode = 'waiting';
  m.waitingAt = { ...spot };
  return true;
}

/** "Continuar juntos" while she waits. */
export function resumeCompanion(d: SaveData, id: string): boolean {
  if (d.companions.active !== id) return false;
  const m = member(d, id);
  if (m.mode !== 'waiting') return false;
  m.mode = 'following';
  m.waitingAt = null;
  return true;
}

/**
 * "Nos vemos depois!": back to her own routine, at `stayAt` (a routine map) or her home.
 * Never silent: the scene shows her goodbye before calling this.
 */
export function dismissCompanion(
  d: SaveData,
  def: CompanionDefinition,
  stayAt: string | null,
): boolean {
  const m = member(d, def.id);
  if (m.mode === 'independent') return false;
  m.mode = 'independent';
  m.waitingAt = null;
  m.location = stayAt && isRoutineStop(def, stayAt) ? stayAt : def.home;
  if (d.companions.active === def.id) d.companions.active = null;
  return true;
}

export function isRoutineStop(def: CompanionDefinition, scene: string): boolean {
  return def.routine.some((r) => r.scene === scene);
}

/** Where her independent routine is right now (scene key). */
export function independentScene(
  d: Readonly<SaveData>,
  def: CompanionDefinition,
  options: { visiting?: boolean } = {},
): string {
  // A visit (narrative flag `visits.babi`, or `?visit=babi` in dev) takes her to Luís's home.
  if (def.id === 'babi' && (options.visiting || d.visits.babi)) return 'luis_apartment_interior';
  // Chapter V (Uma mesa de suspeitos): she is at the UBA's table, waiting for a fifth player.
  if (def.id === 'babi' && impostorChapterActive(d)) return IMPOSTOR_SCENE_HOST;
  const location = companionProgress(d, def.id).location;
  return location && isRoutineStop(def, location) ? location : def.home;
}

export type Presence =
  | { kind: 'following' }
  | { kind: 'waiting'; tx: number; ty: number }
  | { kind: 'independent' }
  | { kind: 'absent' };

/**
 * Is the companion on this map, and how? The single source of truth that keeps her from
 * ever appearing twice: following/waiting excludes her independent routine everywhere.
 */
export function presenceIn(
  d: Readonly<SaveData>,
  def: CompanionDefinition,
  scene: string,
  options: { visiting?: boolean } = {},
): Presence {
  const m = companionProgress(d, def.id);
  if (m.mode === 'following' && d.companions.active === def.id) {
    const policy = policyFor(def, scene);
    return policy === 'allowed' ? { kind: 'following' } : { kind: 'absent' };
  }
  if (m.mode === 'waiting' && d.companions.active === def.id) {
    const w = m.waitingAt;
    return w && w.scene === scene ? { kind: 'waiting', tx: w.tx, ty: w.ty } : { kind: 'absent' };
  }
  return independentScene(d, def, options) === scene ? { kind: 'independent' } : { kind: 'absent' };
}

/** What happens to a following companion when Luís goes to `target`. */
export function transitionOutcome(
  d: Readonly<SaveData>,
  def: CompanionDefinition,
  target: string,
): 'comes' | 'waits_outside' | 'hidden' | 'scripted' | 'not_following' {
  const m = companionProgress(d, def.id);
  if (m.mode !== 'following' || d.companions.active !== def.id) return 'not_following';
  const policy = policyFor(def, target);
  return policy === 'allowed' ? 'comes' : policy;
}

/**
 * Independent routine: when Luís changes maps (and is not walking into hers), she may move
 * to another of her places. `rolls` are two numbers in [0, 1).
 *
 * Her home is the exception: when Luís walks into it, she is always there (the story sends
 * him to find her at home, and nothing in the game says where else she went).
 */
export function advanceRoutine(
  d: SaveData,
  def: CompanionDefinition,
  target: string,
  rolls: [number, number],
): boolean {
  const m = member(d, def.id);
  if (m.mode !== 'independent' || d.visits.babi) return false;
  const current = independentScene(d, def);
  if (current === target) return false;
  if (target === def.home) {
    m.location = def.home;
    return true;
  }
  if (rolls[0] >= def.routineMoveChance) return false;
  const options = def.routine.filter((r) => r.scene !== current && r.weight > 0);
  const total = options.reduce((s, r) => s + r.weight, 0);
  if (total <= 0) return false;
  let pick = rolls[1] * total;
  const next = options.find((r) => (pick -= r.weight) < 0) ?? options[options.length - 1];
  if (!next) return false;
  m.location = next.scene;
  return true;
}

/**
 * Generic NPC placements (Tiled `NPCs`, overworld defaults) skip characters owned by their
 * own systems: companions (the CompanionManager places them) and cats outside their habitat.
 */
export function sceneMaySpawnNpc(characterId: string, scene: string): boolean {
  if (Object.values(COMPANIONS).some((c) => c.characterId === characterId)) return false;
  return !isCatId(characterId) || catLivesIn(characterId, scene);
}
