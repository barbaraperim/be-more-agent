import { describe, expect, it } from 'vitest';
import { completeEvent, reachMilestone } from '../state/actions';
import { emptySave, parseSave, type SaveData } from '../state/save';
import {
  CARTOGRAPHY_TEXT,
  CONNECTIONS,
  FRIEND_EVENTS,
  MILESTONES,
  NODES,
  OBSERVATIONS,
  STORY,
  type NodeUnlock,
} from './content';
import {
  activate,
  connectionsOf,
  discoveredNodes,
  hasNews,
  markAnnounced,
  markNodeViewed,
  markObservationViewed,
  neighborInDirection,
  nodeById,
  nodeLabel,
  nodeList,
  nodeTitle,
  observe,
  pendingAnnouncements,
  projectTitle,
  stage,
  visibleConnections,
} from './model';

const at = '2026-11-30T12:00:00.000Z';

function save(): SaveData {
  const d = emptySave(new Date(at));
  // A new game already knows where Luís lives (ExplorationScene discovers it).
  d.exploration.locations.luis_apartment = { at, order: 1, revealed: true };
  return d;
}

function registerCat(d: SaveData, id: string): void {
  d.catedex.cats[id] = {
    at,
    order: Object.keys(d.catedex.cats).length + 1,
    source: 'interact',
    knowledge: [],
    notified: true,
    viewed: false,
  };
}

/** Every unlock condition, flattened (to check the content refers to real things). */
function leaves(u: NodeUnlock): NodeUnlock[] {
  return u.kind === 'any' ? u.of.flatMap(leaves) : [u];
}

describe('cartography content', () => {
  it('has unique node ids that are valid save ids, inside the sheet, apart from each other', () => {
    const ids = NODES.map((n) => n.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const n of NODES) {
      expect(n.id).toMatch(/^[a-z0-9_]{1,62}$/);
      expect(n.at.x).toBeGreaterThanOrEqual(10);
      expect(n.at.x).toBeLessThanOrEqual(470);
      expect(n.at.y).toBeGreaterThanOrEqual(10);
      expect(n.at.y).toBeLessThanOrEqual(290);
      expect(nodeTitle(n).length).toBeGreaterThan(0);
      expect(n.description.length).toBeGreaterThan(0);
    }
    for (const a of NODES) {
      for (const b of NODES) {
        if (a === b) continue;
        expect(Math.hypot(a.at.x - b.at.x, a.at.y - b.at.y)).toBeGreaterThanOrEqual(26);
      }
    }
  });

  it('connects only existing nodes, once each, with ids the save accepts', () => {
    const ids = new Set(NODES.map((n) => n.id));
    const pairs = new Set<string>();
    for (const c of CONNECTIONS) {
      expect(ids.has(c.a), c.a).toBe(true);
      expect(ids.has(c.b), c.b).toBe(true);
      expect(c.a).not.toBe(c.b);
      expect(`c:${c.id}`).toMatch(/^[a-z0-9_]{1,64}:[a-z0-9_]{1,64}$/);
      const pair = [c.a, c.b].sort().join('|');
      expect(pairs.has(pair), pair).toBe(false);
      pairs.add(pair);
    }
  });

  it('is not a star: some connections do not touch Babi or Luís', () => {
    const away = CONNECTIONS.filter((c) => ![c.a, c.b].some((x) => x === 'babi' || x === 'luis'));
    expect(away.length).toBeGreaterThan(5);
  });

  it('only unlocks from memories that exist', () => {
    const d = save();
    for (const n of NODES) {
      for (const u of leaves(n.unlock)) {
        if (u.kind === 'memory') expect(d.memories).not.toHaveProperty(u.id);
      }
    }
  });

  it('never shows the final name before the end', () => {
    const early = [
      CARTOGRAPHY_TEXT.title,
      ...Object.values(CARTOGRAPHY_TEXT.stageLabels),
      ...NODES.flatMap((n) => [n.title, n.description, ...n.bmo]),
      ...OBSERVATIONS.flatMap((o) => o.lines),
    ].join('\n');
    expect(early).not.toContain(CARTOGRAPHY_TEXT.finalTitle);
  });
});

