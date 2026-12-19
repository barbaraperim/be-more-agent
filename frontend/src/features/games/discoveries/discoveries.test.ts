import { readFileSync, readdirSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { CHAPTERS } from '../cartography/chapters';
import {
  DIALOGUE_HOOKS,
  markHookSaid,
  pickHook,
  type DialogueContext,
} from '../companions/dialogue';
import { emptySave, parseSave, type SaveData } from '../state/save';
import { LESTAT } from '../uba/content';
import { BLUFF, TRIAL_ROUNDS, type EvidenceId } from '../theatre/content';
import { BLUFF_ROUND, Trial, endingFor, finishShow } from '../theatre/model';
import { eventsRead, holds } from './conditions';
import {
  BLUFF_ID,
  DISCOVERIES,
  RECORD_LISTENERS,
  RECORD_SHOW,
  SPOTS,
  UBA_MEAL,
  UBA_MEAL_EVENT,
} from './content';
import { RECORDS } from '../rhythm/records';
import { BOOKS } from '../unesp/content';
import { canServeTable, serveTable } from './meals';
import { showableRecords } from './records';
import {
  ReactionMemory,
  completeDiscovery,
  fillLine,
  discoveryEvent,
  finishDiscovery,
  isDiscovered,
  openAt,
  pickAt,
  type DiscoveryDefinition,
} from './model';
import { recordShowDiscoveries } from './theatre';
import { catById } from '../cats/definitions';
import { registerCat, unlockKnowledge } from '../catedex/model';
import { completeEvent } from '../state/actions';
import { CONNECTIONS, NODES, RECOGNIZED_RECORD_EVENTS } from '../cartography/content';
import { HYPOTHESES, INTERPRETATIONS } from '../cartography/hypothesisContent';
import {
  hypothesisById,
  hypothesisCandidates,
  interpretation,
  isHypothesisAvailable,
  isSpecificInterpretation,
  pendingHypothesis,
} from '../cartography/hypotheses';
import { activate, discoveredNodes, unlocked } from '../cartography/model';
import type { NodeUnlock } from '../cartography/content';
import { addAuthored } from '../cartography/hypotheses';

const at = '2026-12-17T20:00:00.000Z';

function save(): SaveData {
  return emptySave(new Date(at));
}

function withCard(d: SaveData): SaveData {
  d.inventory.items.push('carta_desconfianca');
  return d;
}

const armand = TRIAL_ROUNDS.find((r) => r.id === BLUFF_ROUND);
if (!armand) throw new Error('no Armand round');

/** Plays the four rounds, presenting the right answer where `found` has it. */
function trialWith(found: readonly EvidenceId[], bluff: boolean): Trial {
  const t = new Trial(found);
  for (const round of TRIAL_ROUNDS) {
    if (bluff) t.recognizeBluff(round);
    t.present(round, found.includes(round.answer) ? round.answer : null);
  }
  return t;
}

function finishedShow(d: SaveData, ending: 'tragedia' | 'rebeliao' | 'meu_nome', bluff: boolean) {
  const t = trialWith([], bluff);
  const record = t.record(ending);
  finishShow(d, record, at);
  recordShowDiscoveries(d, record, at);
}

describe('conditions', () => {
  it('read each system where it lives, and nothing else', () => {
    const d = save();
    expect(holds(d, { item: 'carta_desconfianca' })).toBe(false);
    withCard(d);
    expect(holds(d, { item: 'carta_desconfianca' })).toBe(true);

    expect(holds(d, { title: 'dish_warrior' })).toBe(false);
    d.achievements.dish_warrior = at;
    expect(holds(d, { title: 'dish_warrior' })).toBe(true);
    expect(holds(d, { wearing: 'dish_warrior' })).toBe(true);
    d.player.title = 'none';
    expect(holds(d, { wearing: 'dish_warrior' })).toBe(false);

    d.player.outfit = 'finn';
    expect(holds(d, { trait: 'vampire' })).toBe(false);
    // The scene's outfit wins (the theatre's Louis costume is never saved).
    expect(holds(d, { trait: 'vampire' }, { outfit: 'louis' })).toBe(true);
    expect(holds(d, { outfit: 'louis' }, { outfit: 'louis' })).toBe(true);
    d.player.outfit = 'russian';
    expect(holds(d, { trait: 'vampire' })).toBe(true);

    expect(holds(d, { theatreEnding: 'any' })).toBe(false);
    d.theatre.completions = 1;
    d.theatre.endings.meu_nome = at;
    expect(holds(d, { theatreEnding: 'any' })).toBe(true);
    expect(holds(d, { theatreEnding: 'meu_nome' })).toBe(true);
    expect(holds(d, { theatreEnding: 'rebeliao' })).toBe(false);

    expect(holds(d, { cat: 'sirius' })).toBe(false);
    d.catedex.cats.sirius = {
      at,
      order: 1,
      source: 'interact',
      knowledge: ['appearance'],
      notified: true,
      viewed: false,
    };
    expect(holds(d, { cat: 'sirius' })).toBe(true);
    expect(holds(d, { cat: 'sirius', knows: 'appearance' })).toBe(true);
    expect(holds(d, { cat: 'sirius', knows: 'hideout' })).toBe(false);

    expect(holds(d, { not: { item: 'carta_desconfianca' } })).toBe(false);
    expect(holds(d, { any: [{ record: 'cabaret' }, { item: 'carta_desconfianca' }] })).toBe(true);
    expect(holds(d, { scene: 'uba_taverna' }, { scene: 'uba_taverna' })).toBe(true);
  });
});

describe('the layer', () => {
  const defs: DiscoveryDefinition[] = [
    {
      id: 'low',
      at: 'spot',
      kind: 'contextual',
      when: [],
      priority: 1,
      repeat: 'always',
      lines: [],
    },
    {
      id: 'high',
      at: 'spot',
      kind: 'contextual',
      when: [{ item: 'carta_desconfianca' }],
      priority: 5,
      repeat: 'once',
      lines: [],
    },
    {
      id: 'visit',
      at: 'spot',
      kind: 'contextual',
      when: [],
      priority: 3,
      repeat: 'visit',
      lines: [],
    },
    {
      id: 'cool',
      at: 'spot',
      kind: 'contextual',
      when: [],
      priority: 2,
      repeat: { cooldownMs: 1000 },
      lines: [],
    },
    {
      id: 'elsewhere',
      at: 'other',
      kind: 'contextual',
      when: [],
      priority: 9,
      repeat: 'always',
      lines: [],
    },
  ];

  it('picks the highest priority open at the spot', () => {
    const d = save();
    const mem = new ReactionMemory();
    expect(openAt(defs, d, 'spot', {}, mem, 0).map((x) => x.id)).toEqual(['visit', 'cool', 'low']);
    withCard(d);
    expect(pickAt(defs, d, 'spot', {}, mem, 0)?.id).toBe('high');
  });

  it('once: only after it really finished, and never again (also after a reload)', () => {
    const d = withCard(save());
    const mem = new ReactionMemory();
    // Picked but cancelled half-way: nothing was recorded, it comes back.
    expect(pickAt(defs, d, 'spot', {}, mem, 0)?.id).toBe('high');
    expect(pickAt(defs, d, 'spot', {}, mem, 0)?.id).toBe('high');
    expect(completeDiscovery(d, 'high', at)).toBe(true);
    expect(completeDiscovery(d, 'high', at)).toBe(false);
    const back = parseSave(JSON.parse(JSON.stringify(d)));
    expect(isDiscovered(back, 'high')).toBe(true);
    expect(pickAt(defs, back, 'spot', {}, mem, 0)?.id).toBe('visit');
  });

  it('visit: once per visit; cooldown: again after it', () => {
    const d = save();
    const mem = new ReactionMemory();
    mem.note('visit', 0);
    expect(pickAt(defs, d, 'spot', {}, mem, 0)?.id).toBe('cool');
    mem.note('cool', 0);
    expect(pickAt(defs, d, 'spot', {}, mem, 500)?.id).toBe('low');
    expect(pickAt(defs, d, 'spot', {}, mem, 1000)?.id).toBe('cool');
    mem.leave();
    expect(pickAt(defs, d, 'spot', {}, mem, 0)?.id).toBe('visit');
  });

  it('an older save, with no discoveries at all, loads and has none', () => {
    const old = JSON.parse(JSON.stringify(save())) as Record<string, unknown>;
    old.narrative = { completed: { prologo: at } };
    const d = parseSave(old);
    expect(DISCOVERIES.some((def) => isDiscovered(d, def.id))).toBe(false);
  });
});

describe('the definitions', () => {
  it('have stable, valid, unique ids and real spots', () => {
    const ids = DISCOVERIES.map((x) => x.id);
    expect(new Set(ids).size).toBe(ids.length);
    const spots = new Set<string>(Object.values(SPOTS));
    for (const def of DISCOVERIES) {
      expect(discoveryEvent(def.id)).toMatch(/^[a-z0-9_]{1,64}$/);
      expect(spots.has(def.at), def.id).toBe(true);
      expect(def.lines.length, def.id).toBeGreaterThan(0);
    }
  });

  it('never depend on themselves in a circle', () => {
    const byEvent = new Map(DISCOVERIES.map((x) => [discoveryEvent(x.id), x.id]));
    const needs = new Map(
      DISCOVERIES.map((x) => [
        x.id,
        eventsRead(x.when).flatMap((e) => (byEvent.has(e) ? [byEvent.get(e) as string] : [])),
      ]),
    );
    const visiting = new Set<string>();
    const done = new Set<string>();
    const visit = (id: string): void => {
      if (done.has(id)) return;
      expect(visiting.has(id), `cycle through ${id}`).toBe(false);
      visiting.add(id);
      for (const n of needs.get(id) ?? []) visit(n);
      visiting.delete(id);
      done.add(id);
    };
    for (const def of DISCOVERIES) visit(def.id);
  });

  it('the main story never waits for one', () => {
    expect(JSON.stringify(CHAPTERS)).not.toContain('descoberta_');
  });

  it('the pixel font can draw every line', () => {
    const xml = readFileSync('public/assets/games/fonts/bmo-pixel.xml', 'utf8');
    const glyphs = new Set([...xml.matchAll(/char id="(\d+)"/g)].map((m) => Number(m[1])));
    const texts = [
      ...DISCOVERIES.flatMap((x) => [
        x.label ?? '',
        ...[...x.lines, ...(x.reply?.then ?? [])].map((l) =>
          fillLine(l.text, { disco: 'Cabaret' }),
        ),
        ...(x.reply?.options ?? []),
      ]),
      ...RECORDS.map((r) => RECORD_SHOW.luis(r.title)),
      ...Object.values(UBA_MEAL).flatMap((v) =>
        typeof v === 'string'
          ? [v]
          : typeof v === 'function'
            ? [v('Ceviche')]
            : Array.isArray(v)
              ? v
              : Object.values(v as Record<string, string>),
      ),
      ...BOOKS.flatMap((b) => [b.title, b.text]),
      ...Object.values(BLUFF).flatMap((beats) =>
        beats.flatMap((b) => ('text' in b && b.text ? [b.text] : [])),
      ),
    ];
    for (const s of texts) {
      for (const ch of s) expect(glyphs.has(ch.codePointAt(0) ?? 0), `${ch} in "${s}"`).toBe(true);
    }
  });
});

describe('Cadeia A: the Carta da Desconfiança in the theatre', () => {
  it('opens the question in round 2 only with the Carta, which is never used up', () => {
    const d = save();
    expect(pickAt(DISCOVERIES, d, SPOTS.theatreArmand)).toBeNull();
    withCard(d);
    expect(pickAt(DISCOVERIES, d, SPOTS.theatreArmand)?.id).toBe(BLUFF_ID);
    expect(pickAt(DISCOVERIES, d, SPOTS.theatreArmand)?.id).toBe(BLUFF_ID);
    expect(d.inventory.items).toContain('carta_desconfianca');
  });

  it('is asked once per trial, only in its round, and is not a contradiction', () => {
    const t = new Trial(['lista_producao']);
    const first = TRIAL_ROUNDS[0];
    if (!first) throw new Error('no rounds');
    expect(t.recognizeBluff(first)).toBe(false);
    expect(t.recognizeBluff(armand)).toBe(true);
    expect(t.recognizeBluff(armand)).toBe(false);
    expect(t.bluffRecognized).toBe(true);
    expect(t.support).toBe(0);
    expect(t.present(armand, 'lista_producao')).toBe('correct');
    expect(t.support).toBe(1);
  });

  it('changes no ending: the same choices lead to the same place, with or without it', () => {
    const sets: EvidenceId[][] = [
      [],
      ['roteiro', 'lista_producao', 'chave_emergencia'],
      ['roteiro', 'carta_madeleine', 'instrucoes_plateia', 'chave_emergencia'],
      ['retrato_louis', 'pagina_rasgada'],
    ];
    for (const found of sets) {
      const plain = trialWith(found, false);
      const bluffed = trialWith(found, true);
      expect(bluffed.support).toBe(plain.support);
      expect(bluffed.defense()).toBe(plain.defense());
      for (const helped of [true, false]) {
        expect(endingFor(bluffed, 'defend', helped)).toBe(endingFor(plain, 'defend', helped));
        expect(endingFor(bluffed, 'accept', helped)).toBe(endingFor(plain, 'accept', helped));
      }
    }
  });

  it('is remembered only when the show ends, and once', () => {
    const d = withCard(save());
    // A show left half-way: the trial existed in memory only, nothing is saved.
    trialWith([], true);
    expect(isDiscovered(d, BLUFF_ID)).toBe(false);
    finishedShow(d, 'tragedia', true);
    expect(isDiscovered(d, BLUFF_ID)).toBe(true);
    const first = d.narrative.completed[discoveryEvent(BLUFF_ID)];
    finishedShow(d, 'meu_nome', true);
    expect(d.narrative.completed[discoveryEvent(BLUFF_ID)]).toBe(first);
  });

  it('Lestat remembers it: at the table (once) and under the lights (once)', () => {
    const d = withCard(save());
    const ctx = { scene: 'uba_taverna', outfit: 'russian' as const };
    expect(pickAt(DISCOVERIES, d, SPOTS.impostorLestat, ctx)).toBeNull();
    expect(pickAt(DISCOVERIES, d, SPOTS.ubaLestat, ctx)).toBeNull();

    finishedShow(d, 'tragedia', true);
    expect(pickAt(DISCOVERIES, d, SPOTS.impostorLestat, ctx)?.id).toBe('impostor_lestat_blefe');
    expect(pickAt(DISCOVERIES, d, SPOTS.ubaLestat, ctx)?.id).toBe('uba_lestat_blefe');
    completeDiscovery(d, 'impostor_lestat_blefe', at);
    completeDiscovery(d, 'uba_lestat_blefe', at);
    // Then nothing more after the show: his usual lines again.
    expect(pickAt(DISCOVERIES, d, SPOTS.impostorLestat, ctx)).toBeNull();
    expect(pickAt(DISCOVERIES, d, SPOTS.ubaLestat, ctx)).toBeNull();
  });

  it('without the Carta, the show still has its own word at the table, by ending', () => {
    const ctx = { scene: 'uba_taverna', outfit: 'russian' as const };
    const tragedy = save();
    finishedShow(tragedy, 'tragedia', false);
    expect(pickAt(DISCOVERIES, tragedy, SPOTS.impostorLestat, ctx)?.id).toBe(
      'impostor_lestat_pos_teatro',
    );
    const myName = save();
    finishedShow(myName, 'meu_nome', false);
    expect(pickAt(DISCOVERIES, myName, SPOTS.impostorLestat, ctx)?.id).toBe(
      'impostor_lestat_meu_nome',
    );
    completeDiscovery(myName, 'impostor_lestat_meu_nome', at);
    // The general one does not repeat what he just said.
    expect(pickAt(DISCOVERIES, myName, SPOTS.impostorLestat, ctx)).toBeNull();
  });

  it('in the Louis outfit, Lestat has a word once per visit', () => {
    const d = save();
    const mem = new ReactionMemory();
    const ctx = { scene: 'uba_taverna', outfit: 'louis' as const };
    expect(pickAt(DISCOVERIES, d, SPOTS.impostorLestat, ctx, mem, 0)?.id).toBe(
      'impostor_lestat_louis',
    );
    mem.note('impostor_lestat_louis', 0);
    expect(pickAt(DISCOVERIES, d, SPOTS.impostorLestat, ctx, mem, 0)).toBeNull();
    mem.leave();
    expect(pickAt(DISCOVERIES, d, SPOTS.impostorLestat, ctx, mem, 0)?.id).toBe(
      'impostor_lestat_louis',
    );
    // Not in the Russian vampire outfit.
    expect(pickAt(DISCOVERIES, d, SPOTS.impostorLestat, { outfit: 'russian' }, mem, 0)).toBeNull();
  });
});

describe('Milestone 2: titles and outfits recognized by the world', () => {
  const uba = (npc?: string) => ({ scene: 'uba_taverna', outfit: 'finn' as const, npc });

  it('UBA patrons know the Impostor title Luís wears, once per visit', () => {
    const d = save();
    const mem = new ReactionMemory();
    expect(pickAt(DISCOVERIES, d, SPOTS.ubaPatron, uba('philosopher'), mem, 0)).toBeNull();
    d.achievements.guerreiro_moral_duvidosa = at;
    expect(pickAt(DISCOVERIES, d, SPOTS.ubaPatron, uba('philosopher'), mem, 0)?.id).toBe(
      'uba_titulo_moral_duvidosa',
    );
    mem.note('uba_titulo_moral_duvidosa', 0);
    // Another patron in the same visit: their usual first talk.
    expect(pickAt(DISCOVERIES, d, SPOTS.ubaPatron, uba('psychologist'), mem, 0)).toBeNull();
    // Earned but taken off: nobody recognizes him.
    mem.leave();
    d.player.title = 'none';
    expect(pickAt(DISCOVERIES, d, SPOTS.ubaPatron, uba('philosopher'), mem, 0)).toBeNull();
    // The higher tier of the same track rises on its own.
    d.player.title = 'guerreiro_moral_duvidosa';
    d.achievements.mestre_mentira_honesta = at;
    expect(pickAt(DISCOVERIES, d, SPOTS.ubaPatron, uba('philosopher'), mem, 0)?.id).toBe(
      'uba_titulo_mentira_honesta',
    );
  });

  it('the vampire fan heard about the theatre, once, and only the fan', () => {
    const d = save();
    finishedShow(d, 'tragedia', false);
    expect(pickAt(DISCOVERIES, d, SPOTS.ubaPatron, uba('philosopher'))).toBeNull();
    expect(pickAt(DISCOVERIES, d, SPOTS.ubaPatron, uba('vampire_fan'))?.id).toBe('uba_fa_teatro');
    completeDiscovery(d, 'uba_fa_teatro', at);
    expect(pickAt(DISCOVERIES, d, SPOTS.ubaPatron, uba('vampire_fan'))).toBeNull();
  });

  it('Lestat: the trial first, then his three-titles line, then the worn title (each once)', () => {
    const d = withCard(save());
    const ctx = { scene: 'uba_taverna', outfit: 'russian' as const };
    expect(pickAt(DISCOVERIES, d, SPOTS.ubaLestat, ctx)).toBeNull();
    for (const t of ['cacador_de_lich', 'guerreiro_moral_duvidosa', 'meu_nome_e_luis'] as const)
      d.achievements[t] = at;
    d.player.title = 'cacador_de_lich';
    finishedShow(d, 'meu_nome', true);
    expect(pickAt(DISCOVERIES, d, SPOTS.ubaLestat, ctx)?.id).toBe('uba_lestat_blefe');
    completeDiscovery(d, 'uba_lestat_blefe', at);
    expect(pickAt(DISCOVERIES, d, SPOTS.ubaLestat, ctx)?.id).toBe('uba_lestat_titulos');
    completeDiscovery(d, 'uba_lestat_titulos', at);
    expect(pickAt(DISCOVERIES, d, SPOTS.ubaLestat, ctx)?.id).toBe(
      'uba_lestat_titulo_cacador_de_lich',
    );
    completeDiscovery(d, 'uba_lestat_titulo_cacador_de_lich', at);
    expect(pickAt(DISCOVERIES, d, SPOTS.ubaLestat, ctx)).toBeNull();
    // Another title worn: his word on that one.
    d.player.title = 'meu_nome_e_luis';
    expect(pickAt(DISCOVERIES, d, SPOTS.ubaLestat, ctx)?.id).toBe(
      'uba_lestat_titulo_meu_nome_e_luis',
    );
  });

  it('the chef: his rival (a cooldown), the warrior outfit (once)', () => {
    const d = save();
    const mem = new ReactionMemory();
    const peru = { scene: 'peruvian_restaurant', outfit: 'finn' as const };
    expect(pickAt(DISCOVERIES, d, SPOTS.peruChef, peru, mem, 0)?.id).toBe('chef_espada');
    completeDiscovery(d, 'chef_espada', at);
    expect(pickAt(DISCOVERIES, d, SPOTS.peruChef, peru, mem, 0)).toBeNull();
    d.achievements.chef_de_lima = at;
    expect(pickAt(DISCOVERIES, d, SPOTS.peruChef, peru, mem, 0)?.id).toBe('chef_concorrente');
    mem.note('chef_concorrente', 0);
    expect(pickAt(DISCOVERIES, d, SPOTS.peruChef, peru, mem, 60_000)).toBeNull();
    expect(pickAt(DISCOVERIES, d, SPOTS.peruChef, peru, mem, 31 * 60_000)?.id).toBe(
      'chef_concorrente',
    );
  });

  it('the librarian and the cats notice a vampire, not anyone else', () => {
    const d = save();
    const lib = (outfit: 'finn' | 'russian' | 'louis') => ({ scene: 'unesp_library', outfit });
    expect(pickAt(DISCOVERIES, d, SPOTS.libraryLibrarian, lib('finn'))).toBeNull();
    expect(pickAt(DISCOVERIES, d, SPOTS.libraryLibrarian, lib('russian'))?.id).toBe(
      'bibliotecaria_vampiro',
    );
    expect(pickAt(DISCOVERIES, d, SPOTS.catObserve, lib('louis'))?.id).toBe('gato_seres_noturnos');
    expect(pickAt(DISCOVERIES, d, SPOTS.catObserve, lib('finn'))).toBeNull();
  });

  it('every worn-title line of Lestat is a definition, and the main story never waits for it', () => {
    for (const title of Object.keys(LESTAT.aboutTitle))
      expect(DISCOVERIES.some((x) => x.id === `uba_lestat_titulo_${title}`)).toBe(true);
  });
});

describe('Milestone 2: Babi notices (companion hooks with shared conditions)', () => {
  const ctx = (over: Partial<DialogueContext> = {}): DialogueContext => ({
    scene: 'overworld',
    location: null,
    outfit: 'finn',
    near: null,
    activity: null,
    catsPresent: [],
    ...over,
  });
  const none = new Map<string, number>();

  it('"E aí, como foi?" after a later show, with an answer that fits its ending, once', () => {
    const d = save();
    finishedShow(d, 'tragedia', false);
    // The first show has its own lines ("Onde você estava?").
    expect(pickHook(d, 'babi', ctx(), 0, none)).toBeNull();
    finishedShow(d, 'rebeliao', false);
    const hook = pickHook(d, 'babi', ctx(), 0, none);
    expect(hook?.id).toBe('teatro_como_foi_rebeliao');
    expect(hook?.reply?.options).toContain(
      'Ajudei duas vampiras a fugir pela saída de emergência.',
    );
    expect(hook?.reply?.options).not.toContain('Acho que agora me chamo Louis.');
    // Answered: remembered, never again for this ending.
    if (hook) markHookSaid(d, 'babi', hook);
    expect(pickHook(d, 'babi', ctx(), 0, none)?.id).not.toBe('teatro_como_foi_rebeliao');
  });

  it('a record found, a forbidden book: once each, not before', () => {
    const d = save();
    expect(pickHook(d, 'babi', ctx(), 0, none)).toBeNull();
    d.rhythm.records.collected.noites_na_uba = at;
    expect(pickHook(d, 'babi', ctx(), 0, none)?.id).toBe('disco_noites_uba');
    const rec = pickHook(d, 'babi', ctx(), 0, none);
    if (rec) markHookSaid(d, 'babi', rec);
    d.library.booksRead.push('imortalidade');
    expect(pickHook(d, 'babi', ctx(), 0, none)?.id).toBe('conhecimentos_proibidos');
  });

  it('any vampire outfit gets her vampire lines (the Louis outfit too)', () => {
    const d = save();
    expect(pickHook(d, 'babi', ctx({ outfit: 'louis' }), 0, none)?.id).toBe('vampire_outfit');
    expect(pickHook(d, 'babi', ctx({ outfit: 'russian' }), 0, none)?.id).toBe('vampire_outfit');
    expect(pickHook(d, 'babi', ctx({ outfit: 'finn' }), 0, none)).toBeNull();
  });

  it('the pixel font draws the new lines', () => {
    const xml = readFileSync('public/assets/games/fonts/bmo-pixel.xml', 'utf8');
    const glyphs = new Set([...xml.matchAll(/char id="(\d+)"/g)].map((m) => Number(m[1])));
    const texts = DIALOGUE_HOOKS.flatMap((h) => [
      ...h.lines,
      ...(h.reply?.options ?? []),
      ...(h.reply?.then ?? []),
    ]).map((l) => (typeof l === 'string' ? l : l.text));
    for (const s of [...texts, ...Object.values(LESTAT.aboutTitle)]) {
      for (const ch of s ?? '')
        expect(glyphs.has(ch.codePointAt(0) ?? 0), `${ch} in "${s}"`).toBe(true);
    }
  });
});

describe('Milestone 3: records, recipes and books', () => {
  const show = (d: SaveData, npc: string, record: string) =>
    pickAt(DISCOVERIES, d, SPOTS.showRecord, { npc, record });

  it('only records of the collection can be shown, never the home recording', () => {
    const d = save();
    const ids = showableRecords(d).map((r) => r.id);
    expect(ids).toContain('cabaret');
    expect(ids).not.toContain('gravacoes_do_luis');
    expect(ids.some((id) => id.startsWith('sleeve_'))).toBe(false);
    d.memories.shower_song = { at, order: 1, notified: true, viewed: true };
    expect(showableRecords(d).map((r) => r.id)).not.toContain('gravacoes_do_luis');
  });

  it('every listener reacts to any record; a special reaction is once, then the usual one', () => {
    const d = save();
    for (const npc of RECORD_LISTENERS) {
      for (const r of showableRecords(d))
        expect(show(d, npc, r.id), `${npc} ${r.id}`).not.toBeNull();
    }
    expect(show(d, 'lestat', 'cabaret')?.id).toBe('disco_lestat_cabaret');
    completeDiscovery(d, 'disco_lestat_cabaret', at);
    expect(show(d, 'lestat', 'cabaret')?.id).toBe('disco_lestat');
    expect(show(d, 'lestat', 'lover_you_shouldve_come_over')?.id).toBe('disco_lestat');
    // Showing it uses nothing up.
    expect(showableRecords(d).map((r) => r.id)).toContain('cabaret');
  });

  it('Cadeia C: the musician names Lestat, who then says more about Cabaret (no repeats)', () => {
    const d = save();
    expect(show(d, 'musician', 'cabaret')?.id).toBe('disco_musico_cabaret');
    completeDiscovery(d, 'disco_musico_cabaret', at);
    // His own Cabaret line first, then the new one, then his usual line.
    expect(show(d, 'lestat', 'cabaret')?.id).toBe('disco_lestat_cabaret');
    completeDiscovery(d, 'disco_lestat_cabaret', at);
    expect(show(d, 'lestat', 'cabaret')?.id).toBe('disco_lestat_cabaret_musico');
    completeDiscovery(d, 'disco_lestat_cabaret_musico', at);
    expect(show(d, 'lestat', 'cabaret')?.id).toBe('disco_lestat');
  });

  it('fills the record title in the usual lines', () => {
    const generic = DISCOVERIES.find((x) => x.id === 'disco_artista');
    expect(fillLine(generic?.lines[0]?.text ?? '', { disco: 'Lithium' })).toBe(
      'Lithium. Só a capa já vale o disco.',
    );
    expect(fillLine('{nada} fica', {})).toBe('{nada} fica');
  });

  it('Cadeia B: the chef hears of the carbonara only once it was cooked; he asks, Luís answers', () => {
    const d = save();
    expect(pickAt(DISCOVERIES, d, SPOTS.peruChefTalk)).toBeNull();
    d.restaurant.recipes.carbonara = {
      discovered: true,
      pageRecovered: true,
      learned: true,
      timesCooked: 0,
      bestResult: null,
    };
    expect(pickAt(DISCOVERIES, d, SPOTS.peruChefTalk)).toBeNull();
    const recipe = d.restaurant.recipes.carbonara;
    if (recipe) recipe.timesCooked = 1;
    const def = pickAt(DISCOVERIES, d, SPOTS.peruChefTalk);
    expect(def?.id).toBe('chef_carbonara');
    expect(def?.reply?.options).toEqual([
      'Tecnicamente, em Bauru.',
      'É uma longa história.',
      'Sou um guerreiro de muitos talentos.',
    ]);
  });

  it('a meal at the UBA table is used up only when served, and the first time is remembered', () => {
    const d = save();
    expect(canServeTable(d, 2)).toBe(false);
    d.inventory.stacks.meal_ceviche = 1;
    expect(canServeTable(d, 0)).toBe(false);
    expect(canServeTable(d, 2)).toBe(true);
    // Opening the menu and leaving it touches nothing.
    expect(d.inventory.stacks.meal_ceviche).toBe(1);
    expect(serveTable(d, 'meal_ceviche', at)).toBe(true);
    expect(d.inventory.stacks.meal_ceviche ?? 0).toBe(0);
    expect(d.narrative.completed[UBA_MEAL_EVENT]).toBe(at);
    expect(serveTable(d, 'meal_ceviche', at)).toBe(false);
    expect(d.narrative.completed[UBA_MEAL_EVENT]).toBe(at);
  });

  it('books: the mirror, the UBA students, Goethe in paper and in stone', () => {
    const d = save();
    const ctx = (npc?: string) => ({ scene: 'x', npc });
    expect(pickAt(DISCOVERIES, d, SPOTS.theatreMirror)).toBeNull();
    expect(pickAt(DISCOVERIES, d, SPOTS.goethe)).toBeNull();
    d.library.booksRead.push('filosofia_vampiros', 'entender_gatos', 'goethe_italia');
    expect(pickAt(DISCOVERIES, d, SPOTS.theatreMirror)?.id).toBe('espelho_sem_reflexo');
    expect(pickAt(DISCOVERIES, d, SPOTS.goethe)?.id).toBe('goethe_de_papel');
    expect(pickAt(DISCOVERIES, d, SPOTS.ubaPatron, ctx('philosopher'))?.id).toBe(
      'uba_filosofo_livro',
    );
    expect(pickAt(DISCOVERIES, d, SPOTS.ubaPatron, ctx('psychologist'))?.id).toBe(
      'uba_psicologa_gatos',
    );
    expect(pickAt(DISCOVERIES, d, SPOTS.ubaPatron, ctx('engineer'))).toBeNull();
    // The Goethe book sits on a real shelf.
    expect(BOOKS.some((b) => b.id === 'goethe_italia')).toBe(true);
  });

  it('Babi: "Você leu isso?" after the book about warriors and princesses, with an answer', () => {
    const d = save();
    const c: DialogueContext = {
      scene: 'overworld',
      location: null,
      outfit: 'finn',
      near: null,
      activity: null,
      catsPresent: [],
    };
    d.library.booksRead.push('guerreiros_princesas');
    const hook = pickHook(d, 'babi', c, 0, new Map());
    expect(hook?.id).toBe('embasamento_teorico');
    expect(hook?.reply?.options).toHaveLength(3);
  });
});

describe('Milestone 4: the Catedex and the places that changed', () => {
  const def = (id: string): DiscoveryDefinition => {
    const found = DISCOVERIES.find((x) => x.id === id);
    if (!found) throw new Error(id);
    return found;
  };
  const withCat = (d: SaveData, cat: string, ...knows: string[]): SaveData => {
    registerCat(d, cat, 'test', new Date(at));
    for (const k of knows) unlockKnowledge(d, cat, k);
    return d;
  };

  it('every Catedex entry a discovery opens is a scripted entry of that cat', () => {
    for (const x of DISCOVERIES.filter((y) => y.catedex)) {
      const c = x.catedex as { cat: string; knowledge: string };
      const entry = catById(c.cat)?.knowledge.find((k) => k.id === c.knowledge);
      expect(entry?.unlock.kind, x.id).toBe('scripted');
      expect(x.repeat, x.id).toBe('once');
    }
  });

  it('Cadeia D: Sirius at the bookshelf → BMO notices → the hideout, in the Catedex', () => {
    const d = save();
    const sirius = { npc: 'sirius', near: 'bookshelf' };
    // Not before Luís played with him (his playful side), not for another cat, not elsewhere.
    withCat(d, 'sirius');
    expect(pickAt(DISCOVERIES, d, SPOTS.catObserve, sirius)).toBeNull();
    unlockKnowledge(d, 'sirius', 'sirius_playful');
    expect(pickAt(DISCOVERIES, d, SPOTS.catObserve, { ...sirius, npc: 'tocheco' })).toBeNull();
    expect(pickAt(DISCOVERIES, d, SPOTS.catObserve, { npc: 'sirius', near: 'sofa' })).toBeNull();
    expect(pickAt(DISCOVERIES, d, SPOTS.babiBookshelf)).toBeNull();
    const hint = pickAt(DISCOVERIES, d, SPOTS.catObserve, sirius);
    expect(hint?.id).toBe('sirius_estante_pista');
    // Seen resting by the bookshelf before: the hint comes anywhere.
    unlockKnowledge(d, 'sirius', 'sirius_rests_bookshelf');
    expect(pickAt(DISCOVERIES, d, SPOTS.catObserve, { npc: 'sirius' })?.id).toBe(
      'sirius_estante_pista',
    );
    finishDiscovery(d, def('sirius_estante_pista'), at);
    expect(pickAt(DISCOVERIES, d, SPOTS.catObserve, sirius)).toBeNull();
    const shelf = pickAt(DISCOVERIES, d, SPOTS.babiBookshelf);
    expect(shelf?.id).toBe('sirius_esconderijo');
    expect(shelf?.label).toBe('Olhar embaixo da estante');
    expect(finishDiscovery(d, def('sirius_esconderijo'), at)).toEqual(['sirius_hideout']);
    expect(d.catedex.cats.sirius?.knowledge).toContain('sirius_hideout');
    expect(pickAt(DISCOVERIES, d, SPOTS.babiBookshelf)).toBeNull();
    // Again: nothing new (the Catedex is not unlocked twice).
    expect(finishDiscovery(d, def('sirius_esconderijo'), at)).toEqual([]);
  });

  it('a Catedex discovery needs the cat registered (it never registers one)', () => {
    const d = save();
    expect(finishDiscovery(d, def('virgilio_fica'), at)).toEqual([]);
    expect(d.catedex.cats.virgilio).toBeUndefined();
  });

  it('Virgílio stays once he is won over; only Virgílio', () => {
    const d = withCat(save(), 'virgilio');
    expect(pickAt(DISCOVERIES, d, SPOTS.catPet, { npc: 'virgilio' })).toBeNull();
    unlockKnowledge(d, 'virgilio', 'virgilio_won_over');
    expect(pickAt(DISCOVERIES, d, SPOTS.catPet, { npc: 'tocheco' })).toBeNull();
    expect(pickAt(DISCOVERIES, d, SPOTS.catPet, { npc: 'virgilio' })?.id).toBe('virgilio_fica');
    expect(finishDiscovery(d, def('virgilio_fica'), at)).toEqual(['virgilio_stays']);
    expect(pickAt(DISCOVERIES, d, SPOTS.catPet, { npc: 'virgilio' })).toBeNull();
  });

  it("Tocheco's corner: an option once he was seen resting there; first time, then always", () => {
    const d = withCat(save(), 'tocheco');
    expect(pickAt(DISCOVERIES, d, SPOTS.luisBalcony)).toBeNull();
    unlockKnowledge(d, 'tocheco', 'tocheco_rests_balcony');
    expect(pickAt(DISCOVERIES, d, SPOTS.luisBalcony)?.id).toBe('tocheco_cantinho');
    expect(finishDiscovery(d, def('tocheco_cantinho'), at)).toEqual(['tocheco_quiet_spot']);
    const again = def('tocheco_cantinho_de_novo');
    expect(pickAt(DISCOVERIES, d, SPOTS.luisBalcony)?.id).toBe(again.id);
    expect(again.label).toBe(def('tocheco_cantinho').label);
    finishDiscovery(d, again, at);
    expect(pickAt(DISCOVERIES, d, SPOTS.luisBalcony)?.id).toBe(again.id);
  });

  it('the date table notices a revisit, not the visit of the date itself', () => {
    const d = save();
    expect(pickAt(DISCOVERIES, d, SPOTS.peruDateTable)).toBeNull();
    completeEvent(d, 'encontro_peruano', '2026-12-17T21:00:00.000Z');
    const sameVisit = { visitStartedAt: '2026-12-17T20:30:00.000Z' };
    const later = { visitStartedAt: '2026-12-18T19:00:00.000Z' };
    expect(pickAt(DISCOVERIES, d, SPOTS.peruDateTable, sameVisit)).toBeNull();
    expect(pickAt(DISCOVERIES, d, SPOTS.peruDateTable, later)?.id).toBe('mesa_de_novo');
    expect(holds(d, { eventBeforeVisit: 'encontro_peruano' })).toBe(true);
    expect(holds(d, { eventBeforeVisit: 'nunca' })).toBe(false);
  });

  it('the poster knows the last ending: once per ending, never before a show', () => {
    const d = save();
    expect(pickAt(DISCOVERIES, d, SPOTS.theatreDoor)).toBeNull();
    for (const ending of ['tragedia', 'rebeliao', 'meu_nome'] as const) {
      d.theatre.lastEnding = ending;
      const x = pickAt(DISCOVERIES, d, SPOTS.theatreDoor);
      expect(x?.id).toBe(`cartaz_${ending}`);
      finishDiscovery(d, x as DiscoveryDefinition, at);
      expect(pickAt(DISCOVERIES, d, SPOTS.theatreDoor)).toBeNull();
    }
  });

  it('the dungeon reads differently after the Lich, each object once', () => {
    const d = save();
    for (const npc of ['inscricao_entrada', 'statue', 'banner']) {
      expect(pickAt(DISCOVERIES, d, SPOTS.dungeonObject, { npc })).toBeNull();
    }
    d.dungeon.bossesDefeated.push('lich');
    for (const npc of ['inscricao_entrada', 'statue', 'banner']) {
      const x = pickAt(DISCOVERIES, d, SPOTS.dungeonObject, { npc });
      expect(x, npc).not.toBeNull();
      finishDiscovery(d, x as DiscoveryDefinition, at);
      expect(pickAt(DISCOVERIES, d, SPOTS.dungeonObject, { npc })).toBeNull();
    }
    expect(pickAt(DISCOVERIES, d, SPOTS.dungeonObject, { npc: 'cookbook' })).toBeNull();
  });

  it('an older save without any of it loads and opens nothing new by itself', () => {
    const old = parseSave(JSON.parse(JSON.stringify(save())) as unknown);
    for (const spot of [SPOTS.peruDateTable, SPOTS.theatreDoor, SPOTS.luisBalcony]) {
      expect(pickAt(DISCOVERIES, old, spot)).toBeNull();
    }
  });
});

describe('Milestone 5: the chains on the Cartografia, and organic hints', () => {
  const NEW_NODES = [
    'goethe_de_papel',
    'esconderijo_sirius',
    'blefe_tribunal',
    'musica_reconhecida',
  ];
  const onSheet = (d: SaveData) => new Set(discoveredNodes(d).map((n) => n.id));
  const active = (): SaveData => {
    const d = save();
    activate(d);
    return d;
  };

  it('"Uma música reconhecida" follows every one-time reaction to a shown record', () => {
    const once = DISCOVERIES.filter((x) => x.at === SPOTS.showRecord && x.repeat === 'once').map(
      (x) => discoveryEvent(x.id),
    );
    expect([...RECOGNIZED_RECORD_EVENTS].sort()).toEqual([...once].sort());
  });

  it('a discovery puts its record on the sheet; nothing draws a line to it by itself', () => {
    const d = active();
    for (const id of NEW_NODES) expect(onSheet(d).has(id), id).toBe(false);
    completeDiscovery(d, 'goethe_de_papel', at);
    completeDiscovery(d, 'sirius_esconderijo', at);
    completeDiscovery(d, BLUFF_ID, at);
    completeDiscovery(d, 'disco_fa_rocky', at);
    for (const id of NEW_NODES) expect(onSheet(d).has(id), id).toBe(true);
    // Registered happenings, not hypotheses: only Luís connects them.
    for (const c of CONNECTIONS) {
      expect(NEW_NODES.includes(c.a) || NEW_NODES.includes(c.b), `${c.a}–${c.b}`).toBe(false);
    }
    expect(d.affectionNetwork.connections).toEqual([]);
  });

  it('every new record has a reading with its natural partner; her readings still come first', () => {
    const pairs: [string, string][] = [
      ['goethe_de_papel', 'mem_goethe'],
      ['goethe_de_papel', 'biblioteca'],
      ['esconderijo_sirius', 'sirius'],
      ['esconderijo_sirius', 'golden_park'],
      ['blefe_tribunal', 'theatre'],
      ['blefe_tribunal', 'amigos_uba'],
      ['musica_reconhecida', 'mem_cabaret'],
      ['musica_reconhecida', 'uba'],
      ['carbonara', 'peruano'],
    ];
    for (const [a, b] of pairs) expect(isSpecificInterpretation(b, a), `${a}–${b}`).toBe(true);
    // The owner's first reading is untouched.
    expect(interpretation('um_disco', 'sirius')).toEqual(
      INTERPRETATIONS.find((i) => i.a.includes('um_disco') && i.b.includes('sirius'))?.lines,
    );
    expect(
      NODES.filter((n) => NEW_NODES.includes(n.id)).every((n) => n.link?.kind !== 'memory'),
    ).toBe(true);
  });

  it('Cadeia E ends in a contextual hypothesis, after the first moment, one at a time', () => {
    const h = hypothesisById('o_homem_de_pedra');
    if (!h) throw new Error('no o_homem_de_pedra');
    expect(HYPOTHESES.at(-1)).toBe(h);
    const d = active();
    d.exploration.locations.villa_borghese = { at, order: 2, revealed: true };
    d.exploration.locations.unesp_library = { at, order: 3, revealed: true };
    completeDiscovery(d, 'goethe_de_papel', at);
    // Not before Hipótese I: it never opens free drawing first.
    expect(unlocked(d, h.availableWhen)).toBe(false);
    expect(isHypothesisAvailable(d, h)).toBe(false);
    completeEvent(d, 'hipotese_coisas_que_nao_combinam', at);
    expect(hypothesisCandidates(d, h)).toEqual(['goethe_de_papel', 'villa_borghese', 'biblioteca']);
    expect(isHypothesisAvailable(d, h)).toBe(true);
    expect(pendingHypothesis(d)?.id).toBe(h.id);
    // Without the discovery, never.
    const other = active();
    completeEvent(other, 'hipotese_coisas_que_nao_combinam', at);
    expect(isHypothesisAvailable(other, h)).toBe(false);
  });

  it('hints: once each, where they help, gone once the thing was found', () => {
    const d = save();
    const uba = { scene: 'uba_taverna' };
    expect(pickAt(DISCOVERIES, d, SPOTS.arrival, uba)).toBeNull();
    d.rhythm.records.collected.cabaret = at;
    expect(pickAt(DISCOVERIES, d, SPOTS.arrival, uba)?.id).toBe('pista_disco_uba');
    expect(pickAt(DISCOVERIES, d, SPOTS.arrival, { scene: 'overworld' })).toBeNull();
    completeDiscovery(d, 'disco_lestat_cabaret', at);
    expect(pickAt(DISCOVERIES, d, SPOTS.arrival, uba)).toBeNull();
    // Lestat and the bluff: from the visit after the trial, until he has said it.
    d.inventory.items.push('ingresso_theatre');
    completeDiscovery(d, BLUFF_ID, '2026-12-17T21:00:00.000Z');
    const sameVisit = { ...uba, visitStartedAt: '2026-12-17T20:30:00.000Z' };
    const later = { ...uba, visitStartedAt: '2026-12-18T19:00:00.000Z' };
    expect(pickAt(DISCOVERIES, d, SPOTS.arrival, sameVisit)).toBeNull();
    expect(pickAt(DISCOVERIES, d, SPOTS.arrival, later)?.id).toBe('pista_lestat_blefe');
    completeDiscovery(d, 'uba_lestat_blefe', at);
    expect(pickAt(DISCOVERIES, d, SPOTS.arrival, later)).toBeNull();
    // Goethe: the book read, the Villa known, the statue not seen since.
    const g = save();
    g.library.booksRead.push('goethe_italia');
    expect(pickAt(DISCOVERIES, g, SPOTS.arrival, { scene: 'overworld' })).toBeNull();
    g.exploration.locations.villa_borghese = { at, order: 1, revealed: true };
    expect(pickAt(DISCOVERIES, g, SPOTS.arrival, { scene: 'overworld' })?.id).toBe('pista_goethe');
    completeDiscovery(g, 'goethe_de_papel', at);
    expect(pickAt(DISCOVERIES, g, SPOTS.arrival, { scene: 'overworld' })).toBeNull();
  });
});

describe('Milestone 6: review (dependencies, scenes, frequency, saves, cost)', () => {
  const unlockEvents = (u: NodeUnlock): string[] =>
    u.kind === 'event'
      ? [u.id]
      : u.kind === 'any' || u.kind === 'all'
        ? u.of.flatMap(unlockEvents)
        : [];

  it('every discovery event something waits for is one a one-time definition records', () => {
    const recorded = new Set(
      DISCOVERIES.filter((x) => x.repeat === 'once').map((x) => discoveryEvent(x.id)),
    );
    recorded.add(UBA_MEAL_EVENT); // meals.ts records it when a meal is served
    recorded.add(discoveryEvent(BLUFF_ID)); // asked in any trial, recorded when the show ends
    const waited = [
      ...DISCOVERIES.flatMap((x) => eventsRead(x.when)),
      ...DIALOGUE_HOOKS.flatMap((h) => eventsRead(h.when?.requires ?? [])),
      ...NODES.flatMap((n) => unlockEvents(n.unlock)),
      ...HYPOTHESES.flatMap((h) => unlockEvents(h.availableWhen)),
      ...RECOGNIZED_RECORD_EVENTS,
    ].filter((e) => e.startsWith('descoberta_'));
    expect(waited.length).toBeGreaterThan(10);
    for (const e of waited) expect(recorded.has(e), e).toBe(true);
  });

  it('every spot is asked by a scene', () => {
    const dir = 'src/features/games/scenes';
    const src = readdirSync(dir)
      .filter((f) => f.endsWith('.ts'))
      .map((f) => readFileSync(`${dir}/${f}`, 'utf8'))
      .join('\n');
    for (const key of Object.keys(SPOTS)) expect(src.includes(`SPOTS.${key}`), key).toBe(true);
  });

  it('every speaker is one the spot has a name for', () => {
    const base = ['bmo', 'luis', 'lestat'];
    const extra: Partial<Record<string, readonly string[]>> = {
      [SPOTS.theatreArmand]: ['armand', 'narrator'], // the theatre's own cast
      [SPOTS.babiBookshelf]: ['place'],
      [SPOTS.luisBalcony]: ['place'],
      [SPOTS.theatreDoor]: ['place'],
    };
    const withNpc = [
      SPOTS.ubaPatron,
      SPOTS.peruChef,
      SPOTS.peruChefTalk,
      SPOTS.libraryLibrarian,
      SPOTS.showRecord,
      SPOTS.catObserve,
      SPOTS.catPet,
    ] as string[];
    for (const x of DISCOVERIES) {
      const ok = [...base, ...(extra[x.at] ?? []), ...(withNpc.includes(x.at) ? ['npc'] : [])];
      for (const l of [...x.lines, ...(x.reply?.then ?? [])]) {
        expect(ok.includes(l.who), `${x.id}: ${l.who}`).toBe(true);
      }
    }
  });

  it('frequency: repeats only where Luís asks, greetings at most every half hour, hints once', () => {
    const chosen = [SPOTS.theatreArmand, SPOTS.showRecord, SPOTS.luisBalcony] as string[];
    for (const x of DISCOVERIES) {
      if (x.repeat === 'always') expect(chosen.includes(x.at), x.id).toBe(true);
      if (typeof x.repeat === 'object') {
        expect(x.repeat.cooldownMs, x.id).toBeGreaterThanOrEqual(30 * 60 * 1000);
      }
      if (x.at === SPOTS.arrival) expect(x.repeat, x.id).toBe('once');
      if (x.catedex) expect(x.repeat, x.id).toBe('once');
    }
  });

  it('a save with all of it goes through a reload unchanged', () => {
    const d = save();
    activate(d);
    registerCat(d, 'sirius', 'test', new Date(at));
    const hideout = DISCOVERIES.find((x) => x.id === 'sirius_esconderijo');
    if (!hideout) throw new Error('no hideout');
    for (const x of DISCOVERIES.filter((y) => y.repeat === 'once')) completeDiscovery(d, x.id, at);
    finishDiscovery(d, hideout, at);
    expect(addAuthored(d, 'esconderijo_sirius', 'sirius')).toBe(true);
    const back = parseSave(JSON.parse(JSON.stringify(d)) as unknown);
    expect(back.narrative.completed).toEqual(d.narrative.completed);
    expect(back.catedex.cats.sirius?.knowledge).toContain('sirius_hideout');
    expect(back.affectionNetwork.connections).toEqual(d.affectionNetwork.connections);
    for (const x of DISCOVERIES.filter((y) => y.repeat === 'once')) {
      expect(isDiscovered(back, x.id), x.id).toBe(true);
    }
  });

  it('is cheap: thousands of picks take a few milliseconds (it never runs per frame)', () => {
    const d = save();
    d.inventory.items.push('carta_desconfianca');
    const spots = Object.values(SPOTS);
    const memory = new ReactionMemory();
    const t0 = performance.now();
    for (let i = 0; i < 5000; i++) {
      pickAt(DISCOVERIES, d, spots[i % spots.length] as string, { npc: 'lestat' }, memory, i);
    }
    const ms = performance.now() - t0;
    // Generous, for slow CI and the Pi: an interaction asks one spot, not thousands.
    expect(ms).toBeLessThan(1000);
  });
});
