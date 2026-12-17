import { describe, expect, it } from 'vitest';
import { emptySave, parseSave } from '../state/save';
import {
  BABI_AFTER,
  END_CARD,
  ENDINGS,
  EVIDENCE,
  EVIDENCE_ORDER,
  IDENTITY,
  INVITATION,
  LOUIS_OUTFIT,
  MIRROR,
  MISSION_TITLE,
  MY_NAME,
  PROPS,
  REBELLION,
  RETURN_LINES,
  REWARD_TEXT,
  SPEAKER_NAMES,
  STAGE,
  TALKS,
  TICKET,
  TRAGEDY,
  TRIAL_OPENING,
  TRIAL_ROUNDS,
  TRIAL_UI,
  HERO_NAMES,
  type EvidenceId,
} from './content';
import {
  SUPPORT_NEEDED,
  Trial,
  collectEvidence,
  endingFor,
  endingsSeen,
  finishShow,
  grantTicket,
  hasTicket,
  hasSeenShow,
  menace,
  parseTheatre,
  startAttempt,
  type TheatreReturn,
} from './model';

const at = '2026-12-17T20:00:00.000Z';
const fromUba: TheatreReturn = {
  scene: 'uba_taverna',
  x: 456,
  y: 460,
  facing: 'left',
  outfit: 'russian',
  accessories: { cap: false, sunglasses: true },
};
const ALL: EvidenceId[] = [...EVIDENCE_ORDER];

/** Plays the four rounds, presenting the right answer where `found` has it. */
function trialWith(found: readonly EvidenceId[]): Trial {
  const t = new Trial(found);
  for (const round of TRIAL_ROUNDS)
    t.present(round, found.includes(round.answer) ? round.answer : null);
  return t;
}

describe('the save', () => {
  it('starts empty and survives a round trip with a visit and endings', () => {
    const d = emptySave(new Date(at));
    expect(d.theatre.completions).toBe(0);
    expect(hasSeenShow(d)).toBe(false);
    startAttempt(d, fromUba, at);
    collectEvidence(d, 'roteiro');
    collectEvidence(d, 'chave_emergencia');
    const back = parseSave(JSON.parse(JSON.stringify(d)));
    expect(back.theatre.attempt?.evidence).toEqual(['roteiro', 'chave_emergencia']);
    expect(back.theatre.returnTo).toEqual(fromUba);
  });

  it('drops broken parts instead of failing', () => {
    const t = parseTheatre({
      endings: { tragedia: at, nope: at, rebeliao: 'yesterday' },
      attempt: { evidence: ['roteiro', 'roteiro', 'bomba'] },
      returnTo: { scene: 'Not An Id', x: 1, y: 2 },
      lastEnding: 'tragedia',
      completions: -4,
    });
    expect(t.endings).toEqual({ tragedia: at });
    expect(t.attempt?.evidence).toEqual(['roteiro']);
    expect(t.returnTo).toBeNull();
    // A save with an ending has completed the show at least once.
    expect(t.completions).toBe(1);
    expect(parseTheatre(undefined)).toEqual(parseTheatre({}));
  });

  it('keeps the case file in story order, without repeats', () => {
    const d = emptySave(new Date(at));
    expect(collectEvidence(d, 'roteiro')).toBe(false); // no visit yet
    startAttempt(d, fromUba, at);
    collectEvidence(d, 'chave_emergencia');
    collectEvidence(d, 'roteiro');
    expect(collectEvidence(d, 'roteiro')).toBe(false);
    expect(d.theatre.attempt?.evidence).toEqual(['roteiro', 'chave_emergencia']);
  });

  it('grows more menacing as the evidence piles up (the note does not count)', () => {
    expect(menace([])).toBe(0);
    expect(menace(['bilhete_lestat'])).toBe(0);
    expect(menace(ALL)).toBe(1);
  });
});