describe('discovery', () => {
  it('shows nothing before BMO activates the project', () => {
    const d = save();
    registerCat(d, 'tocheco');
    expect(discoveredNodes(d)).toEqual([]);
    expect(pendingAnnouncements(d)).toEqual([]);
    expect(hasNews(d)).toBe(false);
  });

  it('activation keeps older progress silently and announces only what comes next', () => {
    const d = save();
    registerCat(d, 'tocheco');
    expect(activate(d)).toBe(true);
    expect(activate(d)).toBe(false);
    expect(discoveredNodes(d).map((n) => n.id)).toEqual(['luis', 'up_club', 'tocheco']);
    expect(pendingAnnouncements(d)).toEqual([]);

    completeEvent(d, STORY.firstPhenomenon);
    expect(pendingAnnouncements(d)).toEqual([
      { kind: 'node', id: 'fenomeno_001' },
      { kind: 'connection', id: 'fenomeno_001__luis' },
      { kind: 'connection', id: 'fenomeno_001__tocheco' },
    ]);
    markAnnounced(d, pendingAnnouncements(d));
    expect(pendingAnnouncements(d)).toEqual([]);
  });

  it('friends: Gi and Annie with Babi, Vic and Belly with Luís, after a first talk', () => {
    const d = save();
    activate(d);
    expect(discoveredNodes(d).map((n) => n.id)).not.toContain('gi');
    for (const id of Object.values(FRIEND_EVENTS)) completeEvent(d, id);
    const ids = discoveredNodes(d).map((n) => n.id);
    for (const id of ['gi', 'annie', 'vic', 'belly']) expect(ids).toContain(id);
    const links = () => visibleConnections(d).map((c) => c.id);
    expect(links()).toEqual(expect.arrayContaining(['vic__luis', 'belly__luis', 'vic__belly']));
    // Babi's friends join her once she is on the sheet.
    expect(links()).not.toContain('gi__babi');
    completeEvent(d, STORY.babiCall);
    d.exploration.locations.babi_apartment = { at, order: 1, revealed: true };
    expect(links()).toEqual(expect.arrayContaining(['gi__babi', 'annie__babi', 'gi__golden_park']));
    const friendships = CONNECTIONS.filter((c) => c.label === 'amizade').map((c) => c.id);
    expect(friendships.sort()).toEqual(
      ['annie__babi', 'belly__luis', 'gi__babi', 'vic__belly', 'vic__luis'].sort(),
    );
  });

  it('derives nodes from every system: memories, cats, places, recipes, records, events', () => {
    const d = save();
    activate(d);
    d.memories.goethe_monument = { at, order: 1, notified: true, viewed: false };
    registerCat(d, 'sirius');
    d.exploration.locations.villa_borghese = { at, order: 2, revealed: true };
    d.restaurant.recipes.carbonara = {
      discovered: true,
      pageRecovered: true,
      learned: true,
      timesCooked: 0,
      bestResult: null,
    } as SaveData['restaurant']['recipes'][string];
    d.rhythm.records.collected.lover_you_shouldve_come_over = at;
    completeEvent(d, 'shared_meal_first');
    const ids = discoveredNodes(d).map((n) => n.id);
    for (const id of ['mem_goethe', 'sirius', 'villa_borghese', 'carbonara', 'record_lover']) {
      expect(ids).toContain(id);
    }
    expect(ids).toContain('jantar');
    const links = visibleConnections(d).map((c) => c.id);
    expect(links).toContain('mem_goethe__villa_borghese');
    expect(links).toContain('mem_goethe__record_lover');
    expect(links).toContain('carbonara__villa_borghese');
  });

  it('a connection waits for its extra condition', () => {
    const d = save();
    activate(d);
    d.exploration.locations.babi_apartment = { at, order: 2, revealed: true };
    expect(discoveredNodes(d).map((n) => n.id)).toContain('babi');
    expect(visibleConnections(d).map((c) => c.id)).not.toContain('babi__luis');
    completeEvent(d, STORY.babiCall);
    expect(visibleConnections(d).map((c) => c.id)).toContain('babi__luis');
    expect(connectionsOf(d, 'luis').map((x) => x.other.id)).toContain('babi');
  });

  it('survives a save round trip without announcing anything again', () => {
    const d = save();
    activate(d);
    completeEvent(d, STORY.firstPhenomenon);
    markAnnounced(d, pendingAnnouncements(d));
    markNodeViewed(d, 'luis');
    const back = parseSave(JSON.parse(JSON.stringify(d)));
    expect(pendingAnnouncements(back)).toEqual([]);
    expect(back.affectionNetwork.viewedEntries).toContain('n:luis');
  });

  it('opens older saves (without the new field) with nothing announced yet', () => {
    const raw = JSON.parse(JSON.stringify(save())) as Record<string, unknown>;
    raw.affectionNetwork = { viewedEntries: [], connections: [] };
    expect(parseSave(raw).affectionNetwork.announced).toEqual([]);
  });
});

