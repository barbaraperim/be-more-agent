import { completeEvent, isEventDone } from '../state/actions';
import type { SaveData } from '../state/save';
import { discoveredNodes, isActive, nodeById, unlocked } from './model';
import {
  HYPOTHESES,
  INTERPRETATIONS,
  MAX_CANDIDATES,
  MIN_CANDIDATES,
  NEUTRAL_LINES,
  type HypothesisDefinition,
} from './hypothesisContent';

/**
 * Hipóteses Cartográficas, pure rules (docs/cartography.md). No Phaser.
 *
 * Two kinds of connection live on the sheet:
 * - **discovered** (content.ts `CONNECTIONS`): derived from progress, never stored, never
 *   removable;
 * - **authored**: drawn by Luís, stored as a normalized pair id (`a__b`, ids sorted) in
 *   `affectionNetwork.connections`, a field the save already had (no schema change, older
 *   saves simply have none).
 *
 * A hypothesis moment is done when its event `hipotese_<id>` is in `narrative.completed`;
 * its notification is remembered in `affectionNetwork.announced` as `h:<id>`. Nothing here is
 * a score: no pair is right or wrong, and no connection is needed for the ending.
 */

export interface AuthoredConnection {
  /** The normalized pair id (`a__b`, ids sorted). */
  id: string;
  a: string;
  b: string;
}

const SEPARATOR = '__';

/** One id per pair, whatever the order: `pairId('b', 'a') === pairId('a', 'b')`. */
export function pairId(a: string, b: string): string {
  return a < b ? `${a}${SEPARATOR}${b}` : `${b}${SEPARATOR}${a}`;
}

export function parsePair(id: string): [string, string] | null {
  const parts = id.split(SEPARATOR);
  if (parts.length !== 2) return null;
  const [a, b] = parts as [string, string];
  return a && b && a !== b ? [a, b] : null;
}

/**
 * Luís's connections whose two nodes are on the sheet (a node from newer content, or one
 * hidden again, keeps its pair stored but not drawn).
 */
export function authoredConnections(
  d: Readonly<SaveData>,
  discovered: ReadonlySet<string> = new Set(discoveredNodes(d).map((n) => n.id)),
): AuthoredConnection[] {
  return d.affectionNetwork.connections.flatMap((id) => {
    const pair = parsePair(id);
    if (!pair || !discovered.has(pair[0]) || !discovered.has(pair[1])) return [];
    return [{ id: pairId(pair[0], pair[1]), a: pair[0], b: pair[1] }];
  });
}

export function isAuthored(d: Readonly<SaveData>, a: string, b: string): boolean {
  return d.affectionNetwork.connections.includes(pairId(a, b));
}

export type ConnectCheck = 'ok' | 'same' | 'duplicate' | 'unknown';

/** Can Luís draw a line between these two? Only between two different discovered nodes, once. */
export function canConnect(d: Readonly<SaveData>, a: string, b: string): ConnectCheck {
  if (a === b) return 'same';
  const ids = new Set(discoveredNodes(d).map((n) => n.id));
  if (!ids.has(a) || !ids.has(b)) return 'unknown';
  return isAuthored(d, a, b) ? 'duplicate' : 'ok';
}

/** Stores Luís's connection. True only if it was valid and new. */
export function addAuthored(d: SaveData, a: string, b: string): boolean {
  if (canConnect(d, a, b) !== 'ok') return false;
  d.affectionNetwork.connections.push(pairId(a, b));
  return true;
}

/** Removes one of Luís's connections (the discovered ones cannot be). True if it existed. */
export function removeAuthored(d: SaveData, a: string, b: string): boolean {
  const id = pairId(a, b);
  const list = d.affectionNetwork.connections;
  const i = list.indexOf(id);
  if (i < 0) return false;
  list.splice(i, 1);
  return true;
}

/** A small stable hash, so the same pair always gets the same neutral line. */
function hash(s: string): number {
  let h = 0;
  for (const ch of s) h = (h * 31 + (ch.codePointAt(0) ?? 0)) >>> 0;
  return h;
}

/** BMO's reading of a pair: a specific one when written, else a neutral line. */
export function interpretation(a: string, b: string): readonly string[] {
  const match = INTERPRETATIONS.find(
    (i) => (i.a.includes(a) && i.b.includes(b)) || (i.a.includes(b) && i.b.includes(a)),
  );
  if (match) return match.lines;
  return [NEUTRAL_LINES[hash(pairId(a, b)) % NEUTRAL_LINES.length] ?? 'BMO vai guardar isso.'];
}