describe('the trial', () => {
  it('only accepts evidence found in this visit', () => {
    const t = new Trial(['roteiro']);
    const [first, second] = TRIAL_ROUNDS;
    if (!first || !second) throw new Error('rounds');
    expect(() => t.present(second, 'lista_producao')).toThrow();
    expect(t.caseFile).toEqual(['roteiro']);
    expect(t.present(first, 'roteiro')).toBe('correct');
  });

  it('records contradictions and decisions, never a score', () => {
    const t = new Trial(ALL);
    const [r1, r2] = TRIAL_ROUNDS;
    if (!r1 || !r2) throw new Error('rounds');
    t.press(r1);
    expect(t.present(r1, 'carta_madeleine')).toBe('wrong');
    expect(t.present(r2, null)).toBe('silent');
    expect(t.contradictions).toEqual([]);
    expect(t.decisions).toEqual([
      'imparcialidade:questionar',
      'imparcialidade:carta_madeleine',
      'armand:calado',
    ]);
  });

  it('every round has an answer that is real, useful evidence', () => {
    expect(TRIAL_ROUNDS.map((r) => r.answer)).toEqual([
      'roteiro',
      'lista_producao',
      'carta_madeleine',
      'instrucoes_plateia',
    ]);
    for (const r of TRIAL_ROUNDS) expect(EVIDENCE[r.answer].optional).toBeFalsy();
  });

  it('Lestat offers the portrait and the page only when found, and leaving only after the page', () => {
    expect(new Trial([]).identityOptions()).toEqual(['accept', 'defend']);
    const t = new Trial(['retrato_louis', 'pagina_rasgada']);
    expect(t.identityOptions()).toEqual(['accept', 'defend', 'portrait', 'page']);
    expect(t.choose('page')).toBe('continue');
    expect(t.identityOptions()).toEqual(['accept', 'defend', 'portrait', 'leave']);
    expect(t.choose('portrait')).toBe('continue');
    expect(t.identityOptions()).toEqual(['accept', 'defend', 'leave']);
  });

  it('leaving before saying who he is only makes him hesitate, once', () => {
    const t = new Trial(['pagina_rasgada']);
    t.choose('page');
    expect(t.choose('leave')).toBe('unsure');
    expect(t.identityOptions()).toEqual(['accept', 'defend']);
  });

  it('after hesitating, showing the portrait opens the way out again', () => {
    const t = new Trial(['retrato_louis', 'pagina_rasgada']);
    t.choose('page');
    expect(t.choose('leave')).toBe('unsure');
    expect(t.identityOptions()).toEqual(['accept', 'defend', 'portrait']);
    t.choose('portrait');
    expect(t.identityOptions()).toEqual(['accept', 'defend', 'leave']);
    expect(t.choose('leave')).toBe('ending');
    expect(endingFor(t, 'leave')).toBe('meu_nome');
  });
});

describe('the three endings', () => {
  it('Final I: accepting Louis, or a defense without support or without a key', () => {
    const all = trialWith(ALL);
    expect(endingFor(all, 'accept')).toBe('tragedia');

    const weak = trialWith(['roteiro', 'lista_producao', 'chave_emergencia']);
    expect(weak.support).toBe(2);
    expect(weak.defense()).toBe('no_support');
    expect(endingFor(weak, 'defend', true)).toBe('tragedia');

    const noKey = trialWith(['roteiro', 'lista_producao', 'carta_madeleine']);
    expect(noKey.defense()).toBe('no_key');
    expect(endingFor(noKey, 'defend', true)).toBe('tragedia');

    // Support and a key, but he chooses to finish the play.
    expect(endingFor(all, 'defend', false)).toBe('tragedia');
  });

  it('Final II: three of the four contradictions, the key, and helping them out', () => {
    const t = trialWith(['roteiro', 'carta_madeleine', 'instrucoes_plateia', 'chave_emergencia']);
    expect(t.support).toBe(SUPPORT_NEEDED);
    expect(t.defense()).toBe('key');
    expect(endingFor(t, 'defend', true)).toBe('rebeliao');
  });

  it('Final III: the portrait, the page, the confrontation and leaving the stage', () => {
    const t = trialWith(['retrato_louis', 'pagina_rasgada']);
    t.choose('portrait');
    t.choose('page');
    expect(t.choose('leave')).toBe('ending');
    expect(endingFor(t, 'leave')).toBe('meu_nome');
    // No contradictions are needed for it.
    expect(t.support).toBe(0);
  });
});

describe("Lestat's ticket", () => {
  it('is given once when Luís accepts, and the show does not give it again', () => {
    const d = emptySave(new Date(at));
    expect(hasTicket(d)).toBe(false);
    expect(grantTicket(d)).toBe(true);
    expect(grantTicket(d)).toBe(false);
    expect(d.inventory.items.filter((i) => i === TICKET.id)).toHaveLength(1);
    startAttempt(d, fromUba, at);
    const end = finishShow(d, trialWith([]).record('tragedia'), at);
    expect(end.rewarded).toEqual(['outfit']);
    expect(d.inventory.items.filter((i) => i === TICKET.id)).toHaveLength(1);
    expect(hasSeenShow(d)).toBe(true);
  });
});