describe('stages', () => {
  it('goes from records to connections; the final name only with its milestone', () => {
    const d = save();
    activate(d);
    // Only Luís and his building: they connect, so it is already stage 2.
    expect(stage(d)).toBe(2);
    const lonely = emptySave(new Date(at));
    activate(lonely);
    expect(stage(lonely)).toBe(1);
    expect(nodeLabel(lonely, nodeById('luis')!)).toBe('Registro 01');
    expect(nodeLabel(d, nodeById('luis')!)).toBe('Guerreiro Luís Argeu');
    reachMilestone(d, MILESTONES.interdependence);
    expect(stage(d)).toBe(3);
    expect(projectTitle(d)).toBe(CARTOGRAPHY_TEXT.title);
    reachMilestone(d, MILESTONES.network);
    expect(stage(d)).toBe(4);
    expect(projectTitle(d)).toBe(CARTOGRAPHY_TEXT.finalTitle);
  });
});

describe('observations and news', () => {
  it('records an observation once, only after activation, and tracks reading', () => {
    const d = save();
    expect(observe(d, 'obs_tigela')).toBe(false);
    activate(d);
    expect(observe(d, 'obs_tigela')).toBe(true);
    expect(observe(d, 'obs_tigela')).toBe(false);
    expect(observe(d, 'nao_existe')).toBe(false);
    for (const n of discoveredNodes(d)) markNodeViewed(d, n.id);
    expect(hasNews(d)).toBe(true);
    markObservationViewed(d, 'obs_tigela');
    expect(hasNews(d)).toBe(false);
  });
});

describe('navigation', () => {
  it('moves to the nearest node in a direction, and stays put when there is none', () => {
    const d = save();
    activate(d);
    for (const id of ['tocheco', 'virgilio']) registerCat(d, id);
    completeEvent(d, STORY.firstPhenomenon);
    const nodes = discoveredNodes(d);
    // fenomeno_001 (45,120) is up-left of up_club (75,170); tocheco (35,215) is below.
    expect(neighborInDirection(nodes, 'up_club', 'up')?.id).toBe('fenomeno_001');
    expect(neighborInDirection(nodes, 'up_club', 'right')?.id).toBe('luis');
    expect(neighborInDirection(nodes, 'tocheco', 'right')?.id).toBe('virgilio');
    expect(neighborInDirection(nodes, 'fenomeno_001', 'up')).toBeNull();
  });

  it('lists nodes by category, then name', () => {
    const d = save();
    activate(d);
    registerCat(d, 'virgilio');
    registerCat(d, 'tocheco');
    expect(nodeList(d).map((n) => n.id)).toEqual(['luis', 'tocheco', 'virgilio', 'up_club']);
  });
});

