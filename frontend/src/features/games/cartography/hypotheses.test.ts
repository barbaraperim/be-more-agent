import { describe, expect, it } from 'vitest';
import { completeEvent, reachMilestone, startQuest } from '../state/actions';
import { emptySave, parseSave, type SaveData } from '../state/save';
import { CHAPTER_MILESTONES } from './chapters';
import { CARTOGRAPHY_TEXT, MILESTONES, NODES, STORY } from './content';
import {
  HYPOTHESES,
  HYPOTHESIS_TEXT,
  INTERPRETATIONS,
  MAX_CANDIDATES,
  NEUTRAL_LINES,
} from './hypothesisContent';
import {
  addAuthored,
  authoredConnections,
  authoredOf,
  canConnect,
  canDrawFreely,
  completeHypothesis,
  declineHypothesis,
  hypothesisById,
  hypothesisCandidates,
  hypothesisToAnnounce,
  interpretation,
  isHypothesisAvailable,
  isSpecificInterpretation,
  markHypothesisAnnounced,
  pairId,
  parsePair,
  pendingHypothesis,
  removeAuthored,
} from './hypotheses';
import { activate, discoveredNodes, nextChapterStep, visibleConnections } from './model';

const at = '2026-12-17T12:00:00.000Z';

function save(): SaveData {
  const d = emptySave(new Date(at));
  d.exploration.locations.luis_apartment = { at, order: 1, revealed: true };
  activate(d);
  return d;
}

function cat(d: SaveData, id: string): void {
  d.catedex.cats[id] = {
    at,
    order: Object.keys(d.catedex.cats).length + 1,
    source: 'interact',
    knowledge: [],
    notified: true,
    viewed: false,
  };
}

function place(d: SaveData, id: string): void {
  d.exploration.locations[id] = {
    at,
    order: Object.keys(d.exploration.locations).length + 1,
    revealed: true,
  };
}

function activity(d: SaveData, id: string): void {
  const babi = (d.npcs.babi ??= { met: true, conversations: [], flags: [] });
  babi.conversations.push(`activity_${id}`);
}

/** Chapter II under way: Babi, her apartment, a cat, a record, a dance. */
function chapterTwo(): SaveData {
  const d = save();
  completeEvent(d, STORY.babiCall);
  completeEvent(d, STORY.babiVisited);
  place(d, 'babi_apartment');
  cat(d, 'sirius');
  activity(d, 'listen_music');
  activity(d, 'dance_together_golden_park');
  startQuest(d, 'pequenas_coisas', null);
  return d;
}

const first = HYPOTHESES[0]!;
const fourth = hypothesisById('uma_rede_sem_centro')!;

