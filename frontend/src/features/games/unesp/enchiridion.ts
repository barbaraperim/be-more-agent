import { completeEvent, isEventDone } from '../state/actions';
import type { SaveData } from '../state/save';
import { ENCHIRIDION } from './content';
import { unlockDungeon } from './dungeon';

/**
 * **O desenho que antecedeu a descoberta** (docs/unesp-library.md): how the Enchiridion opens
 * in Chapter VI, as pure rules (no Phaser). Lines and ids: ENCHIRIDION / ENCHIRIDION_TEXT in
 * content.ts; the scenes ask and draw (UnespLibraryScene, OverworldScene, views.ts).
 *
 * The Lich erased a drawing from the book. A sheet pinned inside its back cover keeps only the
 * silhouette. The same figure survives outside the book, in the 40s mural Luís painted
 * (@aragaios). Luís records both in the Projeto Cartografia and connects them himself; the
 * book's knowledge is restored by that relation, and the book opens.
 *
 * Every step is an event in `narrative.completed` (no new save field, older saves load as
 * they are): the illustration, shown to the librarian, the mural recorded, the relation. The
 * relation and the passage (`library.dungeonUnlocked`) are recorded together, so a reload
 * never leaves one without the other. A save that already opened the passage is done.
 */

const CHAPTER_VI = 'conhecimentos_proibidos';

function chapterStarted(d: Readonly<SaveData>): boolean {
  const status = d.quests[CHAPTER_VI]?.status;
  return status === 'active' || status === 'completed';
}

const done = (d: Readonly<SaveData>, id: string) => isEventDone(d, id);

export type EnchiridionStep =
  /** Before Chapter VI: the book is only a strange book. */
  | 'dormant'
  /** Examine the book (find the sheet). */
  | 'examine'
  /** Show the sheet to the librarian (a hint; going straight to the mural also works). */
  | 'show'
  /** Record the mural in the Cartografia. */
  | 'mural'
  /** Back at the book: connect the two records. */
  | 'relate'
  /** The book is open (and so is the passage). */
  | 'done';

export function enchiridionStep(d: Readonly<SaveData>): EnchiridionStep {
  if (d.library.dungeonUnlocked) return 'done';
  if (!chapterStarted(d)) return 'dormant';
  if (!done(d, ENCHIRIDION.events.illustration)) return 'examine';
  if (done(d, ENCHIRIDION.events.mural) || done(d, ENCHIRIDION.events.relation)) return 'relate';
  if (done(d, ENCHIRIDION.events.shown)) return 'mural';
  return 'show';
}

/** "Examinar" in Chapter VI: the sheet becomes a record in the Cartografia. True if new. */
export function registerIllustration(d: SaveData): boolean {
  if (enchiridionStep(d) !== 'examine') return false;
  return completeEvent(d, ENCHIRIDION.events.illustration);
}

/** The librarian has seen the sheet (her hint about the mural). True if new. */
export function showIllustration(d: SaveData): boolean {
  if (!done(d, ENCHIRIDION.events.illustration) || d.library.dungeonUnlocked) return false;
  return completeEvent(d, ENCHIRIDION.events.shown);
}

/**
 * The mural can be recorded only once there is something to relate it to: the sheet found in
 * Chapter VI, the book still shut. Looking at it before changes nothing.
 */
export function canRecordMural(d: Readonly<SaveData>): boolean {
  const step = enchiridionStep(d);
  return step === 'show' || step === 'mural';
}

/**
 * Luís already said the mural is his ("Mas esse desenho é meu."): from then on his first
 * thought at it ("Esse desenho me parece familiar...") is not said again.
 */
export function muralRecognized(d: Readonly<SaveData>): boolean {
  const step = enchiridionStep(d);
  return step === 'relate' || step === 'done';
}

/** "Registrar na Cartografia": the mural becomes a record. True if new. */
export function recordMural(d: SaveData): boolean {
  if (!canRecordMural(d)) return false;
  return completeEvent(d, ENCHIRIDION.events.mural);
}

/** Both records exist and the book is shut: "Investigar a relação" is offered. */
export function canRelate(d: Readonly<SaveData>): boolean {
  return enchiridionStep(d) === 'relate';
}

/** The two records Luís connects, in the Cartografia's own ids. */
export function relationRecords(): [string, string] {
  return [ENCHIRIDION.nodes.illustration, ENCHIRIDION.nodes.mural];
}

/** Whether `a`–`b` is the relation that restores the book (either order). */
export function isTheRelation(a: string, b: string): boolean {
  const [x, y] = relationRecords();
  return (a === x && b === y) || (a === y && b === x);
}

/**
 * The relation is made: the drawing is restored and the book opens with the passage behind
 * the shelf. Recorded together (one save). True if new.
 */
export function restoreDrawing(d: SaveData): boolean {
  if (!canRelate(d)) return false;
  completeEvent(d, ENCHIRIDION.events.relation);
  return unlockDungeon(d);
}

/** What the librarian says about the strange things, by step (null: outside Chapter VI). */
export type LibrarianHint = 'look' | 'examine' | 'show' | 'mural' | 'relate' | 'after';

export function librarianHint(d: Readonly<SaveData>, strangeFound: boolean): LibrarianHint | null {
  const step = enchiridionStep(d);
  if (step === 'done') return chapterStarted(d) ? 'after' : null;
  if (step === 'dormant') return null;
  if (step === 'examine') return strangeFound ? 'examine' : 'look';
  return step;
}

/**
 * O Significado Perdido, stage 3 (unesp/meaning.ts): BMO remembers the mural once, only if
 * Luís restored the drawing.
 */
export function drawingEchoDue(d: Readonly<SaveData>): boolean {
  return done(d, ENCHIRIDION.events.relation) && !done(d, ENCHIRIDION.events.echo);
}

export function markDrawingEcho(d: SaveData): boolean {
  if (!drawingEchoDue(d)) return false;
  return completeEvent(d, ENCHIRIDION.events.echo);
}