describe('story scenes (bible §8, §9)', () => {
  it('unlock their nodes and connections from narrative events', async () => {
    const { CARBONARA, SIXTY_SEVEN, WINE_QUEST } = await import('./stories');
    const d = save();
    activate(d);
    completeEvent(d, STORY.babiCall);
    d.exploration.locations.villa_borghese = { at, order: 2, revealed: true };
    d.exploration.locations.bar_uba = { at, order: 3, revealed: true };
    completeEvent(d, WINE_QUEST.events.song);
    completeEvent(d, WINE_QUEST.events.wine);
    completeEvent(d, SIXTY_SEVEN.event);
    completeEvent(d, CARBONARA.sharedEvent);
    const ids = discoveredNodes(d).map((n) => n.id);
    for (const id of ['musica_sem_nome', 'vinho_tenda', 'piada_67', 'carbonara_luis']) {
      expect(ids).toContain(id);
    }
    const links = visibleConnections(d).map((x) => x.id);
    for (const id of [
      'musica_sem_nome__babi',
      'vinho_tenda__villa_borghese',
      'piada_67__uba',
      'piada_67__luis',
      'carbonara_luis__up_club',
    ]) {
      expect(links).toContain(id);
    }
  });

  it('every observation the scenes note exists', () => {
    const ids = new Set(OBSERVATIONS.map((o) => o.id));
    for (const id of ['obs_67', 'obs_vai_la_lui', 'obs_carbonara']) expect(ids.has(id)).toBe(true);
  });
});

