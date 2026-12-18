import { describe, expect, it } from 'vitest';
import { emptySave, parseSave, type SaveData } from '../state/save';
import { completeEvent } from '../state/actions';
import { ID_PATTERN } from '../state/save';
import { DIALOGUE_HOOKS } from '../companions/dialogue';
import {
  BABI_TOPICS,
  BMO_TOPICS,
  CALLBACKS,
  GOETHE_BOOK_ID,
  LESTAT_TALK,
  MOMENTS,
  SHOW_TOPIC_ID,
  showBmoMoment,
} from './content';
import {
  allTagged,
  availableTopics,
  callbackDue,
  conditionsHold,
  decisionKey,
  hasQuestion,
  isMomentSeen,
  markCallback,
  momentDecision,
  optionsNow,
  recordMoment,
  resolvePick,
  type Line,
  type Moment,
} from './model';
import { BOOKS, SHELVES } from '../unesp/content';
import { STORY } from '../cartography/content';

const fresh = (): SaveData => emptySave();
const ctx = (scene = 'overworld', location: string | null = null) => ({ scene, location });
const moment = (id: string): Moment => {
  const m = MOMENTS[id];
  if (!m) throw new Error(`no moment ${id}`);
  return m;
};
const text = (l: Line) => (typeof l === 'string' ? l : l.text);

/** Words that would turn a choice into a rating (no meters, no tone labels). */
const TONE_LABELS = /romântic|engraçad|cétic|irônic|dramátic|carinhos|\+\d|-\d|pontos|afeto \d/i;

describe('expressive moments: the data', () => {
  it('has stable ids, 2–4 options on screen, a reaction for each, and short labels', () => {
    for (const m of Object.values(MOMENTS)) {
      expect(m.id).toMatch(ID_PATTERN);
      const ids = m.options.map((o) => o.id);
      expect(new Set(ids).size, m.id).toBe(ids.length);
      for (const o of m.options) {
        expect(o.id).toMatch(ID_PATTERN);
        expect(o.label.length, o.label).toBeLessThanOrEqual(42);
        expect(o.label).not.toMatch(TONE_LABELS);
      }
      // However the conditions fall, 2 to 4 options are on screen.
      for (const wine of [false, true]) {
        const d = fresh();
        if (wine) completeEvent(d, 'vinho_tenda');
        const n = optionsNow(d, m, ctx()).length;
        expect(n, m.id).toBeGreaterThanOrEqual(2);
        expect(n, m.id).toBeLessThanOrEqual(4);
      }
    }
  });

  it('gives every option its own reaction (no two options react the same)', () => {
    // An empty reply is allowed only where the flow itself answers (her line after the dish).
    const silentOk = new Set(['refeicao_apresentar:fiz']);
    for (const m of Object.values(MOMENTS)) {
      const replies = m.options.map((o) => o.reply.map(text).join('|'));
      for (const [i, o] of m.options.entries()) {
        if (!silentOk.has(`${m.id}:${o.id}`))
          expect(o.reply.length, `${m.id}:${o.id}`).toBeGreaterThan(0);
        expect(replies.indexOf(replies[i] ?? ''), `${m.id}:${o.id}`).toBe(i);
      }
    }
  });

  it('keeps the brief’s examples word for word', () => {
    const goethe = moment('villa_goethe');
    expect(goethe.prompt).toEqual([
      'Você sabia que existe uma estátua do Goethe exatamente como essa em Roma?',
    ]);
    expect(goethe.options.find((o) => o.id === 'versao')?.reply).toEqual([
      'Essa tem a vantagem de não exigir uma passagem internacional.',
    ]);
    expect(moment('peru_chef').options.find((o) => o.id === 'guerreiro')?.reply).toEqual([
      'Ótimo. Comece lavando as mãos.',
    ]);
    expect(moment('bmo_alcool').options.find((o) => o.id === 'perguntas')?.reply).toEqual([
      'BMO foi projetado para fazer perguntas.',
      'Esta é uma limitação de hardware.',
    ]);
    expect(moment('babi_teoria').options.find((o) => o.id === 'bmo')?.reply).toEqual([
      { speaker: 'BMO', text: 'BMO não foi consultado.' },
      'Excelente metodologia.',
    ]);
    // [real] the owner's wording (narrative-bible §9.3).
    expect(moment('peru_mesa').options.find((o) => o.id === 'poucos_dates')?.reply).toEqual([
      'Nós podemos ter muitos dates!',
    ]);
  });

  it('persists only the moments that have a planned callback', () => {
    const persisted = Object.values(MOMENTS)
      .filter((m) => m.persist)
      .map((m) => m.id)
      .sort();
    const read = [...new Set(Object.values(CALLBACKS).map((c) => c.decision.moment))].sort();
    expect(persisted).toEqual(read);
    for (const cb of Object.values(CALLBACKS)) {
      expect(moment(cb.decision.moment).options.map((o) => o.id)).toContain(cb.decision.option);
    }
  });

  it('points every topic and hook at a moment that exists', () => {
    for (const t of [...BMO_TOPICS, ...BABI_TOPICS]) {
      if (t.id === SHOW_TOPIC_ID) continue;
      expect(Boolean(t.moment ? MOMENTS[t.moment] : t.lines?.length), t.id).toBe(true);
    }
    for (const h of DIALOGUE_HOOKS) if (h.moment) expect(MOMENTS[h.moment], h.id).toBeDefined();
    for (const id of LESTAT_TALK.moments) expect(MOMENTS[id]).toBeDefined();
    expect(BOOKS.some((b) => b.id === GOETHE_BOOK_ID)).toBe(true);
    expect(SHELVES.literatura?.books).toContain(GOETHE_BOOK_ID);
  });

  it('never offers a choice for the final question', () => {
    const all = JSON.stringify([MOMENTS, BMO_TOPICS, BABI_TOPICS]).toLowerCase();
    expect(all).not.toContain('rede de afetos');
    expect(all).not.toContain('constituir');
  });
});

