import { unlockKnowledge } from '../catedex/model';
import { completeEvent } from '../state/actions';
import type { SaveData } from '../state/save';
import { allHold, type Condition, type ConditionContext } from './conditions';

/**
 * Cross-system interactions (docs/discoveries.md): a small, data-driven layer that says which
 * extra line or option is open at a spot, from what other systems already know. It never owns
 * their state: it reads it (conditions.ts) and only remembers its own one-time events.
 *
 * - **contextual**: a short reaction to an outfit, a title, something that happened;
 * - **crossed**: a new option one system opens in another (the Carta in the theatre);
 * - **chain**: a step of a longer sequence across three or more systems.
 *
 * A spot (a slot in a scene: "Lestat's entrance at the Impostor table") asks for the best
 * definition there; the scene plays it and, only once it really finished, calls
 * `completeDiscovery` (one-time) or `ReactionMemory.note` (visit and cooldown). Leaving a
 * dialogue half-way records nothing. Mission dialogue always comes first: a scene asks a spot
 * only where nothing essential is said.
 */

export type DiscoveryKind = 'contextual' | 'crossed' | 'chain';

/**
 * - `once`: at most once per save (event `descoberta_<id>`);
 * - `visit`: once per visit of the place (forgotten when the scene is left);
 * - `always`: every time (an option the player picks on purpose);
 * - `{ cooldownMs }`: again after that long (this session only).
 */
export type RepeatPolicy = 'once' | 'visit' | 'always' | { cooldownMs: number };

/** A line: a speaker key the scene turns into a name (`bmo`, `luis`, `lestat`...). */
export interface DiscoveryLine {
  who: string;
  text: string;
}

export interface DiscoveryDefinition {
  /** Stable id (`[a-z0-9_]`): never rename one that shipped, saves remember it. */
  id: string;
  /** The spot where it can happen. */
  at: string;
  kind: DiscoveryKind;
  /** All must hold. */
  when: readonly Condition[];
  /** The highest open one wins at its spot. */
  priority: number;
  repeat: RepeatPolicy;
  /** The menu label, for a crossed option. */
  label?: string;
  /** `{disco}` and other `{name}` placeholders are filled by the scene. */
  lines: readonly DiscoveryLine[];
  /**
   * After the lines, Luís answers (a menu), then `then`. Leaving the menu ends it and records
   * nothing: it comes back.
   */
  reply?: { options: readonly string[]; then: readonly DiscoveryLine[] };
  /**
   * What Luís now knows about a cat (a `scripted` entry in cats/definitions.ts). The Catedex
   * stays the one place that knows it: this only unlocks the entry, once it finished.
   */
  catedex?: { cat: string; knowledge: string };
}

/** Fills `{name}` placeholders (unknown ones stay as they are). */
export function fillLine(text: string, vars: Readonly<Record<string, string>>): string {
  return text.replace(/\{(\w+)\}/g, (all, k: string) => vars[k] ?? all);
}

/** The narrative event of a definition (`narrative.completed`). */
export function discoveryEvent(id: string): string {
  return `descoberta_${id}`;
}

export function isDiscovered(d: Readonly<SaveData>, id: string): boolean {
  return d.narrative.completed[discoveryEvent(id)] !== undefined;
}

/** What happened this session: visits and cooldowns (never saved). */
export class ReactionMemory {
  private readonly visit = new Set<string>();
  private readonly said = new Map<string, number>();

  /** It finished now (`now` in ms). */
  note(id: string, now: number): void {
    this.visit.add(id);
    this.said.set(id, now);
  }

  /** The place was left: `visit` ones can come back. */
  leave(): void {
    this.visit.clear();
  }

  seenThisVisit(id: string): boolean {
    return this.visit.has(id);
  }

  lastSaid(id: string): number | undefined {
    return this.said.get(id);
  }
}

/** For spots whose definitions are all `once` or `always` (nothing to remember per visit). */
const NO_MEMORY = new ReactionMemory();

/** Open now: the conditions hold and its repeat policy allows it. */
export function isOpen(
  d: Readonly<SaveData>,
  def: DiscoveryDefinition,
  ctx: ConditionContext = {},
  memory: ReactionMemory = NO_MEMORY,
  now = 0,
): boolean {
  const r = def.repeat;
  if (r === 'once' && isDiscovered(d, def.id)) return false;
  if (r === 'visit' && memory.seenThisVisit(def.id)) return false;
  if (typeof r === 'object') {
    const last = memory.lastSaid(def.id);
    if (last !== undefined && now - last < r.cooldownMs) return false;
  }
  return allHold(d, def.when, ctx);
}

/** Every definition open at a spot, highest priority first (ties: definition order). */
export function openAt(
  defs: readonly DiscoveryDefinition[],
  d: Readonly<SaveData>,
  at: string,
  ctx: ConditionContext = {},
  memory: ReactionMemory = NO_MEMORY,
  now = 0,
): DiscoveryDefinition[] {
  return defs
    .map((def, i) => ({ def, i }))
    .filter(({ def }) => def.at === at && isOpen(d, def, ctx, memory, now))
    .sort((a, b) => b.def.priority - a.def.priority || a.i - b.i)
    .map(({ def }) => def);
}

/** The one to play at a spot now, or null. */
export function pickAt(
  defs: readonly DiscoveryDefinition[],
  d: Readonly<SaveData>,
  at: string,
  ctx: ConditionContext = {},
  memory: ReactionMemory = NO_MEMORY,
  now = 0,
): DiscoveryDefinition | null {
  return openAt(defs, d, at, ctx, memory, now)[0] ?? null;
}

/**
 * It really finished: the event is recorded (every kind: later definitions may read it).
 * Idempotent: true only the first time.
 */
export function completeDiscovery(d: SaveData, id: string, at?: string): boolean {
  return completeEvent(d, discoveryEvent(id), at);
}

/**
 * A definition finished: a `once` one is recorded, and its Catedex entry (if any) unlocked.
 * Returns the knowledge ids that are new (for the Catedex notification).
 */
export function finishDiscovery(d: SaveData, def: DiscoveryDefinition, at?: string): string[] {
  if (def.repeat === 'once') completeDiscovery(d, def.id, at);
  const c = def.catedex;
  return c && unlockKnowledge(d, c.cat, c.knowledge) ? [c.knowledge] : [];
}
