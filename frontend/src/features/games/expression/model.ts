import type { SaveData } from '../state/save';
import { completeEvent, isEventDone, recordDecision } from '../state/actions';
import { isRegistered } from '../catedex/model';
import { isActive } from '../cartography/model';

/**
 * Expressive moments (docs/expression.md): small choices about HOW Luís takes part in a scene,
 * never WHAT happens. Pure logic, unit-tested; the lines are data in `content.ts` and the scenes
 * only play them (`ExplorationScene.expressive`).
 *
 * Hard rules, kept true here:
 * - no score, meter, tally or approval anywhere; every option is legitimate;
 * - a choice is persisted only when a planned callback needs it (`persist`);
 * - cancelling an optional talk records nothing.
 */

/** A plain string is said by the moment's speaker; `{ speaker, text }` by someone else. */
export type Line = string | { speaker: string; text: string };

export interface ExpressionConditions {
  /** Scene keys where it is offered. */
  scenes?: readonly string[];
  /** World-map location id (e.g. villa_borghese). */
  location?: string;
  /** All these narrative events are done. */
  events?: readonly string[];
  /** At least one of these narrative events is done. */
  anyEvent?: readonly string[];
  /** None of these narrative events is done. */
  notEvents?: readonly string[];
  /** This cat is in the Catedex. */
  cat?: string;
  /** The Projeto Cartografia has started. */
  projectActive?: boolean;
}

export interface MomentOption {
  /** Stable: saves may refer to it (`persist`). */
  id: string;
  /** What Luís says or does. Short: it must fit BMO's 5-inch screen. */
  label: string;
  /** The specific reaction to this option. */
  reply: readonly Line[];
  /** Only offered when these hold. */
  when?: ExpressionConditions;
  /** Internal mark for an in-scene callback (e.g. Lestat's). Never shown, never saved. */
  tag?: string;
}

export interface Moment {
  /** Stable id (`[a-z0-9_]`). */
  id: string;
  /** Who says the plain-string lines. */
  speaker: string;
  /** The observation, question or comment before the options (may be empty). */
  prompt: readonly Line[];
  options: readonly MomentOption[];
  /** Said after any reply: the way back to the main flow. */
  after?: readonly Line[];
  /** Menu title (none by default: the options sit above the dialogue box). */
  title?: string;
  /**
   * B / START. 'cancel': an optional talk; nothing is said and nothing is recorded.
   * 'silence': the moment is part of a flow; Luís says nothing, `silence` plays, the flow goes on.
   */
  onCancel: 'cancel' | 'silence';
  silence?: readonly Line[];
  /** Plays once per save (the scene checks `isMomentSeen`). */
  once?: boolean;
  /** Keep the chosen option (narrative.decisions) because a callback reads it later. */
  persist?: boolean;
}

/** A conversation Luís starts himself: a moment, or just a few lines. */
export interface Topic {
  id: string;
  label: string;
  moment?: string;
  /** Without a moment: these lines (said by `speaker`). */
  lines?: readonly Line[];
  speaker?: string;
  when?: ExpressionConditions;
  /** The other one wants to ask this (BMO): a dot on the menu until it was talked about once. */
  asks?: boolean;
}

/** A later reference to a persisted choice. Said once. */
export interface Callback {
  id: string;
  decision: { moment: string; option: string };
  speaker: string;
  lines: readonly Line[];
}

export interface ExpressionContext {
  scene: string;
  location: string | null;
}

export type Resolution =
  | { kind: 'cancel' }
  | { kind: 'silence'; lines: readonly Line[] }
  | { kind: 'option'; option: MomentOption; lines: readonly Line[] };

/** narrative.decisions key of a persisted moment. */
export function decisionKey(momentId: string): string {
  return `expr_${momentId}`;
}

/** narrative.completed id: the moment was played (not which option). */
export function seenKey(momentId: string): string {
  return `expr_${momentId}`;
}

export function callbackKey(callbackId: string): string {
  return `cb_${callbackId}`;
}

