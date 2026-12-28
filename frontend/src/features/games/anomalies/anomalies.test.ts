import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { completeEvent, reachMilestone } from '../state/actions';
import { ID_PATTERN, emptySave, parseSave, type SaveData } from '../state/save';
import { MEMORIES } from '../state/memories';
import { activate, nextChapterStep, startChapter, visibleConnections } from '../cartography/model';
import { completeHypothesis, pendingHypothesis } from '../cartography/hypotheses';
import { registerCat } from '../catedex/model';
import { CARTOGRAPHY_TEXT, CONNECTIONS, MILESTONES, STORY } from '../cartography/content';
import { CHAPTERS, CHAPTER_MILESTONES } from '../cartography/chapters';
import { HYPOTHESES } from '../cartography/hypothesisContent';
import { NETWORK_TEXT } from '../lich/network';
import { ENDING_TEXT } from '../ending/ending';
import { WINE_QUEST } from '../cartography/stories';
import { DUNGEON_PATH } from '../unesp/content';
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
  type AnomalyTrigger,
} from './content';
import {
  chamberRecognition,
  dueAnomaly,
  eroded,
  isPresented,
  markPresented,
  markReminded,
  patternTargets,
  presentedIds,
  recallLines,
  recordCardLines,
  reminderDue,
  reminderLines,
} from './model';
import { breakText, flickerOn } from './signature';

const at = '2026-12-01T12:00:00.000Z';
const T0 = Date.parse(at);
/** Long after every presentation in these saves: spacing never gets in the way. */
const LATER = { nowMs: T0 + 24 * 3600 * 1000 };

function location(d: SaveData, id: string): void {
  d.exploration.locations[id] = {
    at,
    order: Object.keys(d.exploration.locations).length + 1,
    revealed: true,
  };
}

function memory(d: SaveData, id: string): void {
  d.memories[id] = { at, order: Object.keys(d.memories).length + 1, notified: true, viewed: true };
}

type Stage =
  'prologue' | 'chapter2' | 'chapter3' | 'chapter4_meal' | 'chapter5_closed' | 'chapter6';

/** A save at a point of the campaign, with what every player has by then. */
function saveAt(stage: Stage): SaveData {
  const d = emptySave(new Date(at));
  activate(d);
  location(d, 'luis_apartment');
  if (stage === 'prologue') return d;
  completeEvent(d, STORY.firstPhenomenon, at);
  completeEvent(d, STORY.babiCall, at);
  reachMilestone(d, MILESTONES.prologue);
  completeEvent(d, STORY.babiVisited, at);
  reachMilestone(d, MILESTONES.chapter1);
  location(d, 'babi_apartment');
  if (stage === 'chapter2') return d;
  reachMilestone(d, CHAPTER_MILESTONES.ch2);
  location(d, 'villa_borghese');
  if (stage === 'chapter3') return d;
  memory(d, 'villa_borghese_map');
  completeEvent(d, WINE_QUEST.events.goethe, at);
  memory(d, 'goethe_monument');
  reachMilestone(d, CHAPTER_MILESTONES.ch3);
  reachMilestone(d, MILESTONES.interdependence);
  completeEvent(d, 'shared_meal_first', at);
  if (stage === 'chapter4_meal') return d;
  reachMilestone(d, CHAPTER_MILESTONES.date);
  reachMilestone(d, CHAPTER_MILESTONES.impostor);
  if (stage === 'chapter5_closed') return d;
  completeEvent(d, DUNGEON_PATH.unlockEvent, at);
  return d;
}

const TRIGGERS: AnomalyTrigger[] = [
  { kind: 'record_registered' },
  { kind: 'cartography_opened' },
  { kind: 'record_playing' },
  { kind: 'memory_viewed', memory: 'villa_borghese_map' },
  { kind: 'memory_viewed', memory: 'goethe_monument' },
  { kind: 'dungeon_object', object: BOOK_OBJECT },
];