describe('hypotheses content', () => {
  it('has five moments (then the contextual ones), stable ids, events and keys the save accepts', () => {
    expect(HYPOTHESES.map((h) => h.id)).toEqual([
      'coisas_que_nao_combinam',
      'uma_coisa_dentro_de_outra',
      'o_que_acontece_entre_as_coisas',
      'uma_rede_sem_centro',
      'onde_fica_o_significado',
      // docs/discoveries.md, Cadeia E
      'o_homem_de_pedra',
    ]);
    for (const h of HYPOTHESES) {
      expect(`hipotese_${h.id}`).toMatch(/^[a-z0-9_]{1,64}$/);
      expect(h.intro.length).toBeGreaterThan(0);
      expect(h.maxConnections).toBeGreaterThanOrEqual(1);
    }
    expect(fourth.maxConnections).toBe(3);
    expect(fourth.outro.length).toBeGreaterThan(0);
  });

  it('asks only about nodes that exist', () => {
    const ids = new Set(NODES.map((n) => n.id));
    for (const h of HYPOTHESES) for (const id of h.slots.flat()) expect(ids.has(id), id).toBe(true);
    for (const i of INTERPRETATIONS) {
      for (const id of [...i.a, ...i.b]) expect(ids.has(id), id).toBe(true);
    }
  });

  it('the fourth one does not pass through Babi', () => {
    expect(fourth.slots.flat()).not.toContain('babi');
  });

  it('never gives away the final name', () => {
    const texts = [
      ...HYPOTHESES.flatMap((h) => [h.label, h.title, h.question, ...h.intro, ...h.outro]),
      ...INTERPRETATIONS.flatMap((i) => i.lines),
      ...NEUTRAL_LINES,
      ...Object.values(HYPOTHESIS_TEXT).flatMap((v) =>
        typeof v === 'string' ? [v] : Array.isArray(v) ? (v as string[]) : [],
      ),
    ].join('\n');
    expect(texts).not.toContain(CARTOGRAPHY_TEXT.finalTitle);
  });

  it('the pixel font can draw every line', async () => {
    const { readFileSync } = await import('node:fs');
    const xml = readFileSync('public/assets/games/fonts/bmo-pixel.xml', 'utf8');
    const glyphs = new Set([...xml.matchAll(/char id="(\d+)"/g)].map((m) => Number(m[1])));
    const texts = [
      ...HYPOTHESES.flatMap((h) => [h.label, h.title, h.question, ...h.intro, ...h.outro]),
      ...INTERPRETATIONS.flatMap((i) => i.lines),
      ...NEUTRAL_LINES,
      ...Object.values(HYPOTHESIS_TEXT).flatMap((v) =>
        typeof v === 'string'
          ? [v]
          : Array.isArray(v)
            ? (v as string[])
            : [(v as (a: string, b: string) => string)('a', 'b')],
      ),
    ];
    const missing = new Set<string>();
    for (const t of texts)
      for (const ch of t) if (!glyphs.has(ch.codePointAt(0) ?? 0)) missing.add(ch);
    expect([...missing]).toEqual([]);
  });
});

describe('pairs', () => {
  it('normalizes a pair whatever the order, and reads it back', () => {
    expect(pairId('sirius', 'babi')).toBe('babi__sirius');
    expect(pairId('babi', 'sirius')).toBe('babi__sirius');
    expect(parsePair('babi__sirius')).toEqual(['babi', 'sirius']);
    expect(parsePair('babi')).toBeNull();
    expect(parsePair('a__a')).toBeNull();
    expect(parsePair('a__b__c')).toBeNull();
  });

  it('every pair of nodes fits in a save id', () => {
    const longest = [...NODES].sort((a, b) => b.id.length - a.id.length);
    const id = pairId(longest[0]!.id, longest[1]!.id);
    expect(id).toMatch(/^[a-z0-9_]{1,64}$/);
  });
});