describe('chapters', () => {
  it('have valid ids and objectives', async () => {
    const { CHAPTERS } = await import('./chapters');
    for (const ch of CHAPTERS) {
      expect(ch.id).toMatch(/^[a-z0-9_]{1,64}$/);
      for (const o of ch.objectives) expect(o.id).toMatch(/^[a-z0-9_]{1,64}$/);
      expect(ch.objectives.length).toBeGreaterThan(0);
    }
  });

  it('go from Golden Park to Chapter VI, one step at a time, counting what was already done', async () => {
    const { CHAPTERS } = await import('./chapters');
    const { DATE_NIGHT, WINE_QUEST } = await import('./stories');
    const m = await import('./model');
    const [ch2, ch3, ch4, chImpostor, ch5] = CHAPTERS;
    if (!ch2 || !ch3 || !ch4 || !chImpostor || !ch5) throw new Error('chapters');
    const play = (d: SaveData) => {
      const step = m.nextChapterStep(d);
      if (step?.kind === 'start') m.startChapter(d, step.chapter);
      else if (step?.kind === 'objective')
        m.completeChapterObjective(d, step.chapter, step.objective);
      else if (step?.kind === 'end') m.closeChapter(d, step.chapter);
      return step
        ? `${step.kind}:${step.kind === 'objective' ? step.objective.id : step.chapter.id}`
        : null;
    };
    const d = save();
    expect(m.nextChapterStep(d)).toBeNull();
    activate(d);
    expect(m.nextChapterStep(d)).toBeNull();
    // A cat met before the chapter existed counts silently.
    registerCat(d, 'sirius');
    completeEvent(d, STORY.babiVisited);
    expect(play(d)).toBe('start:pequenas_coisas');
    expect(d.quests.pequenas_coisas?.completedObjectives).toEqual(['gato']);
    expect(m.chapterMission(d)).toBe(
      'Pequenas coisas com a Princesa Babi (1/4): um disco, uma dança, conquistar a Gi.',
    );
    expect(play(d)).toBeNull();
    // No dinner in Chapter II any more: it needs a recipe (Chapter IV).
    completeEvent(d, 'shared_meal_first');
    expect(play(d)).toBeNull();
    d.npcs.babi = { met: true, conversations: ['activity_dance_together_uba'], flags: [] } as never;
    expect(play(d)).toBe('objective:danca');
    // Two of four: the chapter stays open until every objective is done.
    expect(play(d)).toBeNull();
    expect(m.currentChapter(d)?.id).toBe('pequenas_coisas');
    d.npcs.babi = {
      met: true,
      conversations: ['activity_dance_together_uba', 'activity_listen_music'],
      flags: [],
    } as never;
    expect(play(d)).toBe('objective:disco');
    // Gi, won over (the owner's quiz): the last one.
    expect(play(d)).toBeNull();
    completeEvent(d, 'gi_conquistada');
    expect(play(d)).toBe('objective:gi');
    expect(play(d)).toBe('end:pequenas_coisas');
    expect(d.narrative.milestones).toContain('capitulo_2');
    expect(stage(d)).toBeLessThan(3);

    expect(play(d)).toBe('start:cidade_dentro_de_outra');
    expect(m.chapterMission(d)).toBe('Explore a Villa Borghese.');
    d.exploration.locations.villa_borghese = { at, order: 9, revealed: true };
    expect(play(d)).toBe('objective:villa');
    completeEvent(d, WINE_QUEST.events.wine);
    completeEvent(d, WINE_QUEST.events.goethe);
    expect(play(d)).toBe('objective:tenda');
    expect(play(d)).toBe('objective:goethe');
    expect(play(d)).toBe('end:cidade_dentro_de_outra');
    expect(stage(d)).toBe(3);

    // Chapter IV: the date, a recipe, and the meal (the one shared earlier counts).
    expect(play(d)).toBe('start:receita_para_dois');
    expect(d.quests.receita_para_dois?.completedObjectives).toEqual(['cozinhar']);
    expect(m.chapterMission(d)).toBe(ch4.objectives[0]?.text);
    completeEvent(d, DATE_NIGHT.event);
    expect(play(d)).toBe('objective:encontro');
    // Not closed before a recipe is learned: the dungeon asks for one.
    expect(play(d)).toBeNull();
    d.restaurant.recipes.ceviche = { learned: true } as never;
    expect(play(d)).toBe('objective:receita');
    expect(play(d)).toBe('end:receita_para_dois');
    expect(d.narrative.milestones).toContain('capitulo_encontro');

    // Chapter V: O Impostor do UBA (a whole match, a match won, then a beer with Babi).
    expect(play(d)).toBe('start:mesa_de_suspeitos');
    expect(m.chapterMission(d)).toBe(chImpostor.objectives[0]?.text);
    expect(play(d)).toBeNull();
    completeEvent(d, 'impostor_partida');
    expect(play(d)).toBe('objective:partida');
    expect(play(d)).toBeNull();
    completeEvent(d, 'impostor_vitoria');
    expect(play(d)).toBe('objective:vitoria');
    // not closed without the beer with Babi (required)
    expect(play(d)).toBeNull();
    expect(m.chapterMission(d)).toBe(chImpostor.objectives[2]?.text);
    completeEvent(d, 'cerveja_com_babi');
    expect(play(d)).toBe('objective:cerveja');
    expect(play(d)).toBe('end:mesa_de_suspeitos');
    expect(d.narrative.milestones).toContain('capitulo_impostor');

    expect(play(d)).toBe('start:conhecimentos_proibidos');
    // In order: the UNESP, the library, the Enchiridion's erased drawing, the librarian, the
    // mural (recorded only once the drawing exists), the relation that opens the book.
    d.exploration.locations.unesp = { at, order: 10, revealed: true };
    expect(play(d)).toBe('objective:unesp');
    const dungeon = await import('../unesp/dungeon');
    const book = await import('../unesp/enchiridion');
    expect(book.recordMural(d)).toBe(false);
    expect(play(d)).toBeNull();
    expect(dungeon.noticeLibraryStrangeness(d)).toBe(true);
    expect(play(d)).toBe('objective:biblioteca');
    expect(m.chapterMission(d)).toBe('Examine o livro misterioso no arquivo da biblioteca.');
    expect(book.registerIllustration(d)).toBe(true);
    expect(play(d)).toBe('objective:livro');
    expect(m.chapterMission(d)).toBe('Mostre a ilustração incompleta à bibliotecária.');
    expect(book.showIllustration(d)).toBe(true);
    expect(play(d)).toBe('objective:ilustracao');
    expect(m.chapterMission(d)).toBe('Investigue o mural das 40s.');
    expect(book.recordMural(d)).toBe(true);
    expect(play(d)).toBe('objective:mural_registro');
    expect(m.chapterMission(d)).toBe('Retorne ao Enchiridion.');
    expect(book.restoreDrawing(d)).toBe(true);
    expect(play(d)).toBe('objective:passagem');
    // Chapter VI stays open until the Lich is resolved.
    expect(play(d)).toBeNull();
    expect(m.currentChapter(d)?.id).toBe('conhecimentos_proibidos');
  });
});