export function isSpecificInterpretation(a: string, b: string): boolean {
  return !NEUTRAL_LINES.includes(interpretation(a, b)[0] ?? '');
}

// --- the moments -----------------------------------------------------------------------

export const hypothesisEvent = (h: HypothesisDefinition): string => `hipotese_${h.id}`;
/** "Não" when BMO offers it: never offered again (an event: older saves load as they are). */
export const hypothesisDeclinedEvent = (h: HypothesisDefinition): string =>
  `hipotese_recusada_${h.id}`;
const announceKey = (h: HypothesisDefinition): string => `h:${h.id}`;

export function hypothesisById(id: string): HypothesisDefinition | undefined {
  return HYPOTHESES.find((h) => h.id === id);
}

export function isHypothesisDone(d: Readonly<SaveData>, h: HypothesisDefinition): boolean {
  return isEventDone(d, hypothesisEvent(h));
}

/** The nodes it highlights now: the first discovered of each slot, at most five. */
export function hypothesisCandidates(d: Readonly<SaveData>, h: HypothesisDefinition): string[] {
  const found = new Set(discoveredNodes(d).map((n) => n.id));
  const out: string[] = [];
  for (const slot of h.slots) {
    const id = slot.find((x) => found.has(x) && !out.includes(x));
    if (id) out.push(id);
    if (out.length >= MAX_CANDIDATES) break;
  }
  return out;
}

/** Some pair among the candidates is still free to draw. */
function hasFreePair(d: Readonly<SaveData>, ids: readonly string[]): boolean {
  return ids.some((a, i) => ids.slice(i + 1).some((b) => !isAuthored(d, a, b)));
}

export function isHypothesisDeclined(d: Readonly<SaveData>, h: HypothesisDefinition): boolean {
  return isEventDone(d, hypothesisDeclinedEvent(h));
}

/** Luís said "Não": this one is not offered again; the next ones still come in their time. */
export function declineHypothesis(d: SaveData, h: HypothesisDefinition): boolean {
  return completeEvent(d, hypothesisDeclinedEvent(h));
}

/**
 * It can be played now: its time has come, it is not done nor declined, and enough nodes are
 * on the sheet.
 */
export function isHypothesisAvailable(d: Readonly<SaveData>, h: HypothesisDefinition): boolean {
  if (!isActive(d) || isHypothesisDone(d, h) || isHypothesisDeclined(d, h)) return false;
  if (!unlocked(d, h.availableWhen)) return false;
  const ids = hypothesisCandidates(d, h);
  return ids.length >= MIN_CANDIDATES && hasFreePair(d, ids);
}

/**
 * The hypothesis waiting for Luís, if any: only one at a time, the oldest available. A save
 * far into the story gets them one by one, never all at once.
 */
export function pendingHypothesis(d: Readonly<SaveData>): HypothesisDefinition | null {
  return HYPOTHESES.find((h) => isHypothesisAvailable(d, h)) ?? null;
}

/** The pending hypothesis, if BMO has not mentioned it yet. */
export function hypothesisToAnnounce(d: Readonly<SaveData>): HypothesisDefinition | null {
  const h = pendingHypothesis(d);
  return h && !d.affectionNetwork.announced.includes(announceKey(h)) ? h : null;
}

export function markHypothesisAnnounced(d: SaveData, h: HypothesisDefinition): boolean {
  const key = announceKey(h);
  if (d.affectionNetwork.announced.includes(key)) return false;
  d.affectionNetwork.announced.push(key);
  return true;
}

export function completeHypothesis(d: SaveData, h: HypothesisDefinition): boolean {
  return completeEvent(d, hypothesisEvent(h));
}

/** Free drawing (from any record's page) opens after the first hypothesis. */
export function canDrawFreely(d: Readonly<SaveData>): boolean {
  return isActive(d) && HYPOTHESES.some((h) => isHypothesisDone(d, h));
}

/** The other end of one of Luís's connections, from `nodeId`. */
export function authoredOf(
  d: Readonly<SaveData>,
  nodeId: string,
): { connection: AuthoredConnection; other: string }[] {
  return authoredConnections(d).flatMap((c) =>
    c.a === nodeId
      ? [{ connection: c, other: c.b }]
      : c.b === nodeId
        ? [{ connection: c, other: c.a }]
        : [],
  );
}

/** Every node a hypothesis may ever ask about exists in the content (checked by the tests). */
export function hypothesisNodeIds(h: HypothesisDefinition): string[] {
  return h.slots.flat().filter((id) => nodeById(id) !== undefined);
}