/** Everything due right now, over every trigger. */
function dueAll(d: SaveData, ctx = LATER): string[] {
  return [...new Set(TRIGGERS.flatMap((t) => dueAnomaly(d, t, ctx)?.id ?? []))];
}

describe('content', () => {
  it('has stable, unique ids that are valid save ids, one each "once"', () => {
    const ids = ANOMALIES.map((a) => a.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const a of ANOMALIES) {
      expect(ID_PATTERN.test(anomalyEvent(a.id))).toBe(true);
      expect(a.repeat).toBe('once');
      expect(a.intensity).toBeGreaterThan(0);
      expect(a.intensity).toBeLessThanOrEqual(1);
    }
  });

  it('grows quietly: intensity never drops as the campaign goes on', () => {
    const levels = ANOMALIES.map((a) => a.intensity);
    expect(levels).toEqual([...levels].sort((x, y) => x - y));
    // Early ones stay small; the chamber (intensity 1) is the whole signature.
    expect(ANOMALIES[0]?.intensity).toBeLessThanOrEqual(0.3);
  });

  it('only interrupts lines that exist in the Cartografia', () => {
    const pairs = new Set(CONNECTIONS.flatMap((c) => [`${c.a}|${c.b}`, `${c.b}|${c.a}`]));
    for (const [a, b] of [...LINK_TARGETS, ...RECIPE_TARGETS]) expect(pairs).toContain(`${a}|${b}`);
  });

  it('reduces real memories without inventing anything about them', () => {
    for (const v of DESCRIPTION_VARIANTS) {
      const m = MEMORIES[v.memory];
      expect(m).toBeDefined();
      expect(v.reduced).not.toBe(m.description);
    }
  });

  it('never names the project, the Lich or the anomalies to the player before the chamber', () => {
    const early = JSON.stringify(ANOMALY_TEXT);
    expect(early).not.toContain(CARTOGRAPHY_TEXT.finalTitle);
    expect(early).not.toMatch(/lich/i);
    expect(early).not.toMatch(/anomalia/i);
  });

  it('can be drawn with the pixel font', () => {
    const xml = readFileSync('public/assets/games/fonts/bmo-pixel.xml', 'utf8');
    const glyphs = new Set([...xml.matchAll(/char id="(\d+)"/g)].map((m) => Number(m[1])));
    const texts: string[] = [];
    const walk = (v: unknown): void => {
      if (typeof v === 'string') texts.push(v);
      else if (typeof v === 'function') texts.push(String((v as (s: string) => unknown)('Xy')));
      else if (Array.isArray(v)) v.forEach(walk);
      else if (v && typeof v === 'object') Object.values(v).forEach(walk);
    };
    walk([ANOMALY_TEXT, CHAMBER_TEXT, RECALL, NETWORK_TEXT, ENDING_TEXT, CHAPTERS]);
    walk(DESCRIPTION_VARIANTS.map((v) => [v.reduced, v.elements]));
    walk(recordCardLines('Tocheco'));
    walk(eroded('Relação: companhia', 0.5));
    const missing = new Set<string>();
    for (const t of texts)
      for (const ch of t) if (ch !== '\n' && !glyphs.has(ch.codePointAt(0) ?? 0)) missing.add(ch);
    expect([...missing]).toEqual([]);
  });
});