/** Every player-facing string in the story data (not urls or ids). */
function storyStrings(v: unknown): string[] {
  if (typeof v === 'string') return [v];
  if (Array.isArray(v)) return v.flatMap(storyStrings);
  if (v && typeof v === 'object') {
    return Object.entries(v)
      .filter(([k]) => k !== 'url' && k !== 'id' && k !== 'interactionId')
      .flatMap(([, x]) => storyStrings(x));
  }
  return [];
}

describe('arrival objectives (QA: a place can be reached without stepping on its zone)', () => {
  it('Villa: the wine or Goethe count as having been there; UNESP: its library counts', async () => {
    const { CHAPTERS } = await import('./chapters');
    const { WINE_QUEST } = await import('./stories');
    const m = await import('./model');
    const ch3 = CHAPTERS.find((c) => c.id === 'cidade_dentro_de_outra');
    const ch6 = CHAPTERS.find((c) => c.id === 'conhecimentos_proibidos');
    const villa = ch3?.objectives.find((o) => o.id === 'villa');
    const unesp = ch6?.objectives.find((o) => o.id === 'unesp');
    if (!villa || !unesp) throw new Error('objectives');
    for (const event of [WINE_QUEST.events.wine, WINE_QUEST.events.goethe]) {
      const d = save();
      expect(m.unlocked(d, villa.when)).toBe(false);
      completeEvent(d, event);
      expect(m.unlocked(d, villa.when)).toBe(true);
    }
    const d = save();
    expect(m.unlocked(d, unesp.when)).toBe(false);
    // The library door is on the street: Luís can enter it without crossing the campus zone.
    d.exploration.locations.unesp_library = { at, order: 1, revealed: true };
    expect(m.unlocked(d, unesp.when)).toBe(true);
    // Their cartography nodes follow the same rule.
    const node = NODES.find((n) => n.unlock === unesp.when);
    expect(node).toBeDefined();
    activate(d);
    expect(discoveredNodes(d)).toContain(node);
  });
});

