import {
  completeEvent,
  completeObjective,
  completeQuest,
  isEventDone,
  reachMilestone,
  startQuest,
} from '../state/actions';
import { CHAPTERS, CHAPTER_TEXT, type ChapterDefinition, type ChapterObjective } from './chapters';
import { MEMORIES } from '../state/memories';
import type { SaveData } from '../state/save';
import {
  CARTOGRAPHY_TEXT,
  CONNECTIONS,
  MILESTONES,
  NODES,
  OBSERVATIONS,
  STORY,
  type ConnectionDefinition,
  type NodeDefinition,
  type NodeUnlock,
  type ObservationDefinition,
} from './content';

/**
 * Projeto Cartografia, pure logic. Nodes and connections are DERIVED from existing progress
 * (memories, Catedex, places, recipes, records, narrative events): nothing is stored twice.
 * The save only keeps what cannot be derived, in `affectionNetwork`:
 * - `announced`: ids already notified ("n:<node>", "c:<connection>"), so nothing is announced
 *   twice, even after a reload;
 * - `viewedEntries`: nodes and observations opened ("n:<node>", "o:<observation>").
 */

export type Stage = 1 | 2 | 3 | 4;

export function isActive(d: Readonly<SaveData>): boolean {
  return isEventDone(d, STORY.activated);
}

export function unlocked(d: Readonly<SaveData>, u: NodeUnlock): boolean {
  switch (u.kind) {
    case 'active':
      return isActive(d);
    case 'event':
      return isEventDone(d, u.id);
    case 'memory':
      return d.memories[u.id] !== undefined;
    case 'cat':
      return d.catedex.cats[u.id] !== undefined;
    case 'location':
      return d.exploration.locations[u.id] !== undefined;
    case 'recipe':
      return d.restaurant.recipes[u.id]?.learned === true;
    case 'record':
      return d.rhythm.records.collected[u.id] !== undefined;
    case 'activity':
      return d.npcs.babi?.conversations.includes(`activity_${u.id}`) === true;
    case 'milestone':
      return d.narrative.milestones.includes(u.id);
    case 'mural':
      return d.library.muralSeen;
    case 'quest': {
      const status = d.quests[u.id]?.status;
      return status === 'active' || status === 'completed';
    }
    case 'any':
      return u.of.some((x) => unlocked(d, x));
    case 'all':
      return u.of.every((x) => unlocked(d, x));
  }
}

/** Discovered nodes, in definition order. Empty until the project is activated. */
export function discoveredNodes(d: Readonly<SaveData>): NodeDefinition[] {
  if (!isActive(d)) return [];
  return NODES.filter((n) => unlocked(d, n.unlock));
}

/** Connections whose two nodes are discovered (and whose extra condition holds). */
export function visibleConnections(
  d: Readonly<SaveData>,
  nodes: readonly NodeDefinition[] = discoveredNodes(d),
): ConnectionDefinition[] {
  const ids = new Set(nodes.map((n) => n.id));
  return CONNECTIONS.filter(
    (c) => ids.has(c.a) && ids.has(c.b) && (!c.requires || unlocked(d, c.requires)),
  );
}

/**
 * The interface grows with BMO's understanding: 1 isolated records, 2 dashed connections,
 * 3 solid network (a story milestone), 4 the final name (the ending's milestone).
 */
export function stage(d: Readonly<SaveData>): Stage {
  if (d.narrative.milestones.includes(MILESTONES.network)) return 4;
  if (d.narrative.milestones.includes(MILESTONES.interdependence)) return 3;
  return visibleConnections(d).length > 0 ? 2 : 1;
}

export function projectTitle(d: Readonly<SaveData>): string {
  return stage(d) === 4 ? CARTOGRAPHY_TEXT.finalTitle : CARTOGRAPHY_TEXT.title;
}

export function nodeById(id: string): NodeDefinition | undefined {
  return NODES.find((n) => n.id === id);
}

/** A node's page title (memories reuse the memory's own title). */
export function nodeTitle(n: NodeDefinition): string {
  if (n.title) return n.title;
  return n.link?.kind === 'memory' ? MEMORIES[n.link.id].title : n.id;
}

/** Label under a node on the sheet: in stage 1 BMO has not named anything yet. */
export function nodeLabel(d: Readonly<SaveData>, n: NodeDefinition): string {
  if (stage(d) > 1) return nodeTitle(n);
  const index = discoveredNodes(d).findIndex((x) => x.id === n.id);
  return CARTOGRAPHY_TEXT.unnamed(index + 1);
}

export function connectionsOf(
  d: Readonly<SaveData>,
  nodeId: string,
): { connection: ConnectionDefinition; other: NodeDefinition }[] {
  const out: { connection: ConnectionDefinition; other: NodeDefinition }[] = [];
  for (const c of visibleConnections(d)) {
    const otherId = c.a === nodeId ? c.b : c.b === nodeId ? c.a : null;
    const other = otherId ? nodeById(otherId) : undefined;
    if (other) out.push({ connection: c, other });
  }
  return out;
}