describe('availability along the campaign', () => {
  it('shows nothing before BMO activates the project', () => {
    const d = emptySave(new Date(at));
    expect(dueAll(d)).toEqual([]);
  });

  it('prologue: only the record, when the first phenomenon is registered', () => {
    const d = saveAt('prologue');
    expect(dueAnomaly(d, { kind: 'record_registered' }, LATER)?.id).toBe(ANOMALY_IDS.record);
    expect(dueAll(d)).toEqual([ANOMALY_IDS.record]);
    // Once the prologue is over, the window is closed.
    reachMilestone(d, MILESTONES.prologue);
    expect(dueAnomaly(d, { kind: 'record_registered' }, LATER)).toBeNull();
  });

  it('chapters I–II: the line with Babi on the sheet, and the record playing', () => {
    const d = saveAt('chapter2');
    expect(visibleConnections(d).some((c) => c.a === 'babi' && c.b === 'luis')).toBe(true);
    expect(dueAnomaly(d, { kind: 'cartography_opened' }, LATER)?.id).toBe(ANOMALY_IDS.link);
    expect(dueAnomaly(d, { kind: 'record_playing' }, LATER)?.id).toBe(ANOMALY_IDS.note);
    // Not the photo yet, not the meal, not the book.
    expect(dueAnomaly(d, TRIGGERS[3] as AnomalyTrigger, LATER)).toBeNull();
    expect(dueAnomaly(d, { kind: 'dungeon_object', object: BOOK_OBJECT }, LATER)).toBeNull();
  });

  it('BMO reminds Luís once per waiting manifestation, pointing at where it lives', () => {
    const d = saveAt('chapter2');
    const first = reminderDue(d, LATER);
    expect(first?.id).toBe(ANOMALY_IDS.link);
    expect(first && reminderLines(first)).toBe(ANOMALY_TEXT.reminder);
    markReminded(d, ANOMALY_IDS.link);
    // Then the music on Babi's record player, with its own lines.
    const next = reminderDue(d, LATER);
    expect(next?.id).toBe(ANOMALY_IDS.note);
    expect(next && reminderLines(next)).toBe(ANOMALY_TEXT.reminderElsewhere.record_playing);
    markReminded(d, ANOMALY_IDS.note);
    expect(reminderDue(d, LATER)).toBeNull();
    // Shown: nothing to remind of; the prologue's record is never a reminder.
    const e = saveAt('chapter2');
    markPresented(e, ANOMALY_IDS.link, at);
    markPresented(e, ANOMALY_IDS.note, at);
    expect(reminderDue(e, LATER)).toBeNull();
    expect(reminderDue(saveAt('prologue'), LATER)).toBeNull();
  });

  it('the Rome photo is reminded once a memory of it is found; the stone book once the statue was seen', () => {
    const only = (d: SaveData, id: string) => {
      for (const a of ANOMALIES) if (a.id !== id) markPresented(d, a.id, at);
      return d;
    };
    const rome = only(saveAt('chapter3'), ANOMALY_IDS.photo);
    expect(reminderDue(rome, LATER)).toBeNull();
    memory(rome, 'villa_borghese_map');
    const photo = reminderDue(rome, LATER);
    expect(photo?.id).toBe(ANOMALY_IDS.photo);
    expect(photo && reminderLines(photo)).toBe(ANOMALY_TEXT.reminderElsewhere.memory_viewed);

    const library = only(saveAt('chapter5_closed'), ANOMALY_IDS.book);
    expect(reminderDue(library, LATER)).toBeNull();
    completeEvent(library, DUNGEON_PATH.unlockEvent, at);
    // The dungeon open is not enough: the statue is behind a gate, and BMO's line ("a estátua
    // quebrada... segurava alguma coisa") needs Luís to have seen it (QA: it played on the
    // first step into the dungeon).
    expect(reminderDue(library, LATER)).toBeNull();
    completeEvent(library, STATUE_SEEN_EVENT, at);
    const book = reminderDue(library, LATER);
    expect(book?.id).toBe(ANOMALY_IDS.book);
    expect(book && reminderLines(book)).toBe(ANOMALY_TEXT.reminderElsewhere.dungeon_object);
    // Never during a minigame.
    expect(reminderDue(library, { ...LATER, minigame: true })).toBeNull();
  });

  it('a Cartografia reminder waits while a hypothesis is pending (the sheet offers that first)', () => {
    const d = saveAt('chapter2');
    const ch2 = CHAPTERS[0];
    if (!ch2) throw new Error('chapter II');
    startChapter(d, ch2);
    for (const cat of ['tocheco', 'virgilio', 'sirius', 'siena']) registerCat(d, cat, 'interact');
    expect(pendingHypothesis(d)?.id).toBe(HYPOTHESES[0]?.id);
    expect(dueAnomaly(d, { kind: 'cartography_opened' }, LATER)?.id).toBe(ANOMALY_IDS.link);
    // Not the Cartografia's: the next reminder is the record player's.
    expect(reminderDue(d, LATER)?.id).toBe(ANOMALY_IDS.note);
    const h = HYPOTHESES[0];
    if (!h) throw new Error('hypothesis');
    completeHypothesis(d, h);
    expect(pendingHypothesis(d)).toBeNull();
    expect(reminderDue(d, LATER)?.id).toBe(ANOMALY_IDS.link);
  });

  it('chapter III: the photo, but Goethe never inside the Villa night itself', () => {
    const d = saveAt('chapter3');
    memory(d, 'goethe_monument');
    // The quest opens the memory before its event is done.
    expect(dueAnomaly(d, { kind: 'memory_viewed', memory: 'goethe_monument' }, LATER)).toBeNull();
    expect(dueAnomaly(d, { kind: 'memory_viewed', memory: 'villa_borghese_map' }, LATER)?.id).toBe(
      ANOMALY_IDS.photo,
    );
    completeEvent(d, WINE_QUEST.events.goethe, at);
    expect(dueAnomaly(d, { kind: 'memory_viewed', memory: 'goethe_monument' }, LATER)?.id).toBe(
      ANOMALY_IDS.photo,
    );
    // Other memories are never touched.
    expect(dueAnomaly(d, { kind: 'memory_viewed', memory: 'uba_night' }, LATER)).toBeNull();
  });

  it('chapter IV: the meal, only after it was shared', () => {
    const d = saveAt('chapter4_meal');
    expect(dueAnomaly(d, { kind: 'cartography_opened' }, LATER)?.id).toBe(ANOMALY_IDS.recipe);
    delete d.narrative.completed.shared_meal_first;
    expect(dueAnomaly(d, { kind: 'cartography_opened' }, LATER)).toBeNull();
  });

  it('chapter V: the pattern needs at least two earlier ones, and something to compare', () => {
    const d = saveAt('chapter5_closed');
    // The meal's window runs through Chapter V: it comes first if it was missed.
    expect(dueAnomaly(d, { kind: 'cartography_opened' }, LATER)?.id).toBe(ANOMALY_IDS.recipe);
    markPresented(d, ANOMALY_IDS.recipe, at);
    expect(dueAnomaly(d, { kind: 'cartography_opened' }, LATER)).toBeNull();
    markPresented(d, ANOMALY_IDS.link, at);
    expect(dueAnomaly(d, { kind: 'cartography_opened' }, LATER)?.id).toBe(ANOMALY_IDS.pattern);
    expect(patternTargets(d)).toContainEqual(['babi', 'luis']);
  });

  it('chapter VI: the book in the Arquivo proibido, nothing older', () => {
    const d = saveAt('chapter6');
    expect(dueAll(d)).toEqual([ANOMALY_IDS.book]);
    expect(dueAnomaly(d, { kind: 'dungeon_object', object: 'dungeon_manuscripts' }, LATER)).toBe(
      null,
    );
    completeEvent(d, 'lich_resolvido', at);
    expect(dueAll(d)).toEqual([]);
  });

  it('an advanced save never gets the earlier ones, and never several at once', () => {
    // Each window reaches at most one chapter past its own, then closes for good.
    const closed: Record<string, string[]> = {
      chapter3: [ANOMALY_IDS.record],
      chapter4_meal: [ANOMALY_IDS.record, ANOMALY_IDS.link],
      chapter5_closed: [ANOMALY_IDS.record, ANOMALY_IDS.link, ANOMALY_IDS.note],
      chapter6: [
        ANOMALY_IDS.record,
        ANOMALY_IDS.link,
        ANOMALY_IDS.note,
        ANOMALY_IDS.photo,
        ANOMALY_IDS.recipe,
        ANOMALY_IDS.pattern,
      ],
    };
    for (const stage of ['chapter3', 'chapter4_meal', 'chapter5_closed', 'chapter6'] as const) {
      const d = saveAt(stage);
      const due = dueAll(d);
      expect(due.filter((id) => closed[stage]?.includes(id))).toEqual([]);
      // One per trigger at most, and each in its own chapter.
      for (const t of TRIGGERS) expect(dueAnomaly(d, t, LATER) ? 1 : 0).toBeLessThanOrEqual(1);
    }
  });
});