describe('expressive moments: the rules', () => {
  it('cancelling an optional talk records nothing', () => {
    const d = fresh();
    const before = JSON.stringify(d);
    const r = resolvePick(moment('babi_teoria'), null);
    expect(r.kind).toBe('cancel');
    expect(recordMoment(d, moment('babi_teoria'), r)).toBe(false);
    expect(JSON.stringify(d)).toBe(before);
  });

  it('B inside a flow is silence: the flow goes on, the choice is not stored', () => {
    const d = fresh();
    const m = moment('villa_goethe');
    const r = resolvePick(m, null);
    expect(r.kind).toBe('silence');
    recordMoment(d, m, r);
    expect(isMomentSeen(d, m.id)).toBe(true);
    expect(momentDecision(d, m.id)).toBeNull();
    expect(resolvePick(moment('peru_chef'), null)).toEqual({
      kind: 'silence',
      lines: ['Um guerreiro de poucas palavras. A cozinha agradece.'],
    });
  });

  it('stores the option only for persisted moments', () => {
    const d = fresh();
    recordMoment(d, moment('babi_teoria'), resolvePick(moment('babi_teoria'), 'nao'));
    expect(d.narrative.decisions).toEqual({});
    const reg = moment('bmo_registro');
    recordMoment(d, reg, resolvePick(reg, 'decisoes'));
    expect(d.narrative.decisions).toEqual({ [decisionKey('bmo_registro')]: 'decisoes' });
    // Answering again just updates the record.
    recordMoment(d, reg, resolvePick(reg, 'bonito'));
    expect(momentDecision(d, 'bmo_registro')).toBe('bonito');
  });

  it('adds the common lines after the specific reaction', () => {
    const r = resolvePick(moment('bmo_registro'), 'espada');
    expect(r.kind).toBe('option');
    if (r.kind === 'option') {
      expect(r.lines.at(-1)).toBe('Registro atualizado. BMO não usa números para guerreiros.');
    }
  });

  it('plays a callback only when its choice was made, and only once', () => {
    const d = fresh();
    const cb = CALLBACKS.decisoes_questionaveis;
    expect(callbackDue(d, cb)).toBe(false);
    const reg = moment('bmo_registro');
    recordMoment(d, reg, resolvePick(reg, 'espada'));
    expect(callbackDue(d, cb)).toBe(false);
    recordMoment(d, reg, resolvePick(reg, 'decisoes'));
    expect(callbackDue(d, cb)).toBe(true);
    markCallback(d, cb);
    expect(callbackDue(d, cb)).toBe(false);
    expect(callbackDue(d, CALLBACKS.goethe_vinho)).toBe(false);
  });

  it('offers options and topics by their conditions', () => {
    const d = fresh();
    const villa = moment('villa_assunto');
    expect(optionsNow(d, villa, ctx()).map((o) => o.id)).toContain('vinho');
    completeEvent(d, 'vinho_tenda');
    const after = optionsNow(d, villa, ctx()).map((o) => o.id);
    expect(after).toContain('vinho_depois');
    expect(after).not.toContain('vinho');

    const ids = (scene: string, loc: string | null) =>
      availableTopics(fresh(), BABI_TOPICS, ctx(scene, loc), MOMENTS).map((t) => t.id);
    expect(ids('overworld', null)).not.toContain('villa');
    expect(ids('overworld', 'villa_borghese')).toContain('villa');
    expect(ids('luis_apartment_interior', null)).toContain('casa');
    expect(conditionsHold(fresh(), { cat: 'sirius' }, ctx())).toBe(false);
  });

  it('shows BMO’s questions as a dot until they were talked about', () => {
    const d = fresh();
    expect(hasQuestion(d, BMO_TOPICS, ctx(), MOMENTS)).toBe(false);
    completeEvent(d, STORY.activated);
    expect(hasQuestion(d, BMO_TOPICS, ctx(), MOMENTS)).toBe(true);
    const reg = moment('bmo_registro');
    recordMoment(d, reg, resolvePick(reg, 'sobreviver'));
    expect(hasQuestion(d, BMO_TOPICS, ctx(), MOMENTS)).toBe(false);
    // The topic itself stays: BMO can update the record again.
    expect(availableTopics(d, BMO_TOPICS, ctx(), MOMENTS).map((t) => t.id)).toContain('registro');
  });

  it('builds "Mostrar uma coisa ao BMO" from the items Luís has', () => {
    const m = showBmoMoment([
      { id: 'ingresso_theatre', name: 'Ingresso' },
      { id: 'something_new', name: 'Coisa' },
    ]);
    expect(m.options.map((o) => o.id)).toEqual(['ingresso_theatre', 'something_new']);
    expect(m.options[1]?.reply[0]).toBe('BMO examinou com muita atenção.');
    expect(resolvePick(m, null).kind).toBe('cancel');
  });

  it('Lestat remarks only when every answer of that talk was dramatic', () => {
    const [a, b] = LESTAT_TALK.moments.map((id) => moment(id));
    const pick = (m: Moment | undefined, id: string) => m?.options.find((o) => o.id === id) ?? null;
    expect(allTagged([pick(a, 'dramatico'), pick(b, 'dramatico')], LESTAT_TALK.tag)).toBe(true);
    expect(allTagged([pick(a, 'dramatico'), pick(b, 'ironico')], LESTAT_TALK.tag)).toBe(false);
    expect(allTagged([pick(a, 'dramatico'), null], LESTAT_TALK.tag)).toBe(false);
    expect(allTagged([], LESTAT_TALK.tag)).toBe(false);
  });

  it('old saves load as they were, and the new records survive a reload', () => {
    const d = fresh();
    const reg = moment('bmo_registro');
    recordMoment(d, reg, resolvePick(reg, 'decisoes'));
    markCallback(d, CALLBACKS.decisoes_questionaveis);
    const back = parseSave(JSON.parse(JSON.stringify(d)));
    expect(momentDecision(back, 'bmo_registro')).toBe('decisoes');
    expect(callbackDue(back, CALLBACKS.decisoes_questionaveis)).toBe(false);
    // A save from before this feature has no expr_/cb_ records: nothing is due, nothing seen.
    const old = parseSave(JSON.parse(JSON.stringify(fresh())));
    expect(isMomentSeen(old, 'villa_goethe')).toBe(false);
    expect(Object.values(CALLBACKS).some((cb) => callbackDue(old, cb))).toBe(false);
  });
});