// --- announcements -----------------------------------------------------------------------------

export interface Announcement {
  kind: 'node' | 'connection';
  id: string;
}

const nodeKey = (id: string) => `n:${id}`;
const connectionKey = (id: string) => `c:${id}`;

/** Discoveries not yet notified (nodes first, then connections). */
export function pendingAnnouncements(d: Readonly<SaveData>): Announcement[] {
  const done = new Set(d.affectionNetwork.announced);
  const nodes = discoveredNodes(d);
  return [
    ...nodes
      .filter((n) => !done.has(nodeKey(n.id)))
      .map((n) => ({ kind: 'node' as const, id: n.id })),
    ...visibleConnections(d, nodes)
      .filter((c) => !done.has(connectionKey(c.id)))
      .map((c) => ({ kind: 'connection' as const, id: c.id })),
  ];
}

/** Marks announcements as shown. True when something changed. */
export function markAnnounced(d: SaveData, items: readonly Announcement[]): boolean {
  let changed = false;
  for (const a of items) {
    const key = a.kind === 'node' ? nodeKey(a.id) : connectionKey(a.id);
    if (!d.affectionNetwork.announced.includes(key)) {
      d.affectionNetwork.announced.push(key);
      changed = true;
    }
  }
  return changed;
}

/**
 * Turns the project on. What the player already found before (an older save) becomes part of
 * the sheet silently: BMO only announces what is found from now on.
 */
export function activate(d: SaveData): boolean {
  if (!completeEvent(d, STORY.activated)) return false;
  markAnnounced(d, pendingAnnouncements(d));
  return true;
}

// --- viewed / new ---------------------------------------------------------------------------------

export function isNodeViewed(d: Readonly<SaveData>, id: string): boolean {
  return d.affectionNetwork.viewedEntries.includes(nodeKey(id));
}

export function markNodeViewed(d: SaveData, id: string): boolean {
  const key = nodeKey(id);
  if (d.affectionNetwork.viewedEntries.includes(key)) return false;
  d.affectionNetwork.viewedEntries.push(key);
  return true;
}

export function unlockedObservations(d: Readonly<SaveData>): ObservationDefinition[] {
  if (!isActive(d)) return [];
  return OBSERVATIONS.filter((o) => isEventDone(d, o.event));
}

export function isObservationViewed(d: Readonly<SaveData>, id: string): boolean {
  return d.affectionNetwork.viewedEntries.includes(`o:${id}`);
}

export function markObservationViewed(d: SaveData, id: string): boolean {
  const key = `o:${id}`;
  if (d.affectionNetwork.viewedEntries.includes(key)) return false;
  d.affectionNetwork.viewedEntries.push(key);
  return true;
}

/** Something on the sheet was never opened (the pause menu shows "(novo)"). */
export function hasNews(d: Readonly<SaveData>): boolean {
  return (
    discoveredNodes(d).some((n) => !isNodeViewed(d, n.id)) ||
    unlockedObservations(d).some((o) => !isObservationViewed(d, o.id))
  );
}

/** Records a BMO observation (only once the project exists). True the first time. */
export function observe(d: SaveData, observationId: string): boolean {
  const o = OBSERVATIONS.find((x) => x.id === observationId);
  if (!o || !isActive(d)) return false;
  return completeEvent(d, o.event);
}

export function closePrologue(d: SaveData): boolean {
  return reachMilestone(d, MILESTONES.prologue);
}

// --- navigation on the sheet ---------------------------------------------------------------------

export type Direction = 'up' | 'down' | 'left' | 'right';

const DIRS: Record<Direction, { x: number; y: number }> = {
  up: { x: 0, y: -1 },
  down: { x: 0, y: 1 },
  left: { x: -1, y: 0 },
  right: { x: 1, y: 0 },
};

/**
 * The next node in a direction: within 60° of it, the closest one (angle counts too, so a
 * node straight ahead wins over a slightly closer one off to the side). Null when none.
 */
export function neighborInDirection(
  nodes: readonly NodeDefinition[],
  fromId: string,
  dir: Direction,
): NodeDefinition | null {
  const from = nodes.find((n) => n.id === fromId);
  if (!from) return nodes[0] ?? null;
  const v = DIRS[dir];
  let best: NodeDefinition | null = null;
  let bestScore = Infinity;
  for (const n of nodes) {
    if (n.id === fromId) continue;
    const dx = n.at.x - from.at.x;
    const dy = n.at.y - from.at.y;
    const dist = Math.hypot(dx, dy);
    if (dist === 0) continue;
    const cos = (dx * v.x + dy * v.y) / dist;
    if (cos < 0.5) continue; // outside the 60° cone
    const score = dist * (2 - cos);
    if (score < bestScore) {
      bestScore = score;
      best = n;
    }
  }
  return best;
}

