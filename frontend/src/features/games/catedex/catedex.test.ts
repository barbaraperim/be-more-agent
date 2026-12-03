import { describe, expect, it } from 'vitest';
import { CATS, CAT_IDS, CAT_STATE_LINES, catLivesIn, catStateLine } from '../cats/definitions';
import {
  CAT_PROFILES,
  DEFAULT_CAT_PROFILE,
  avoidedNear,
  decideCatBehavior,
  isShy,
  profileById,
  scratches,
} from '../cats/profiles';
import { emptySave, parseSave, SaveStore, type SaveData } from '../state/save';
import {
  CATEDEX_TEXT,
  PROFILE_SECTIONS,
  catActions,
  catMemories,
  catedexCounter,
  catedexList,
  markCatNotified,
  markProfileViewed,
  observeBehavior,
  profileSection,
  recordInteraction,
  registerCat,
  unlockKnowledge,
} from './model';

const now = new Date('2026-11-29T12:00:00Z');
const store = (initial: SaveData = emptySave()) => new SaveStore(null, 'test', () => now, initial);
const restart = (s: SaveStore) => store(parseSave(JSON.parse(JSON.stringify(s.data))));

describe('cat definitions', () => {
  it('Sirius, Tocheco, Virgílio and Siena with stable ids, numbers and habitats', () => {
    expect(CAT_IDS).toEqual(['sirius', 'tocheco', 'virgilio', 'siena']);
    expect(CATS.sirius.habitat.scene).toBe('babi_apartment_interior');
    expect(CATS.tocheco.habitat.scene).toBe('luis_apartment_interior');
    expect(CATS.virgilio.habitat.scene).toBe('luis_apartment_interior');
    expect(CATS.siena.habitat.scene).toBe('babi_apartment_interior');
    expect(CATS.siena.number).toBe(4);
    expect(new Set(CAT_IDS.map((id) => CATS[id].number)).size).toBe(4);
  });

  it('appearance matches the sprites; personality comes from the owner, curiosities are open', () => {
    expect(CATS.sirius.appearance).toEqual({
      fur: 'Pelagem preta',
      eyes: 'Olhos verde-amarelados',
    });
    expect(CATS.virgilio.appearance.eyes).toBe('Olhos azuis');
    expect(CATS.tocheco.appearance.fur).toMatch(/peito branco/);
    for (const id of CAT_IDS) {
      for (const k of CATS[id].knowledge) {
        if (k.category === 'curiosity') expect(k.text).toBeNull();
        if (k.category === 'personality') expect(k.text).toBeTruthy();
      }
    }
    const traits = (id: (typeof CAT_IDS)[number]) =>
      CATS[id].knowledge.filter((k) => k.category === 'personality').map((k) => k.text);
    expect(traits('sirius').join(' ')).toMatch(/serelepe.*arranha/s);
    expect(traits('virgilio').join(' ')).toMatch(/assustado.*Carente/s);
    expect(traits('tocheco').join(' ')).toMatch(/De boa.*humanos.*carência do Virgílio/s);
    expect(traits('siena').join(' ')).toMatch(/mais calma.*molinha.*ponta-cabeça/s);
    expect(CATS.siena.knowledge.find((k) => k.id === 'siena_home')?.text).toMatch(/gata da Gi/);
    // Siena is a she-cat: her lines are in the feminine.
    expect(CATEDEX_TEXT.registered('Siena', CATS.siena.feminine)).toBe(
      'Siena foi registrada no Catedex!',
    );
    expect(CATEDEX_TEXT.registered('Sirius')).toBe('Sirius foi registrado no Catedex!');
    expect(CATS.siena.knowledge.find((k) => k.id === 'siena_seen_sleeping')?.text).toMatch(
      /^Vista/,
    );
    expect(catStateLine('sitting', true)).toBe('está sentada, descansando.');
    expect(catStateLine('sitting')).toBe('está sentado, descansando.');
  });

  it('knowledge ids are unique per cat and every state has a description', () => {
    for (const id of CAT_IDS) {
      const ids = CATS[id].knowledge.map((k) => k.id);
      expect(new Set(ids).size).toBe(ids.length);
    }
    expect(Object.keys(CAT_STATE_LINES)).toContain('receiving_affection');
  });

  it('photos are local, owner-supplied files', () => {
    for (const id of CAT_IDS) {
      if (CATS[id].photo) expect(CATS[id].photo?.url).toMatch(/^personal\//);
    }
    // Siena's profile shows only her pixel-art portrait.
    expect(CATS.siena.photo).toBeUndefined();
  });
});

describe('behaviour profiles', () => {
  it('each cat has a profile; decisions follow the weights', () => {
    for (const id of CAT_IDS) expect(profileById(CATS[id].profileId).id).toBe(id);
    const p = { ...profileById('sirius'), curiosity: 0, sociability: 0 };
    const seen = new Set<string>();
    for (let r = 0; r < 1; r += 0.01) {
      seen.add(decideCatBehavior(p, { heroNear: true, babiPresent: true, justWoke: false }, r));
    }
    expect(seen.has('observe')).toBe(false);
    expect(seen.has('approach')).toBe(false);
    expect(seen.has('follow_babi')).toBe(false);
    expect(seen.has('nap')).toBe(true);
  });

  it('a cat that just woke up likes to stretch; no hero → no approach', () => {
    const p = CAT_PROFILES.tocheco ?? profileById('x');
    expect(decideCatBehavior(p, { heroNear: false, babiPresent: false, justWoke: true }, 0.1)).toBe(
      'stretch',
    );
    for (let r = 0; r < 1; r += 0.02) {
      const d = decideCatBehavior(p, { heroNear: false, babiPresent: false, justWoke: false }, r);
      expect(d).not.toBe('approach');
      expect(d).not.toBe('observe');
    }
  });
});

describe("temperaments (the owner's descriptions)", () => {
  it('Sirius plays the most and is the only one who scratches', () => {
    const play = (id: string) => profileById(id).playfulness;
    expect(play('sirius')).toBeGreaterThan(play('tocheco'));
    expect(play('sirius')).toBeGreaterThan(play('virgilio'));
    expect(scratches(profileById('sirius'), 0.1)).toBe(true);
    expect(scratches(profileById('sirius'), 0.9)).toBe(false);
    expect(scratches(profileById('tocheco'), 0)).toBe(false);
    expect(scratches(profileById('virgilio'), 0)).toBe(false);
  });

  it('Virgílio is shy until won over (a one-time milestone), and never walks up to Luís before', () => {
    const v = profileById('virgilio');
    expect(isShy(v, [])).toBe(true);
    expect(isShy(v, ['virgilio_won_over'])).toBe(false);
    expect(isShy(profileById('sirius'), [])).toBe(false);
    for (let r = 0; r < 1; r += 0.01) {
      const ctx = { heroNear: true, babiPresent: false, justWoke: false, shy: true };
      expect(decideCatBehavior(v, ctx, r)).not.toBe('approach');
    }
    const d = emptySave();
    registerCat(d, 'virgilio', 'interact', now);
    expect(unlockKnowledge(d, 'virgilio', 'virgilio_won_over')).toBe(true);
    expect(profileSection(d, CATS.virgilio, 'personality').map((l) => l.text)).toContain(
      'Carente: depois de conquistado, ama carinho.',
    );
  });

  it('Tocheco keeps away from Virgílio (and only from him); Virgílio seeks Tocheco', () => {
    const t = profileById('tocheco');
    const others = [
      { id: 'virgilio', x: 20, y: 0 },
      { id: 'sirius', x: 5, y: 0 },
    ];
    expect(avoidedNear(t, { x: 0, y: 0 }, others, 25)?.id).toBe('virgilio');
    expect(avoidedNear(t, { x: 0, y: 0 }, others, 10)).toBeNull();
    expect(avoidedNear(profileById('virgilio'), { x: 0, y: 0 }, others, 25)).toBeNull();
    const v = profileById('virgilio');
    const ctx = { heroNear: false, babiPresent: false, justWoke: false, friendNear: true };
    const seen = new Set<string>();
    for (let r = 0; r < 1; r += 0.01) seen.add(decideCatBehavior(v, ctx, r));
    expect(seen.has('seek_friend')).toBe(true);
    expect(DEFAULT_CAT_PROFILE.temperament).toBeUndefined();
  });
});

describe('cat interactions', () => {
  it('only valid options are shown', () => {
    const awake = {
      state: 'sitting' as const,
      registered: true,
      inHabitat: true,
      treatReady: true,
    };
    expect(catActions(awake)).toEqual(['pet', 'play', 'observe', 'treat', 'catedex', 'leave']);
    expect(catActions({ ...awake, state: 'sleeping' })).toEqual(['observe', 'catedex', 'leave']);
    expect(catActions({ ...awake, treatReady: false, registered: false })).toEqual([
      'pet',
      'play',
      'observe',
      'leave',
    ]);
    expect(catActions({ ...awake, state: 'eating' })).not.toContain('play');
    // Only a cat calm enough (Siena) can be turned upside down, and never while asleep.
    expect(catActions(awake)).not.toContain('flip');
    expect(catActions({ ...awake, flippable: true })).toEqual([
      'pet',
      'flip',
      'play',
      'observe',
      'treat',
      'catedex',
      'leave',
    ]);
    expect(catActions({ ...awake, flippable: true, state: 'sleeping' })).not.toContain('flip');
    expect(profileById('siena').temperament?.flippable).toBe(true);
    expect(scratches(profileById('siena'), 0)).toBe(false);
  });
});

describe('Catedex progression', () => {
  it('registration is idempotent, ordered, with name and appearance known', () => {
    const d = emptySave();
    expect(registerCat(d, 'sirius', 'interact', now)).toBe(true);
    expect(registerCat(d, 'sirius', 'observe', now)).toBe(false);
    expect(registerCat(d, 'tocheco', 'interact', now)).toBe(true);
    expect(registerCat(d, 'not_a_cat', 'interact', now)).toBe(false);
    expect(d.catedex.cats.sirius?.order).toBe(1);
    expect(d.catedex.cats.tocheco?.order).toBe(2);
    expect(d.catedex.cats.sirius?.knowledge).toContain('sirius_appearance');
    expect(d.catedex.cats.sirius?.notified).toBe(false);
    expect(markCatNotified(d, 'sirius')).toBe(true);
    expect(markCatNotified(d, 'sirius')).toBe(false);
  });

  it('knowledge needs registration and a defined id', () => {
    const d = emptySave();
    expect(unlockKnowledge(d, 'sirius', 'sirius_seen_sleeping')).toBe(false);
    registerCat(d, 'sirius', 'interact', now);
    expect(unlockKnowledge(d, 'sirius', 'made_up_fact')).toBe(false);
    expect(unlockKnowledge(d, 'sirius', 'sirius_seen_sleeping')).toBe(true);
    expect(unlockKnowledge(d, 'sirius', 'sirius_seen_sleeping')).toBe(false);
  });

  it('list: silhouettes for unknown cats, counter, secret cats hidden', () => {
    const d = emptySave();
    let list = catedexList(d);
    expect(list.map((e) => e.number)).toEqual(['#001', '#002', '#003', '#004']);
    expect(list.every((e) => !e.registered && e.name === CATEDEX_TEXT.unknownName)).toBe(true);
    registerCat(d, 'virgilio', 'interact', now);
    list = catedexList(d);
    expect(list[2]).toMatchObject({ name: 'Virgílio', habitat: 'Residencial Up Club' });
    expect(catedexCounter(d)).toBe('01/04');
  });

  it('profile sections show placeholders, never hidden text', () => {
    const d = emptySave();
    registerCat(d, 'sirius', 'interact', now);
    expect(PROFILE_SECTIONS.map((s) => s.title)).toEqual([
      'Identificação',
      'Habitat',
      'Personalidade',
      'Comportamentos observados',
      'Curiosidades',
      'Memórias',
    ]);
    const behaviors = profileSection(d, CATS.sirius, 'behaviors');
    expect(behaviors).toEqual([{ text: CATEDEX_TEXT.lockedHint, locked: true }]);
    expect(profileSection(d, CATS.sirius, 'curiosities')).toEqual([
      { text: CATEDEX_TEXT.lockedCuriosity, locked: true },
    ]);
    const id = profileSection(d, CATS.sirius, 'identification').map((l) => l.text);
    expect(id).toContain('Pelagem preta e olhos verde-amarelados.');
    expect(profileSection(d, CATS.sirius, 'memories')).toEqual([
      { text: CATEDEX_TEXT.noMemories, locked: true },
    ]);
  });

  it('memories referencing a cat appear only once discovered (no second collection)', () => {
    const d = emptySave();
    expect(catMemories(d, 'sirius')).toEqual([]);
    expect(d.catedex.cats).toEqual({});
  });

  it('saves normalise safely', () => {
    const raw = emptySave() as unknown as Record<string, unknown>;
    raw.catedex = {
      cats: {
        sirius: { at: 'not a date' },
        tocheco: { at: now.toISOString(), order: 7, knowledge: ['tocheco_appearance', 5] },
      },
    };
    const d = parseSave(raw);
    expect(d.catedex.cats.sirius).toBeUndefined();
    expect(d.catedex.cats.tocheco).toMatchObject({ order: 1, knowledge: ['tocheco_appearance'] });
  });
});

describe('Scenario B: discovering Sirius', () => {
  it('first interaction registers him; observing and playing teach more', () => {
    let s = store();
    // Loading his map registers nothing.
    expect(s.data.catedex.cats.sirius).toBeUndefined();
    s.update((d) => void registerCat(d, 'sirius', 'interact'));
    s.update((d) => void markCatNotified(d, 'sirius'));
    // "Observar" while he sleeps on the sofa: a behaviour and a habitat observation.
    let learned: string[] = [];
    s.update((d) => {
      learned = observeBehavior(d, 'sirius', 'sleeping', 'sofa');
    });
    expect(learned).toEqual(['sirius_seen_sleeping', 'sirius_rests_sofa']);
    s.update((d) => {
      learned = observeBehavior(d, 'sirius', 'sleeping', 'sofa');
    });
    expect(learned).toEqual([]); // no grinding: once is enough, twice does nothing
    s.update((d) => {
      learned = recordInteraction(d, 'sirius', 'play');
    });
    expect(learned).toEqual(['sirius_played', 'sirius_playful']);
    s.update((d) => void markProfileViewed(d, 'sirius'));
    s = restart(s);
    const e = s.data.catedex.cats.sirius;
    expect(e).toMatchObject({ order: 1, source: 'interact', notified: true, viewed: true });
    expect(profileSection(s.data, CATS.sirius, 'behaviors').map((l) => l.text)).toContain(
      'Visto tirando uma soneca.',
    );
    expect(profileSection(s.data, CATS.sirius, 'habitat').map((l) => l.text)).toContain(
      'Visto descansando no sofá.',
    );
    expect(catedexCounter(s.data)).toBe('01/04');
  });
});

describe('Scenario C: Tocheco and Virgílio', () => {
  it('both live only in Luís’s apartment and register separately', () => {
    for (const id of ['tocheco', 'virgilio'] as const) {
      expect(catLivesIn(id, 'luis_apartment_interior')).toBe(true);
      expect(catLivesIn(id, 'overworld')).toBe(false);
      expect(catLivesIn(id, 'babi_apartment_interior')).toBe(false);
    }
    const d = emptySave();
    registerCat(d, 'tocheco', 'interact', now);
    registerCat(d, 'virgilio', 'interact', now);
    registerCat(d, 'tocheco', 'interact', now);
    expect(Object.keys(d.catedex.cats)).toEqual(['tocheco', 'virgilio']);
    expect(observeBehavior(d, 'virgilio', 'grooming', 'bathroom')).toEqual([
      'virgilio_seen_grooming',
      'virgilio_rests_bathroom',
    ]);
    expect(d.catedex.cats.tocheco?.knowledge).not.toContain('virgilio_seen_grooming');
    expect(catedexCounter(d)).toBe('02/04');
  });
});
