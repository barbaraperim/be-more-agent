import { describe, expect, it } from 'vitest';
import { activate } from '../cartography/model';
import { emptySave, type SaveData } from '../state/save';
import {
  MAX_CHALLENGES,
  MEMORY_TEXT,
  checkPick,
  corrupt,
  createCorruption,
  eligibleChallenges,
  isFullyRestored,
  joinPt,
  markRestored,
  pickHint,
  restoredNodes,
  selectChallenges,
  shouldHint,
  stepSequence,
  type PickOption,
} from './memories';
import { PHASES } from './encounter';

const at = '2026-12-01T12:00:00.000Z';

function seeded(seed = 3): () => number {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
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

function location(d: SaveData, id: string): void {
  const order = Object.keys(d.exploration.locations).length + 1;
  d.exploration.locations[id] = { at, order, revealed: true };
}

function memory(d: SaveData, id: string): void {
  d.memories[id] = { at, order: Object.keys(d.memories).length + 1, notified: true, viewed: true };
}

/** What every player has on reaching the Lich: the prologue cats, Rome, the project on. */
function mainStorySave(): SaveData {
  const d = emptySave(new Date(at));
  location(d, 'luis_apartment');
  registerCat(d, 'tocheco');
  registerCat(d, 'virgilio');
  activate(d);
  location(d, 'babi_apartment');
  location(d, 'villa_borghese');
  memory(d, 'villa_borghese_map');
  return d;
}

/** A player who also found the optional things. */
function fullSave(): SaveData {
  const d = mainStorySave();
  registerCat(d, 'sirius');
  registerCat(d, 'siena');
  memory(d, 'klimt_fan');
  memory(d, 'cabaret_vinyl');
  d.restaurant.recipes.carbonara = {
    discovered: true,
    pageRecovered: true,
    learned: true,
    timesCooked: 1,
    bestResult: 0,
  };
  return d;
}

describe('memory corruption: choosing the challenges', () => {
  it('Phase II is playable, and a safe point', () => {
    expect(PHASES.memory_corruption).toMatchObject({ implemented: true, checkpoint: true });
  });

  it('a main-story save gets the cats and Rome, plus a fallback to reach three', () => {
    const list = selectChallenges(mainStorySave(), seeded());
    expect(list.map((c) => c.id)).toEqual(['felinos', 'eco', 'roma']);
    const roma = list.find((c) => c.id === 'roma');
    expect(roma?.title).toBe(MEMORY_TEXT.challenges.roma.title);
    expect(roma?.associatedNodeIds[0]).toBe('villa_borghese');
  });

  it('never asks for optional content that was not found', () => {
    const d = mainStorySave();
    expect(eligibleChallenges(d)).toEqual(['felinos', 'roma']);
    const ids = selectChallenges(d, seeded()).map((c) => c.id);
    expect(ids).not.toContain('livro');
    expect(ids).not.toContain('disco');
    expect(ids).not.toContain('leque');
  });

  it('uses what a thorough player found, at most four challenges, Rome last', () => {
    const d = fullSave();
    expect(eligibleChallenges(d)).toEqual(['felinos', 'livro', 'disco', 'leque', 'roma']);
    const list = selectChallenges(d, seeded());
    expect(list).toHaveLength(MAX_CHALLENGES);
    expect(list.map((c) => c.id)).toEqual(['felinos', 'livro', 'disco', 'roma']);
    const livro = list.find((c) => c.id === 'livro');
    expect(livro?.puzzle.kind === 'ingredients' && livro.puzzle.recipeId).toBe('carbonara');
  });

  it('only shows registered cats, described with the Catedex data', () => {
    const felinos = selectChallenges(mainStorySave(), seeded())[0];
    expect(felinos?.puzzle.kind).toBe('identify_cat');
    if (felinos?.puzzle.kind !== 'identify_cat') return;
    expect(felinos.puzzle.cats.map((c) => c.id).sort()).toEqual(['tocheco', 'virgilio']);
    expect(felinos.puzzle.names.sort()).toEqual(['Tocheco', 'Virgílio']);
    for (const c of felinos.puzzle.cats) expect(c.clue).toMatch(/Olhos/);
  });

  it('a reconnect puzzle offers the real links of discovered nodes and two false ones', () => {
    const roma = selectChallenges(fullSave(), seeded()).find((c) => c.id === 'roma');
    expect(roma?.puzzle.kind).toBe('reconnect');
    if (roma?.puzzle.kind !== 'reconnect') return;
    const real = roma.puzzle.options.filter((o) => o.correct);
    const fake = roma.puzzle.options.filter((o) => !o.correct);
    expect(real.length).toBeGreaterThan(0);
    expect(fake).toHaveLength(2);
    for (const f of fake) expect(MEMORY_TEXT.falseLinks).toContain(f.label);
  });

  it('even an empty save can finish the phase (the echo)', () => {
    const list = selectChallenges(emptySave(new Date(at)), seeded());
    expect(list.map((c) => c.id)).toEqual(['eco']);
  });

  it('never changes the save', () => {
    const d = fullSave();
    const before = JSON.stringify(d);
    const s = createCorruption(d, seeded());
    for (const c of s.challenges) markRestored(s, c.id);
    expect(isFullyRestored(s)).toBe(true);
    expect(restoredNodes(s)).toContain('villa_borghese');
    expect(JSON.stringify(d)).toBe(before);
  });
});

describe('memory corruption: answers', () => {
  const options: PickOption[] = [
    { id: 'a', label: 'A', correct: true },
    { id: 'b', label: 'B', correct: true },
    { id: 'x', label: 'X', correct: false },
  ];

  it('restores when every real option and no false one is marked', () => {
    expect(checkPick(options, new Set(['a', 'b']))).toBe('restored');
    expect(checkPick(options, new Set(['a']))).toBe('missing');
    expect(checkPick(options, new Set(['a', 'b', 'x']))).toBe('extra');
  });

  it('hints after repeated mistakes, pointing at one option', () => {
    expect(shouldHint(1)).toBe(false);
    expect(shouldHint(2)).toBe(true);
    expect(pickHint(options, new Set(['a', 'x']))).toBe(MEMORY_TEXT.hintExtra('X'));
    expect(pickHint(options, new Set(['a']))).toBe(MEMORY_TEXT.hintMissing('B'));
  });

  it('a wrong note starts the sequence over; the last right one restores it', () => {
    const steps = ['up', 'left', 'down'] as const;
    expect(stepSequence(steps, 0, 'up')).toEqual({ index: 1, result: 'next' });
    expect(stepSequence(steps, 1, 'right')).toEqual({ index: 0, result: 'wrong' });
    expect(stepSequence(steps, 2, 'down')).toEqual({ index: 3, result: 'restored' });
  });

  it('sequences never repeat an arrow, nor go back and forth', () => {
    for (let seed = 1; seed < 20; seed++) {
      const eco = selectChallenges(emptySave(new Date(at)), seeded(seed))[0];
      if (eco?.puzzle.kind !== 'sequence') throw new Error('expected a sequence');
      const steps = eco.puzzle.steps;
      steps.forEach((a, i) => {
        expect(a).not.toBe(steps[i - 1]);
        expect(a).not.toBe(steps[i - 2]);
      });
    }
  });

  it('corrupts names with characters the font has, and joins lists in Portuguese', () => {
    expect(corrupt('Villa Borghese')).toBe('V#ll# Bo#gh#se');
    expect(joinPt(['A'])).toBe('A');
    expect(joinPt(['A', 'B', 'C'])).toBe('A, B e C');
  });

  it('can be drawn with the pixel font', async () => {
    const { readFileSync } = await import('node:fs');
    const xml = readFileSync('public/assets/games/fonts/bmo-pixel.xml', 'utf8');
    const glyphs = new Set([...xml.matchAll(/char id="(\d+)"/g)].map((m) => Number(m[1])));
    const texts: string[] = [];
    const walk = (v: unknown): void => {
      if (typeof v === 'string') texts.push(v);
      else if (typeof v === 'function') {
        // Text helpers take a name, a list of names, or two counts.
        let out: unknown;
        for (const args of [['Xy'], [['Xy', 'Zw', 'Ab']], [1, 2]]) {
          try {
            out = (v as (...a: unknown[]) => unknown)(...args);
            break;
          } catch {
            // try the next shape
          }
        }
        texts.push(String(out));
      } else if (Array.isArray(v)) v.forEach(walk);
      else if (v && typeof v === 'object') Object.values(v).forEach(walk);
    };
    walk(MEMORY_TEXT);
    const d = fullSave();
    for (const c of selectChallenges(d, seeded())) {
      texts.push(c.title);
      const p = c.puzzle;
      if (p.kind === 'identify_cat') p.cats.forEach((x) => texts.push(x.name, x.clue, x.hint));
      if (p.kind === 'reconnect') texts.push(p.target, ...p.options.map((o) => o.label));
      if (p.kind === 'ingredients') texts.push(p.recipe, ...p.options.map((o) => o.label));
    }
    const missing = new Set<string>();
    for (const t of texts)
      for (const ch of t) if (!glyphs.has(ch.codePointAt(0) ?? 0)) missing.add(ch);
    expect([...missing]).toEqual([]);
  });
});