/** The list view (accessibility): grouped by category, then by name. */
export function nodeList(d: Readonly<SaveData>): NodeDefinition[] {
  const order = [
    'pessoa',
    'gato',
    'lugar',
    'memoria',
    'musica',
    'arte',
    'objeto',
    'atividade',
    'experiencia',
  ];
  return [...discoveredNodes(d)].sort(
    (a, b) =>
      order.indexOf(a.category) - order.indexOf(b.category) ||
      nodeTitle(a).localeCompare(nodeTitle(b), 'pt-BR'),
  );
}

// --- chapters (chapters.ts) -------------------------------------------------------------

export type ChapterStep =
  | { kind: 'start'; chapter: ChapterDefinition }
  | { kind: 'objective'; chapter: ChapterDefinition; objective: ChapterObjective }
  | { kind: 'end'; chapter: ChapterDefinition };

function completedObjectives(d: Readonly<SaveData>, ch: ChapterDefinition): readonly string[] {
  return d.quests[ch.id]?.completedObjectives ?? [];
}

/** Objectives whose condition holds now (derived, whether or not announced yet). */
export function chapterObjectivesMet(
  d: Readonly<SaveData>,
  ch: ChapterDefinition,
): ChapterObjective[] {
  return ch.objectives.filter((o) => unlocked(d, o.when));
}

/** Only with every objective done (beta-test feedback: no chapter closes with one left). */
function chapterCloses(d: Readonly<SaveData>, ch: ChapterDefinition): boolean {
  return ch.outro.length > 0 && chapterObjectivesMet(d, ch).length >= ch.objectives.length;
}

/** The chapter being played (started, not closed), if any. */
export function currentChapter(d: Readonly<SaveData>): ChapterDefinition | null {
  return CHAPTERS.find((ch) => d.quests[ch.id]?.status === 'active') ?? null;
}

/**
 * The next chapter step to play, one at a time: a chapter starting, an objective just met,
 * or a chapter closing. Null when nothing is due (or before the project exists).
 */
export function nextChapterStep(d: Readonly<SaveData>): ChapterStep | null {
  if (!isActive(d)) return null;
  for (const [i, chapter] of CHAPTERS.entries()) {
    const status = d.quests[chapter.id]?.status;
    if (status === 'completed') continue;
    if (status !== 'active') {
      // A chapter added later (Uma mesa de suspeitos) never interrupts a save that already
      // started a chapter after it: it is skipped (its activity stays playable on its own).
      const later = CHAPTERS.slice(i + 1).map((c) => d.quests[c.id]?.status);
      if (later.some((s) => s === 'active' || s === 'completed')) continue;
      return unlocked(d, chapter.startsWhen) ? { kind: 'start', chapter } : null;
    }
    const done = completedObjectives(d, chapter);
    const objective = chapter.objectives.find((o) => !done.includes(o.id) && unlocked(d, o.when));
    if (objective) return { kind: 'objective', chapter, objective };
    return chapterCloses(d, chapter) ? { kind: 'end', chapter } : null;
  }
  return null;
}

function nextObjectiveId(d: Readonly<SaveData>, ch: ChapterDefinition): string | null {
  const done = completedObjectives(d, ch);
  return ch.objectives.find((o) => !done.includes(o.id))?.id ?? null;
}

/**
 * Starts a chapter. What the player already did counts at once, silently (no
 * "Objetivo concluído" for things done before the chapter existed). True the first time.
 */
export function startChapter(d: SaveData, ch: ChapterDefinition): boolean {
  if (!startQuest(d, ch.id, null)) return false;
  for (const o of chapterObjectivesMet(d, ch)) completeObjective(d, ch.id, o.id, null);
  const q = d.quests[ch.id];
  if (q) q.currentObjective = nextObjectiveId(d, ch);
  return true;
}

export function completeChapterObjective(
  d: SaveData,
  ch: ChapterDefinition,
  objective: ChapterObjective,
): boolean {
  if (!completeObjective(d, ch.id, objective.id, null)) return false;
  const q = d.quests[ch.id];
  if (q) q.currentObjective = nextObjectiveId(d, ch);
  return true;
}

/** Closes a chapter: its quest and its milestones. True the first time. */
export function closeChapter(d: SaveData, ch: ChapterDefinition): boolean {
  const closed = completeQuest(d, ch.id);
  for (const m of ch.milestones) reachMilestone(d, m);
  return closed;
}

/** The current chapter's mission, as text (null: no chapter open). */
export function chapterMission(d: Readonly<SaveData>): string | null {
  const ch = currentChapter(d);
  if (!ch) return null;
  if (ch.anyOrder) {
    const met = chapterObjectivesMet(d, ch);
    const left = ch.objectives.filter((o) => !met.includes(o)).map((o) => o.short);
    return CHAPTER_TEXT.anyOf(ch.summary ?? ch.title, met.length, ch.objectives.length, left);
  }
  const done = completedObjectives(d, ch);
  return ch.objectives.find((o) => !done.includes(o.id))?.text ?? null;
}
