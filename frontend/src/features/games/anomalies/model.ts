import { completeEvent, isEventDone } from '../state/actions';
import type { SaveData } from '../state/save';
import { isActive, unlocked, visibleConnections } from '../cartography/model';
import { pendingHypothesis } from '../cartography/hypotheses';
import {
  ANOMALIES,
  ANOMALY_IDS,
  ANOMALY_TEXT,
  BOOK_OBJECT,
  CHAMBER_TEXT,
  DESCRIPTION_VARIANTS,
  LINK_TARGETS,
  RECALL,
  RECIPE_TARGETS,
  SPACING_MS,
  STATUE_SEEN_EVENT,
  anomalyEvent,
  reminderEvent,
  type AnomalyDefinition,
  type AnomalyTrigger,
  type DescriptionVariant,
} from './content';

/**
 * Anomalias Cartográficas, pure rules (docs/lich.md §7). Three layers, kept apart:
 *
 * - the real game state (memories, recipes, records, connections): only READ here;
 * - the saved Cartografia: only read too (a gap never removes a connection);
 * - the presentation: what the screen shows for a moment (fx.ts, the views), plus one saved
 *   fact per manifestation, `narrative.completed['anomalia_<id>']`, so it plays once.
 *
 * `dueAnomaly` answers "should something strange happen here, now?" for a trigger. At most one
 * answer, and only inside its chapter window: a save far into the story never gets the old
 * ones, and never several at once.
 */

export interface AnomalyContext {
  /** Now, in ms (Date.now() in the game; fixed in tests). */
  nowMs: number;
  /** A minigame is running: never. */
  minigame?: boolean;
}

export type Pair = readonly [string, string];

export function isPresented(d: Readonly<SaveData>, id: string): boolean {
  return isEventDone(d, anomalyEvent(id));
}

/** Saves that it was shown (idempotent). The only write an anomaly ever makes. */
export function markPresented(d: SaveData, id: string, at?: string): boolean {
  return completeEvent(d, anomalyEvent(id), at);
}

/** Ids already shown, in campaign order. */
export function presentedIds(d: Readonly<SaveData>): string[] {
  return ANOMALIES.filter((a) => isPresented(d, a.id)).map((a) => a.id);
}

/** When the most recent manifestation was shown (ms), or null. */
export function lastPresentedMs(d: Readonly<SaveData>): number | null {
  let last: number | null = null;
  for (const a of ANOMALIES) {
    const at = d.narrative.completed[anomalyEvent(a.id)];
    if (!at) continue;
    const t = Date.parse(at);
    if (Number.isFinite(t)) last = last === null ? t : Math.max(last, t);
  }
  return last;
}

/** Inside its chapter window (and the pattern has something to compare). */
export function inWindow(d: Readonly<SaveData>, a: AnomalyDefinition): boolean {
  if (!a.after.every((u) => unlocked(d, u))) return false;
  if (a.before && unlocked(d, a.before)) return false;
  if (a.needsSeen) {
    const earlier = ANOMALIES.slice(0, ANOMALIES.indexOf(a));
    if (earlier.filter((x) => isPresented(d, x.id)).length < a.needsSeen) return false;
  }
  return true;
}

/** The first of `prefs` that is a connection on the sheet right now (either direction). */
export function visibleTarget(d: Readonly<SaveData>, prefs: readonly Pair[]): Pair | null {
  const visible = new Set(visibleConnections(d).flatMap((c) => [`${c.a}|${c.b}`, `${c.b}|${c.a}`]));
  return prefs.find(([a, b]) => visible.has(`${a}|${b}`)) ?? null;
}

/** The pattern: every line that went missing before and is still on the sheet. */
export function patternTargets(d: Readonly<SaveData>): Pair[] {
  const out: Pair[] = [];
  const link = isPresented(d, ANOMALY_IDS.link) ? visibleTarget(d, LINK_TARGETS) : null;
  const meal = isPresented(d, ANOMALY_IDS.recipe) ? visibleTarget(d, RECIPE_TARGETS) : null;
  if (link) out.push(link);
  if (meal) out.push(meal);
  // Shown through the record or the music only: the first lines with Babi stand in.
  if (!out.length) {
    const any = visibleTarget(d, LINK_TARGETS);
    if (any) out.push(any);
  }
  return out;
}

/** The Rome memory variant for `memory`, if it can glitch now. */
export function descriptionVariant(
  d: Readonly<SaveData>,
  memory: string,
): DescriptionVariant | null {
  const v = DESCRIPTION_VARIANTS.find((x) => x.memory === memory);
  if (!v) return null;
  if (v.requiresEvent && !isEventDone(d, v.requiresEvent)) return null;
  return v;
}

/** What the anomaly needs on screen is there (a line to interrupt, a caption...). */
function hasTarget(d: Readonly<SaveData>, a: AnomalyDefinition, t: AnomalyTrigger): boolean {
  switch (a.kind) {
    case 'connection_gap':
      return visibleTarget(d, a.id === ANOMALY_IDS.recipe ? RECIPE_TARGETS : LINK_TARGETS) !== null;
    case 'pattern':
      return patternTargets(d).length > 0;
    case 'description':
      return t.kind === 'memory_viewed' && descriptionVariant(d, t.memory) !== null;
    case 'reductive_text':
      return t.kind === 'dungeon_object' && t.object === BOOK_OBJECT;
    default:
      return true;
  }
}