describe('presentation', () => {
  it('plays once: after it is shown it is never due again, on any visit', () => {
    const d = saveAt('chapter2');
    const a = dueAnomaly(d, { kind: 'cartography_opened' }, LATER);
    expect(a).not.toBeNull();
    expect(markPresented(d, a?.id ?? '', at)).toBe(true);
    expect(markPresented(d, a?.id ?? '', at)).toBe(false);
    expect(isPresented(d, ANOMALY_IDS.link)).toBe(true);
    expect(dueAnomaly(d, { kind: 'cartography_opened' }, LATER)).toBeNull();
  });

  it('keeps its distance: a second one waits after a recent one', () => {
    const d = saveAt('chapter2');
    const now = Date.now();
    markPresented(d, ANOMALY_IDS.link, new Date(now).toISOString());
    expect(dueAnomaly(d, { kind: 'record_playing' }, { nowMs: now + 60_000 })).toBeNull();
    expect(dueAnomaly(d, { kind: 'record_playing' }, { nowMs: now + SPACING_MS + 1 })?.id).toBe(
      ANOMALY_IDS.note,
    );
  });

  it('is saved and loaded like any narrative event', () => {
    const d = saveAt('chapter2');
    markPresented(d, ANOMALY_IDS.note, at);
    const loaded = parseSave(JSON.parse(JSON.stringify(d)));
    expect(isPresented(loaded, ANOMALY_IDS.note)).toBe(true);
    expect(presentedIds(loaded)).toEqual([ANOMALY_IDS.note]);
  });

  it('works with saves from before the anomalies existed (nothing to migrate)', () => {
    const old = JSON.parse(JSON.stringify(saveAt('chapter3'))) as Record<string, unknown>;
    const loaded = parseSave(old);
    expect(presentedIds(loaded)).toEqual([]);
    expect(dueAnomaly(loaded, TRIGGERS[3] as AnomalyTrigger, LATER)?.id).toBe(ANOMALY_IDS.photo);
  });

  it('never runs during a minigame', () => {
    for (const stage of ['prologue', 'chapter2', 'chapter4_meal', 'chapter6'] as const) {
      const d = saveAt(stage);
      for (const t of TRIGGERS) expect(dueAnomaly(d, t, { ...LATER, minigame: true })).toBeNull();
    }
  });

  it('touches nothing real: memories, records, recipes and connections stay as they were', () => {
    const d = saveAt('chapter5_closed');
    d.affectionNetwork.connections.push('babi__sirius');
    const before = JSON.parse(JSON.stringify(d)) as SaveData;
    const lines = visibleConnections(d).map((c) => c.id);
    for (const t of TRIGGERS) dueAnomaly(d, t, LATER);
    patternTargets(d);
    chamberRecognition(d);
    for (const a of ANOMALIES) markPresented(d, a.id, at);
    // The only difference: one narrative event per manifestation.
    const after = JSON.parse(JSON.stringify(d)) as SaveData;
    const shown = new Set(ANOMALIES.map((a) => anomalyEvent(a.id)));
    after.narrative.completed = Object.fromEntries(
      Object.entries(after.narrative.completed).filter(([id]) => !shown.has(id)),
    );
    expect(after).toEqual(before);
    expect(visibleConnections(d).map((c) => c.id)).toEqual(lines);
  });

  it('never decides the campaign: chapters, hypotheses and the ending ignore them', () => {
    const d = saveAt('chapter4_meal');
    const step = nextChapterStep(d);
    for (const a of ANOMALIES) markPresented(d, a.id, at);
    expect(nextChapterStep(d)).toEqual(step);
    const data = JSON.stringify([CHAPTERS, HYPOTHESES]);
    expect(data).not.toContain('anomalia_');
  });
});