describe('authored connections', () => {
  it('only between two different discovered nodes, once, in either order', () => {
    const d = chapterTwo();
    expect(canConnect(d, 'sirius', 'sirius')).toBe('same');
    expect(canConnect(d, 'sirius', 'villa_borghese')).toBe('unknown');
    expect(canConnect(d, 'sirius', 'um_disco')).toBe('ok');
    expect(addAuthored(d, 'sirius', 'um_disco')).toBe(true);
    expect(canConnect(d, 'um_disco', 'sirius')).toBe('duplicate');
    expect(addAuthored(d, 'um_disco', 'sirius')).toBe(false);
    expect(addAuthored(d, 'sirius', 'sirius')).toBe(false);
    expect(addAuthored(d, 'sirius', 'villa_borghese')).toBe(false);
    expect(d.affectionNetwork.connections).toEqual(['sirius__um_disco']);
  });

  it('may draw over a discovered connection: it adds, never replaces', () => {
    const d = chapterTwo();
    const before = visibleConnections(d).map((c) => c.id);
    expect(before).toContain('sirius__golden_park');
    expect(addAuthored(d, 'golden_park', 'sirius')).toBe(true);
    expect(visibleConnections(d).map((c) => c.id)).toEqual(before);
    expect(authoredConnections(d)).toEqual([
      { id: 'golden_park__sirius', a: 'golden_park', b: 'sirius' },
    ]);
  });

  it('are listed from either end, and removed without touching the discovered ones', () => {
    const d = chapterTwo();
    addAuthored(d, 'babi', 'um_disco');
    expect(authoredOf(d, 'um_disco').map((x) => x.other)).toEqual(['babi']);
    expect(authoredOf(d, 'babi').map((x) => x.other)).toEqual(['um_disco']);
    const discovered = visibleConnections(d).length;
    expect(removeAuthored(d, 'um_disco', 'babi')).toBe(true);
    expect(removeAuthored(d, 'um_disco', 'babi')).toBe(false);
    expect(authoredConnections(d)).toEqual([]);
    expect(visibleConnections(d)).toHaveLength(discovered);
  });

  it('survive a save round trip; older saves have none and load as before', () => {
    const d = chapterTwo();
    addAuthored(d, 'sirius', 'um_disco');
    addAuthored(d, 'uma_danca', 'um_disco');
    const back = parseSave(JSON.parse(JSON.stringify(d)));
    expect(authoredConnections(back).map((c) => c.id)).toEqual([
      'sirius__um_disco',
      'um_disco__uma_danca',
    ]);
    // A save from before this feature: no connections field at all, or junk in it.
    const raw = JSON.parse(JSON.stringify(chapterTwo())) as {
      affectionNetwork: Record<string, unknown>;
    };
    delete raw.affectionNetwork.connections;
    const old = parseSave(raw);
    expect(authoredConnections(old)).toEqual([]);
    expect(discoveredNodes(old).length).toBe(discoveredNodes(chapterTwo()).length);
    raw.affectionNetwork.connections = ['Bad Id', 'sirius', 'nao_existe__sirius', 42];
    expect(authoredConnections(parseSave(raw))).toEqual([]);
  });

  it('are drawn only while both nodes are on the sheet', () => {
    const d = chapterTwo();
    d.affectionNetwork.connections.push(pairId('sirius', 'villa_borghese'));
    expect(authoredConnections(d)).toEqual([]);
    place(d, 'villa_borghese');
    expect(authoredConnections(d).map((c) => c.id)).toEqual(['sirius__villa_borghese']);
  });
});

describe('interpretations', () => {
  it('reads the owner’s pairs in either order, with any node of a group', () => {
    expect(interpretation('um_disco', 'sirius')[0]).toBe('Uma música e um gato.');
    expect(interpretation('tocheco', 'mem_cabaret')[0]).toBe('Uma música e um gato.');
    expect(interpretation('luis', 'bmo')).toEqual([
      'BMO começou este projeto para estudar o mundo.',
      'BMO não tinha considerado que também fazia parte dele.',
    ]);
    expect(isSpecificInterpretation('mem_goethe', 'vinho_tenda')).toBe(true);
  });

  it('any other pair gets a neutral line, always the same one for that pair', () => {
    const lines = interpretation('peruano', 'siena');
    expect(lines).toHaveLength(1);
    expect(NEUTRAL_LINES).toContain(lines[0]);
    expect(interpretation('siena', 'peruano')).toEqual(lines);
    expect(isSpecificInterpretation('peruano', 'siena')).toBe(false);
  });
});