export function conditionsHold(
  d: Readonly<SaveData>,
  w: ExpressionConditions | undefined,
  c: ExpressionContext,
): boolean {
  if (!w) return true;
  if (w.scenes && !w.scenes.includes(c.scene)) return false;
  if (w.location && w.location !== c.location) return false;
  if (w.events && !w.events.every((e) => isEventDone(d, e))) return false;
  if (w.anyEvent && !w.anyEvent.some((e) => isEventDone(d, e))) return false;
  if (w.notEvents && w.notEvents.some((e) => isEventDone(d, e))) return false;
  if (w.cat && !isRegistered(d, w.cat)) return false;
  if (w.projectActive && !isActive(d)) return false;
  return true;
}

/** The options to offer now (conditions applied), in their order. */
export function optionsNow(
  d: Readonly<SaveData>,
  moment: Moment,
  c: ExpressionContext,
): MomentOption[] {
  return moment.options.filter((o) => conditionsHold(d, o.when, c));
}

/** What a pick means. `pick` is the chosen option id, or null for B / START. */
export function resolvePick(moment: Moment, pick: string | null): Resolution {
  const option = pick === null ? undefined : moment.options.find((o) => o.id === pick);
  if (!option) {
    return moment.onCancel === 'cancel'
      ? { kind: 'cancel' }
      : { kind: 'silence', lines: [...(moment.silence ?? []), ...(moment.after ?? [])] };
  }
  return { kind: 'option', option, lines: [...option.reply, ...(moment.after ?? [])] };
}

/**
 * Records what must be remembered after a moment was played (inside `save.update`): that it
 * was seen, and the option only when `persist`. A cancelled optional talk records nothing.
 */
export function recordMoment(d: SaveData, moment: Moment, resolution: Resolution): boolean {
  if (resolution.kind === 'cancel') return false;
  let changed = completeEvent(d, seenKey(moment.id));
  if (moment.persist && resolution.kind === 'option') {
    changed = recordDecision(d, decisionKey(moment.id), resolution.option.id) || changed;
  }
  return changed;
}

export function isMomentSeen(d: Readonly<SaveData>, momentId: string): boolean {
  return isEventDone(d, seenKey(momentId));
}

/** The persisted option of a moment, or null. */
export function momentDecision(d: Readonly<SaveData>, momentId: string): string | null {
  return d.narrative.decisions[decisionKey(momentId)] ?? null;
}

/** Topics to offer now; `once` moments already played are left out. */
export function availableTopics(
  d: Readonly<SaveData>,
  topics: readonly Topic[],
  c: ExpressionContext,
  moments: Readonly<Record<string, Moment>>,
): Topic[] {
  return topics.filter((t) => {
    if (!conditionsHold(d, t.when, c)) return false;
    const m = t.moment ? moments[t.moment] : undefined;
    if (t.moment && !m) return false;
    if (m?.once && isMomentSeen(d, m.id)) return false;
    return true;
  });
}

/** Someone wants to ask Luís something (a dot on the menu), never an interruption. */
export function hasQuestion(
  d: Readonly<SaveData>,
  topics: readonly Topic[],
  c: ExpressionContext,
  moments: Readonly<Record<string, Moment>>,
): boolean {
  return availableTopics(d, topics, c, moments).some(
    (t) => t.asks && t.moment && !isMomentSeen(d, t.moment),
  );
}

/** The callback is due: its choice was made and it was not said yet. */
export function callbackDue(d: Readonly<SaveData>, cb: Callback): boolean {
  if (isEventDone(d, callbackKey(cb.id))) return false;
  return momentDecision(d, cb.decision.moment) === cb.decision.option;
}

export function markCallback(d: SaveData, cb: Callback): boolean {
  return completeEvent(d, callbackKey(cb.id));
}

/** In-scene callbacks: every pick of this conversation carried `tag` (no global counter). */
export function allTagged(picks: readonly (MomentOption | null)[], tag: string): boolean {
  return picks.length > 0 && picks.every((p) => p?.tag === tag);
}