describe('the end of the show', () => {
  it('grants the ticket and the outfit once, restores Luís and records each ending', () => {
    const d = emptySave(new Date(at));
    d.player.outfit = 'russian';
    startAttempt(d, fromUba, at);
    collectEvidence(d, 'roteiro');
    const t = trialWith(['roteiro']);

    const first = finishShow(d, t.record('tragedia'), at);
    expect(first).toMatchObject({
      newEnding: true,
      firstCompletion: true,
      rewarded: ['ticket', 'outfit'],
    });
    expect(d.inventory.items.filter((i) => i === TICKET.id)).toHaveLength(1);
    expect(d.player.unlockedOutfits).toContain(LOUIS_OUTFIT.id);
    expect(d.player.outfit).toBe('russian');
    expect(d.player.accessories).toEqual({ cap: false, sunglasses: true });
    expect(d.position).toEqual({ scene: 'uba_taverna', x: 456, y: 460, facing: 'left' });
    expect(d.theatre.attempt).toBeNull();
    expect(d.theatre.lastRun?.contradictions).toEqual(['imparcialidade']);
    expect(hasSeenShow(d)).toBe(true);
    expect(hasTicket(d)).toBe(true);

    // Again, through Lestat: another ending, no duplicates.
    startAttempt(d, { ...fromUba, scene: 'overworld' }, at);
    const again = finishShow(d, new Trial([]).record('meu_nome'), at);
    expect(again).toMatchObject({ newEnding: true, firstCompletion: false, rewarded: [] });
    expect(d.inventory.items.filter((i) => i === TICKET.id)).toHaveLength(1);
    expect(d.player.unlockedOutfits.filter((o) => o === 'louis')).toHaveLength(1);
    expect(endingsSeen(d)).toEqual(['tragedia', 'meu_nome']);
    expect(d.theatre.completions).toBe(2);

    // The same ending twice is not new.
    startAttempt(d, fromUba, at);
    expect(finishShow(d, new Trial([]).record('tragedia'), at).newEnding).toBe(false);
    const back = parseSave(JSON.parse(JSON.stringify(d)));
    expect(back.theatre.endings).toEqual(d.theatre.endings);
    expect(back.player.unlockedOutfits).toContain('louis');
  });
});

describe('the script', () => {
  it("keeps the owner's key lines word for word", () => {
    const texts = (beats: readonly { text?: string }[]) => beats.map((b) => b.text);
    expect(texts(INVITATION.mistaken)).toEqual([
      'Perdoe-me, monsieur. Confundi você com alguém que conheço.',
    ]);
    expect(texts(TALKS.claudia[1] ?? [])).toContain(
      'Num julgamento, existe a possibilidade de você sair inocente.',
    );
    expect(texts(MY_NAME.farewell)).toEqual(['Até nosso próximo espetáculo, monsieur Argeu.']);
    expect(ENDINGS.rebeliao.caption).toBe('o amor sobreviveu ao roteiro.');
  });

  it('the pixel font can draw every line', async () => {
    const { readFileSync } = await import('node:fs');
    const xml = readFileSync('public/assets/games/fonts/bmo-pixel.xml', 'utf8');
    const glyphs = new Set([...xml.matchAll(/char id="(\d+)"/g)].map((m) => Number(m[1])));
    const strings = (v: unknown): string[] =>
      typeof v === 'string'
        ? [v]
        : typeof v === 'function'
          ? [String((v as (...a: unknown[]) => unknown)(['Teste', 'Outro']))]
          : Array.isArray(v)
            ? v.flatMap(strings)
            : v && typeof v === 'object'
              ? Object.values(v).flatMap(strings)
              : [];
    const texts = [
      INVITATION,
      TALKS,
      MIRROR,
      MISSION_TITLE,
      EVIDENCE,
      PROPS,
      STAGE,
      TRIAL_OPENING,
      TRIAL_ROUNDS,
      TRIAL_UI,
      IDENTITY,
      ENDINGS,
      END_CARD,
      TRAGEDY,
      REBELLION,
      MY_NAME,
      RETURN_LINES,
      BABI_AFTER,
      TICKET,
      LOUIS_OUTFIT,
      REWARD_TEXT,
      SPEAKER_NAMES,
      HERO_NAMES,
    ].flatMap(strings);
    const missing = new Set<string>();
    for (const t of texts)
      for (const ch of t) {
        const code = ch.codePointAt(0) ?? 0;
        if (ch !== '\n' && !glyphs.has(code)) missing.add(ch);
      }
    expect([...missing]).toEqual([]);
  });
});