describe('the shared look', () => {
  it('erodes letters only, keeping the shape of the sentence', () => {
    const s = 'O significado de uma coisa.';
    expect(eroded(s, 0)).toBe(s);
    expect(eroded(s, 1)).toBe('# ########### ## ### #####.');
    const half = eroded(s, 0.5);
    expect(half).toHaveLength(s.length);
    expect([...half].filter((c) => c === '#').length).toBe(Math.round(22 * 0.5));
  });

  it('blinks with the beat of a node the Lich dims, and never with reduced motion', () => {
    const beats = [0, 180, 360, 540].map((t) => flickerOn(t, false));
    expect(beats).toEqual([false, true, true, false]);
    for (let t = 0; t < 2000; t += 30) expect(flickerOn(t, true)).toBe(true);
  });

  /** A text object and a scene whose timers run at once. */
  function fakes(start: string) {
    const shown: string[] = [];
    const text = {
      text: start,
      tintTopLeft: 0xabcdef,
      tint: 0xabcdef,
      scene: {},
      setText(s: string) {
        this.text = s;
        shown.push(s);
        return this;
      },
      setTint(t: number) {
        this.tint = t;
        return this;
      },
    };
    const scene = { time: { delayedCall: (_ms: number, fn: () => void) => fn() } };
    return { text, scene, shown };
  }

  it('always gives the text back as it was, tint included', async () => {
    for (const reduced of [false, true]) {
      const { text, scene, shown } = fakes('Relação: companhia');
      const restore = await breakText(scene as never, text as never, '', { reduced });
      expect(text.text).toBe('');
      expect(text.tint).not.toBe(0xabcdef);
      await restore();
      expect(text.text).toBe('Relação: companhia');
      expect(text.tint).toBe(0xabcdef);
      // Reduced motion: two plain swaps, no letter-by-letter steps.
      if (reduced) expect(shown).toEqual(['', 'Relação: companhia']);
      else expect(shown.length).toBeGreaterThan(4);
    }
  });
});