describe('hypothesis moments', () => {
  it('none before its chapter, none before the project exists', () => {
    const d = emptySave(new Date(at));
    expect(pendingHypothesis(d)).toBeNull();
    const early = save();
    cat(early, 'tocheco');
    expect(pendingHypothesis(early)).toBeNull();
  });

  it('the first one opens with Chapter II, highlighting 3–5 discovered nodes', () => {
    const d = chapterTwo();
    expect(pendingHypothesis(d)?.id).toBe(first.id);
    const ids = hypothesisCandidates(d, first);
    expect(ids).toEqual(['um_disco', 'sirius', 'uma_danca', 'golden_park', 'babi']);
    const found = new Set(discoveredNodes(d).map((n) => n.id));
    for (const id of ids) expect(found.has(id)).toBe(true);
    expect(ids.length).toBeLessThanOrEqual(MAX_CANDIDATES);
  });

  it('a missing optional node never blocks it; too few nodes only delay it', () => {
    const d = save();
    completeEvent(d, STORY.babiCall);
    startQuest(d, 'pequenas_coisas', null);
    // Babi and Tocheco only (no apartment yet): two nodes, not enough.
    delete d.exploration.locations.luis_apartment;
    cat(d, 'tocheco');
    expect(isHypothesisAvailable(d, first)).toBe(false);
    // No record, no dance: a third node is enough.
    place(d, 'babi_apartment');
    expect(hypothesisCandidates(d, first)).toEqual(['tocheco', 'golden_park', 'babi']);
    expect(isHypothesisAvailable(d, first)).toBe(true);
  });

  it('is announced once, then stays waiting until done', () => {
    const d = chapterTwo();
    expect(hypothesisToAnnounce(d)?.id).toBe(first.id);
    expect(markHypothesisAnnounced(d, first)).toBe(true);
    expect(markHypothesisAnnounced(d, first)).toBe(false);
    expect(hypothesisToAnnounce(d)).toBeNull();
    expect(pendingHypothesis(d)?.id).toBe(first.id);
    expect(completeHypothesis(d, first)).toBe(true);
    expect(pendingHypothesis(d)).toBeNull();
  });

  it('"Não" stops offering it for good (a reload too); the next ones still come', () => {
    const d = chapterTwo();
    place(d, 'villa_borghese');
    reachMilestone(d, CHAPTER_MILESTONES.ch2);
    reachMilestone(d, CHAPTER_MILESTONES.ch3);
    reachMilestone(d, MILESTONES.interdependence);
    reachMilestone(d, CHAPTER_MILESTONES.date);
    reachMilestone(d, CHAPTER_MILESTONES.impostor);
    completeEvent(d, 'impostor_partida');
    expect(pendingHypothesis(d)?.id).toBe(first.id);
    expect(declineHypothesis(d, first)).toBe(true);
    expect(declineHypothesis(d, first)).toBe(false);
    const back = parseSave(JSON.parse(JSON.stringify(d)));
    expect(isHypothesisAvailable(back, first)).toBe(false);
    expect(pendingHypothesis(back)?.id).toBe(fourth.id);
    // Declining is not doing: free drawing still waits for a hypothesis played.
    expect(canDrawFreely(back)).toBe(false);
  });

  it('cancelling changes nothing: no connection, no completion', () => {
    const d = chapterTwo();
    const before = JSON.stringify(d);
    // Looking at the candidates and the interpretation of a pair is read-only.
    hypothesisCandidates(d, first);
    interpretation('um_disco', 'sirius');
    canConnect(d, 'um_disco', 'sirius');
    expect(JSON.stringify(d)).toBe(before);
    expect(pendingHypothesis(d)?.id).toBe(first.id);
  });

  it('free drawing opens after the first hypothesis', () => {
    const d = chapterTwo();
    expect(canDrawFreely(d)).toBe(false);
    completeHypothesis(d, first);
    expect(canDrawFreely(d)).toBe(true);
  });

  it('an advanced save gets them one at a time, oldest first', () => {
    const d = chapterTwo();
    place(d, 'villa_borghese');
    reachMilestone(d, CHAPTER_MILESTONES.ch2);
    reachMilestone(d, CHAPTER_MILESTONES.ch3);
    reachMilestone(d, MILESTONES.interdependence);
    reachMilestone(d, CHAPTER_MILESTONES.date);
    reachMilestone(d, CHAPTER_MILESTONES.impostor);
    completeEvent(d, 'impostor_partida');
    expect(pendingHypothesis(d)?.id).toBe(first.id);
    completeHypothesis(d, first);
    // The second one has too few of its nodes in this save: it waits, the fourth comes.
    expect(pendingHypothesis(d)?.id).toBe(fourth.id);
    expect(hypothesisCandidates(d, fourth)).toEqual(['luis', 'bmo', 'sirius', 'amigos_uba']);
  });

  it('the story never waits for them: chapters advance with no hypothesis made', () => {
    const d = chapterTwo();
    // Every Chapter II objective is met: the chapter moves on, hypotheses or not.
    expect(nextChapterStep(d)?.kind).toBe('objective');
    expect(d.affectionNetwork.connections).toEqual([]);
  });
});