describe('mission log (BMO menu)', () => {
  it('lists only unlocked phases, each with its own steps and side quests', async () => {
    const { missionPhases, currentPhaseIndex, SIDE_QUESTS } = await import('./missions');
    const { completeObjective, completeQuest, startQuest } = await import('../state/actions');
    const { MAIN_QUEST } = await import('./content');
    const { CHAPTERS } = await import('./chapters');
    const m = await import('./model');
    const chapter = (id: string) => {
      const ch = CHAPTERS.find((c) => c.id === id);
      if (!ch) throw new Error(id);
      return ch;
    };
    const d = save();
    // Nothing started: no phase to show.
    expect(missionPhases(d)).toEqual([]);
    expect(currentPhaseIndex([])).toBe(0);

    // Capítulo I: done steps and the next one, never later ones; no side quest of its own.
    startQuest(d, MAIN_QUEST.id, 'investigar_apartamento');
    completeObjective(d, MAIN_QUEST.id, 'investigar_apartamento', 'explorar');
    const [first] = missionPhases(d);
    expect(first).toMatchObject({ id: MAIN_QUEST.id, label: 'Capítulo I', status: 'active' });
    expect(first?.steps).toEqual([
      { text: MAIN_QUEST.objectives.investigar_apartamento, done: true },
      { text: MAIN_QUEST.objectives.explorar, done: false },
    ]);
    expect(first?.side).toEqual({ active: [], pending: [], completed: [] });
    completeQuest(d, MAIN_QUEST.id);
    expect(missionPhases(d).map((p) => p.status)).toEqual(['completed']);

    // Chapter II unlocks: it is listed (and opened first). Gi is one of its objectives now.
    activate(d);
    const ii = chapter('pequenas_coisas');
    m.startChapter(d, ii);
    let phases = missionPhases(d);
    expect(phases.map((p) => p.id)).toEqual([MAIN_QUEST.id, ii.id]);
    expect(currentPhaseIndex(phases)).toBe(1);
    expect(SIDE_QUESTS.find((q) => q.phase === ii.id)).toBeUndefined();
    // Its side quest: the carbonara (a lost recipe, Gi has the clue).
    expect(phases[1]?.side.pending).toEqual([
      {
        title: 'Receita perdida: Spaghetti alla Carbonara',
        hint: 'A Gi entende de comida. Talvez ela saiba onde procurar.',
      },
    ]);
    const wine = SIDE_QUESTS.find((q) => q.phase === 'cidade_dentro_de_outra');
    expect(JSON.stringify(phases)).not.toContain(wine?.title ?? '?');

    // Chapter II done (every objective ticked), Chapter III open: the wine quest lives there.
    d.quests[ii.id] = { ...d.quests[ii.id]!, status: 'completed' };
    const iii = chapter('cidade_dentro_de_outra');
    m.startChapter(d, iii);
    phases = missionPhases(d);
    expect(phases[1]?.steps).toEqual(ii.objectives.map((o) => ({ text: o.text, done: true })));
    expect(phases[2]?.side.pending.map((q) => q.title)).toEqual([wine?.title]);
    expect(currentPhaseIndex(phases)).toBe(2);

    // Chapter VI, in order: only its first objective shows (the guardian stays hidden).
    const vi = chapter('conhecimentos_proibidos');
    m.startChapter(d, vi);
    const log = missionPhases(d).find((p) => p.id === vi.id);
    expect(log?.steps.map((s) => s.text)).toEqual([vi.objectives[0]?.text]);
  });
});

describe('lost recipes (Capítulo IV side quests)', () => {
  it('lists one per chef dish whose page is hidden, from the save', async () => {
    const { RECIPE_QUESTS, recipeQuestStatus, missionPhases, RECIPE_QUEST_TEXT } =
      await import('./missions');
    const { startQuest } = await import('../state/actions');
    const { recoverPage, learnRecipe } = await import('../peru/recipes');
    expect(RECIPE_QUESTS.map((q) => q.recipeId).sort()).toEqual(
      [
        'aji_de_gallina',
        'anticuchos',
        'arroz_chaufa',
        'carbonara',
        'causa_limena',
        'chicha_morada',
        'lomo_saltado',
      ].sort(),
    );
    expect(RECIPE_QUESTS.every((q) => q.hint)).toBe(true);
    // The carbonara is Capítulo II's (Gi knows); the chef's dishes are Capítulo IV's.
    expect(
      RECIPE_QUESTS.filter((q) => q.phase !== 'receita_para_dois').map((q) => q.recipeId),
    ).toEqual(['carbonara']);
    expect(RECIPE_QUESTS.find((q) => q.recipeId === 'carbonara')?.phase).toBe('pequenas_coisas');
    // No clue gives the dungeon away.
    expect(RECIPE_QUESTS.map((q) => q.hint).join(' ')).not.toMatch(/masmorra|Lich|UNESP/i);

    const d = emptySave(new Date(at));
    const lomo = RECIPE_QUESTS.find((q) => q.recipeId === 'lomo_saltado')!;
    expect(recipeQuestStatus(d, lomo)).toBe('pending');
    recoverPage(d, 'pagina_lomo_saltado');
    expect(recipeQuestStatus(d, lomo)).toBe('active');
    learnRecipe(d, 'lomo_saltado');
    expect(recipeQuestStatus(d, lomo)).toBe('completed');

    // Listed only under Capítulo IV, once it is unlocked.
    expect(missionPhases(d).some((p) => p.side.completed.includes(lomo.title))).toBe(false);
    startQuest(d, 'receita_para_dois', 'encontro');
    const iv = missionPhases(d).find((p) => p.id === 'receita_para_dois')!;
    expect(iv.side.completed).toEqual([RECIPE_QUEST_TEXT.title('Lomo Saltado')]);
    expect(iv.side.pending).toHaveLength(5);
  });
});

