import { existsSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { activate, discoveredNodes, visibleConnections } from '../cartography/model';
import { addAuthored, isAuthored } from '../cartography/hypotheses';
import { completeEvent } from '../state/actions';
import { emptySave, parseSave, type SaveData } from '../state/save';
import { DUNGEON_PATH, ENCHIRIDION, SHUTTER_SOUND, UNESP_IMAGES } from './content';
import {
  canRecordMural,
  canRelate,
  drawingEchoDue,
  enchiridionStep,
  isTheRelation,
  librarianHint,
  markDrawingEcho,
  recordMural,
  registerIllustration,
  relationRecords,
  restoreDrawing,
  showIllustration,
} from './enchiridion';

const PUBLIC = '../../../../public/';

function chapterVI(status: 'active' | 'completed' = 'active'): SaveData {
  const d = emptySave(new Date('2026-12-01T00:00:00Z'));
  activate(d);
  d.quests.conhecimentos_proibidos = {
    status,
    currentObjective: null,
    completedObjectives: [],
    counters: {},
    flags: [],
    rewardsGranted: [],
    startedAt: null,
    completedAt: null,
  };
  d.exploration.locations.unesp = { at: '', order: 1, revealed: true } as never;
  d.exploration.locations.unesp_library = { at: '', order: 2, revealed: true } as never;
  return d;
}

const reload = (d: SaveData): SaveData => parseSave(JSON.parse(JSON.stringify(d)));
const nodes = (d: SaveData) => discoveredNodes(d).map((n) => n.id);

describe('O desenho que antecedeu a descoberta', () => {
  it('sleeps before Chapter VI: nothing to find, record or relate', () => {
    const d = emptySave(new Date('2026-12-01T00:00:00Z'));
    activate(d);
    expect(enchiridionStep(d)).toBe('dormant');
    expect(registerIllustration(d)).toBe(false);
    expect(canRecordMural(d)).toBe(false);
    expect(recordMural(d)).toBe(false);
    expect(restoreDrawing(d)).toBe(false);
    expect(librarianHint(d, false)).toBeNull();
    expect(d.library.dungeonUnlocked).toBe(false);
  });

  it('plays in order, each step saved, and opens the passage only by the relation', () => {
    let d = chapterVI();
    expect(enchiridionStep(d)).toBe('examine');
    expect(librarianHint(d, false)).toBe('look');
    expect(librarianHint(d, true)).toBe('examine');
    // The mural before the book: looked at, never recorded, nothing opens.
    expect(canRecordMural(d)).toBe(false);
    expect(recordMural(d)).toBe(false);
    expect(canRelate(d)).toBe(false);

    expect(registerIllustration(d)).toBe(true);
    expect(registerIllustration(d)).toBe(false);
    expect(nodes(d)).toContain(ENCHIRIDION.nodes.illustration);
    d = reload(d);
    expect(enchiridionStep(d)).toBe('show');
    expect(librarianHint(d, true)).toBe('show');

    expect(showIllustration(d)).toBe(true);
    expect(showIllustration(d)).toBe(false);
    d = reload(d);
    expect(enchiridionStep(d)).toBe('mural');
    expect(librarianHint(d, true)).toBe('mural');
    expect(canRelate(d)).toBe(false);

    expect(canRecordMural(d)).toBe(true);
    expect(recordMural(d)).toBe(true);
    expect(recordMural(d)).toBe(false);
    expect(nodes(d)).toContain(ENCHIRIDION.nodes.mural);
    d = reload(d);
    expect(enchiridionStep(d)).toBe('relate');
    expect(librarianHint(d, true)).toBe('relate');
    expect(canRelate(d)).toBe(true);
    expect(d.library.dungeonUnlocked).toBe(false);

    expect(restoreDrawing(d)).toBe(true);
    expect(d.library.dungeonUnlocked).toBe(true);
    expect(d.narrative.completed[DUNGEON_PATH.unlockEvent]).toBeTruthy();
    expect(d.narrative.completed[ENCHIRIDION.events.relation]).toBeTruthy();
    d = reload(d);
    // Never twice: no second cutscene, no second record.
    expect(restoreDrawing(d)).toBe(false);
    expect(enchiridionStep(d)).toBe('done');
    expect(canRecordMural(d)).toBe(false);
    expect(librarianHint(d, true)).toBe('after');
  });

  it('lets Luís skip the librarian: the mural can be recorded once the drawing exists', () => {
    const d = chapterVI();
    registerIllustration(d);
    expect(canRecordMural(d)).toBe(true);
    expect(recordMural(d)).toBe(true);
    expect(canRelate(d)).toBe(true);
  });

  it('connects only the two records, in either order', () => {
    const [a, b] = relationRecords();
    expect(isTheRelation(a, b)).toBe(true);
    expect(isTheRelation(b, a)).toBe(true);
    expect(isTheRelation(a, 'biblioteca')).toBe(false);
  });

  it('leaves the discovery on the Cartografia: two records, "Uma representação", the node', () => {
    const d = chapterVI();
    registerIllustration(d);
    recordMural(d);
    const relation = (s: SaveData) =>
      visibleConnections(s).find((c) => isTheRelation(c.a, c.b))?.label;
    // Both records exist, but the line between them is Luís's to make.
    expect(relation(d)).toBeUndefined();
    expect(nodes(d)).not.toContain(ENCHIRIDION.nodes.discovery);
    restoreDrawing(d);
    expect(relation(d)).toBe('representacao');
    expect(nodes(d)).toContain(ENCHIRIDION.nodes.discovery);
    // Still there after the chapter closes.
    d.quests.conhecimentos_proibidos!.status = 'completed';
    expect(nodes(reload(d))).toEqual(expect.arrayContaining(Object.values(ENCHIRIDION.nodes)));
  });

  it('a pink line Luís drew between them first does not get in the way', () => {
    const d = chapterVI();
    registerIllustration(d);
    recordMural(d);
    const [a, b] = relationRecords();
    expect(addAuthored(d, a, b)).toBe(true);
    expect(isAuthored(d, a, b)).toBe(true);
    // The scene removes it before the relation (ExplorationScene.drawRelation); the rules
    // themselves never depend on it.
    expect(canRelate(d)).toBe(true);
  });

  it('keeps older saves working', () => {
    // Already through the passage, before this existed: done, nothing offered again.
    const opened = chapterVI('completed');
    opened.library.dungeonUnlocked = true;
    completeEvent(opened, DUNGEON_PATH.unlockEvent);
    expect(enchiridionStep(opened)).toBe('done');
    expect(registerIllustration(opened)).toBe(false);
    expect(recordMural(opened)).toBe(false);
    expect(canRelate(opened)).toBe(false);
    // Half-way under the old rule (the mural "linked"): the new way still opens it.
    const halfway = chapterVI();
    completeEvent(halfway, DUNGEON_PATH.strangeEvent);
    completeEvent(halfway, 'mural_ligado');
    expect(enchiridionStep(halfway)).toBe('examine');
    expect(registerIllustration(halfway)).toBe(true);
    expect(recordMural(halfway)).toBe(true);
    expect(restoreDrawing(halfway)).toBe(true);
    // The relation saved without the passage (an interrupted write): finishing opens it.
    const torn = chapterVI();
    registerIllustration(torn);
    completeEvent(torn, ENCHIRIDION.events.relation);
    expect(enchiridionStep(torn)).toBe('relate');
    expect(restoreDrawing(torn)).toBe(true);
    expect(torn.library.dungeonUnlocked).toBe(true);
  });

  it('BMO remembers it once in O Significado Perdido, only after the relation', () => {
    const d = chapterVI();
    expect(drawingEchoDue(d)).toBe(false);
    expect(markDrawingEcho(d)).toBe(false);
    registerIllustration(d);
    recordMural(d);
    restoreDrawing(d);
    expect(drawingEchoDue(d)).toBe(true);
    expect(markDrawingEcho(d)).toBe(true);
    expect(drawingEchoDue(reload(d))).toBe(false);
  });

  it('ships its images and sound', () => {
    for (const url of [
      UNESP_IMAGES.tomeSheet.url,
      UNESP_IMAGES.tomeSheetErased.url,
      SHUTTER_SOUND.url,
    ])
      expect(existsSync(new URL(PUBLIC + url, import.meta.url)), url).toBe(true);
  });
});