describe('the chamber', () => {
  it('BMO names only what this save showed, in order', () => {
    const d = saveAt('chapter6');
    expect(recallLines(d)).toEqual([]);
    expect(chamberRecognition(d)).toEqual([...CHAMBER_TEXT.bmoRealizesFresh]);
    markPresented(d, ANOMALY_IDS.photo, at);
    markPresented(d, ANOMALY_IDS.note, at);
    markPresented(d, ANOMALY_IDS.link, at);
    markPresented(d, ANOMALY_IDS.recipe, at);
    expect(recallLines(d)).toEqual(['A música.', 'A fotografia.', 'Os registros incompletos.']);
    expect(chamberRecognition(d)).toEqual([
      ...CHAMBER_TEXT.bmoRecognizes,
      'A música.',
      'A fotografia.',
      'Os registros incompletos.',
      ...CHAMBER_TEXT.bmoRealizes,
    ]);
  });

  it('is played by the boss scene in Phases II and III, with the full signature', () => {
    const src = readFileSync('src/features/games/scenes/LichBossScene.ts', 'utf8');
    expect(src).toContain('CHAMBER_TEXT.lichReduces');
    expect(src).toContain('chamberRecognition(this.store.data)');
    expect(src).toContain('this.anomalySignature()');
    expect(src).toContain('CHAMBER_TEXT.bmoProblem');
    expect(src).toContain('NETWORK_TEXT.luisAnswers');
    // Luís's answer changes nothing: it is only read for BMO's reply.
    const answer = src.slice(src.indexOf('const answers'), src.indexOf('NETWORK_TEXT.bmoRemember'));
    expect(answer).not.toMatch(/this\.save\(|tuning|hp/);
  });

  it('the ending keeps the project open instead of claiming a final explanation', () => {
    const last = ENDING_TEXT.bmo[ENDING_TEXT.bmo.length - 1] ?? '';
    expect(last).toContain('continuar');
    expect(JSON.stringify(ENDING_TEXT.bmo)).not.toMatch(/explicação (completa|universal) para/);
  });
});