describe('pixel font', () => {
  it('can draw every player-facing cartography and prologue line', async () => {
    const { readFileSync } = await import('node:fs');
    const xml = readFileSync('public/assets/games/fonts/bmo-pixel.xml', 'utf8');
    const glyphs = new Set([...xml.matchAll(/char id="(\d+)"/g)].map((m) => Number(m[1])));
    const { PROLOGUE, SEI_LA_AI, MAIN_QUEST, CATEGORY_LABELS, CONNECTION_LABELS } =
      await import('./content');
    const texts: string[] = [
      ...Object.values(CARTOGRAPHY_TEXT).flatMap((v) =>
        typeof v === 'string'
          ? [v]
          : Array.isArray(v)
            ? (v as string[])
            : typeof v === 'function'
              ? [(v as (n: number) => string)(3)]
              : Object.values(v as Record<string, string>),
      ),
      ...Object.values(PROLOGUE).flatMap((v) =>
        (v as readonly (string | { label: string; reply: readonly string[] })[]).flatMap((x) =>
          typeof x === 'string' ? [x] : [x.label, ...x.reply],
        ),
      ),
      SEI_LA_AI,
      MAIN_QUEST.title,
      ...Object.values(MAIN_QUEST.objectives),
      ...Object.values(CATEGORY_LABELS),
      ...Object.values(CONNECTION_LABELS),
      ...NODES.flatMap((n) => [nodeTitle(n), n.description, ...n.bmo]),
      ...OBSERVATIONS.flatMap((o) => o.lines),
      ...Object.values(await import('./stories')).flatMap(storyStrings),
      ...Object.values((await import('./missions')).MISSIONS_TEXT),
      ...(await import('./chapters')).CHAPTERS.flatMap((ch) => [
        ch.label,
        ch.title,
        ...ch.intro,
        ...ch.outro,
        ...ch.objectives.flatMap((o) => [o.text, o.short]),
      ]),
    ];
    const missing = new Set<string>();
    for (const t of texts) {
      for (const ch of t) if (ch !== '\n' && !glyphs.has(ch.codePointAt(0) ?? 0)) missing.add(ch);
    }
    expect([...missing]).toEqual([]);
  });
});

describe('wine stand', () => {
  it('stands alone on open ground in the Villa Borghese, with a free tile in front', async () => {
    const { readFileSync } = await import('node:fs');
    const { WINE_STAND } = await import('./stories');
    const map = JSON.parse(readFileSync('public/assets/games/tilemaps/overworld.json', 'utf8')) as {
      width: number;
      layers: { name: string; data?: number[] }[];
    };
    const layer = (name: string) => map.layers.find((l) => l.name === name)?.data ?? [];
    const taken = ['Collisions', 'Vegetation', 'Buildings', 'Decorations', 'AbovePlayer'].map(
      layer,
    );
    const { x, y } = WINE_STAND.tile;
    // The stand and a 2-tile margin around it: nothing else there.
    for (let ty = y - 2; ty < y + WINE_STAND.height + 2; ty++) {
      for (let tx = x - 2; tx < x + WINE_STAND.width + 2; tx++) {
        for (const data of taken) expect(data[ty * map.width + tx] ?? 0, `${tx},${ty}`).toBe(0);
      }
    }
  });
});

describe('prologue: see the Cartografia', () => {
  it('comes between the first phenomenon and going outside', async () => {
    const { MAIN_QUEST } = await import('./content');
    expect(Object.keys(MAIN_QUEST.objectives)).toEqual([
      'investigar_apartamento',
      'ver_cartografia',
      'explorar',
      'visitar_babi',
    ]);
  });
});