/**
 * The manifestation to show for this trigger now, or null. Never during a minigame, never
 * before the project exists, never one already shown, never outside its chapter, never two
 * close together (except the ones Luís walks up to himself).
 */
export function dueAnomaly(
  d: Readonly<SaveData>,
  trigger: AnomalyTrigger,
  ctx: AnomalyContext,
): AnomalyDefinition | null {
  if (ctx.minigame || !isActive(d)) return null;
  const last = lastPresentedMs(d);
  for (const a of ANOMALIES) {
    if (a.trigger !== trigger.kind || isPresented(d, a.id)) continue;
    if (!inWindow(d, a) || !hasTarget(d, a, trigger)) continue;
    if (a.spaced && last !== null && ctx.nowMs - last < SPACING_MS) return null;
    return a;
  }
  return null;
}

/**
 * Would this manifestation happen if Luís went where it lives? The Cartografia's need their
 * line on the sheet and no hypothesis waiting (the sheet offers that first, and the reminder
 * would be spent on it); the music only needs a record on Babi's player; the Rome photo needs
 * one of its memories found (Memórias shows it again); the stone book needs the statue seen
 * (it is behind a gate in the dungeon). The prologue's record is never reminded: it is on the
 * story's path.
 */
function reachable(d: Readonly<SaveData>, a: AnomalyDefinition): boolean {
  switch (a.trigger) {
    case 'cartography_opened':
      return hasTarget(d, a, { kind: 'cartography_opened' }) && pendingHypothesis(d) === null;
    case 'record_playing':
      return true;
    case 'memory_viewed':
      return DESCRIPTION_VARIANTS.some(
        (v) => d.memories[v.memory] !== undefined && descriptionVariant(d, v.memory) !== null,
      );
    case 'dungeon_object':
      return isEventDone(d, STATUE_SEEN_EVENT);
    default:
      return false;
  }
}

/**
 * The manifestation BMO should remind Luís of, or null: one that could happen now (its
 * chapter, its target, the spacing) and that BMO has not mentioned yet. Once per
 * manifestation; ignoring it can still let the chapter's window close. The scene says
 * `ANOMALY_TEXT.reminder` for the Cartografia's, `reminderElsewhere` for the others.
 */
export function reminderDue(d: Readonly<SaveData>, ctx: AnomalyContext): AnomalyDefinition | null {
  if (ctx.minigame || !isActive(d)) return null;
  const last = lastPresentedMs(d);
  for (const a of ANOMALIES) {
    if (isPresented(d, a.id) || isEventDone(d, reminderEvent(a.id))) continue;
    if (!inWindow(d, a) || !reachable(d, a)) continue;
    if (a.spaced && last !== null && ctx.nowMs - last < SPACING_MS) return null;
    return a;
  }
  return null;
}

/** What BMO says for this manifestation's reminder. */
export function reminderLines(a: AnomalyDefinition): readonly string[] {
  if (a.trigger === 'cartography_opened') return ANOMALY_TEXT.reminder;
  return ANOMALY_TEXT.reminderElsewhere[a.trigger] ?? ANOMALY_TEXT.reminder;
}

export function markReminded(d: SaveData, id: string): boolean {
  return completeEvent(d, reminderEvent(id));
}

// --- the chamber -----------------------------------------------------------------------------

/** "A música." "A fotografia."...: what this save showed, in a fixed order, once each. */
export function recallLines(d: Readonly<SaveData>): string[] {
  const keys = new Set(
    ANOMALIES.filter((a) => a.recall && isPresented(d, a.id)).map((a) => a.recall),
  );
  return RECALL.filter((r) => keys.has(r.key)).map((r) => r.line);
}

/**
 * BMO's recognition in Phase II, after the Lich's reductions: it names what it saw before and
 * understands that the connections were what went missing. With nothing seen, it still
 * understands, without pretending to remember.
 */
export function chamberRecognition(d: Readonly<SaveData>): string[] {
  const recalled = recallLines(d);
  if (!recalled.length) return [...CHAMBER_TEXT.bmoRealizesFresh];
  return [...CHAMBER_TEXT.bmoRecognizes, ...recalled, ...CHAMBER_TEXT.bmoRealizes];
}

/** The prologue's record card, with the cat that came (or none). */
export function recordCardLines(catName: string | null): string[] {
  return ANOMALY_TEXT.record.lines(catName ?? ANOMALY_TEXT.record.fallbackCat);
}

// --- the shared look (pure parts, tested) ------------------------------------------------------

/**
 * One step of a text losing its letters: `t` from 0 (intact) to 1 (every letter gone to '#').
 * Spaces and punctuation stay, so the shape of the sentence stays readable.
 */
export function eroded(text: string, t: number, seed = 7): string {
  const chars = [...text];
  const letters = chars.flatMap((ch, i) => (/\p{L}|\d/u.test(ch) ? [i] : []));
  const order = letters
    .map((i) => ({ i, k: ((i + 1) * 2654435761 + seed * 97) % 1000 }))
    .sort((x, y) => x.k - y.k)
    .map((x) => x.i);
  const gone = new Set(order.slice(0, Math.round(order.length * Math.min(1, Math.max(0, t)))));
  return chars.map((ch, i) => (gone.has(i) ? '#' : ch)).join('');
}
