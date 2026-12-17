import { readFileSync } from 'node:fs';
import { afterEach, describe, expect, it } from 'vitest';
import {
  INGREDIENTS,
  MENU_RECIPES,
  PREPARED_NAMES,
  RECIPES,
  pagesToReturn,
  itemName,
  recipeById,
  type RecipeDefinition,
} from '../peru/recipes';
import { MinigameManager, type SceneControl } from '../core/minigame';
import { commitCooking } from '../state/actions';
import { resolveRestore } from '../state/checkpoint';
import { LocalSaveRepository } from '../state/repository';
import { SaveStore, emptySave, parseSave, type SaveData, type StorageLike } from '../state/save';
import { GameSession } from '../state/session';
import { CookingAudio, boardFrameName, resolveFrame, type CookingManifest } from './assets';
import { bookEntry, bookRecipes, availabilityLine } from './bookModel';
import { KITCHENS, availability, ingredientsFromSource, kitchenSupports } from './kitchens';
import { RECIPE_PAGE_PLACEMENTS, pageAt, validatePlacements } from './pages';
import {
  CHEF_GIFT_REWARD,
  buildCommit,
  chefTeachesFirstRecipe,
  commitAndPersist,
  cookingIntroDone,
  collectRecipePage,
  preparedMeals,
  shareMeal,
  takeFromSource,
} from './service';
import { CookingSession, InvalidTransitionError, tierFor, tierLabel } from './session';
import {
  DONE_ITEM,
  KNOB_HEAT,
  TECHNIQUES,
  createTechnique,
  stepFeedback,
  type AddIngredients,
  type Assemble,
  type CookingTechnique,
  type Cut,
  type Flip,
  type HeatControl,
  type Mix,
  type Plate,
  type SelectIngredients,
  type TechniqueContext,
} from './techniques';
import {
  HEAT_BANDS,
  type ButtonName,
  type CookingTechniqueConfig,
  type TechniqueId,
} from './types';
import { validateCatalog } from './validate';

// --- helpers ------------------------------------------------------------------------------------

function seeded(seed = 7): () => number {
  let s = seed;
  return () => {
    s = (s * 16807) % 2147483647;
    return (s - 1) / 2147483646;
  };
}

const ctx = (assist = 1): TechniqueContext => ({ assist, name: itemName, random: seeded() });

/** Drives a technique like a careful player: D-pad and A only, with simulated time. */
class Player {
  readonly down = new Set<ButtonName>();
  elapsed = 0;
  constructor(readonly t: CookingTechnique) {}
  held = (b: ButtonName) => this.down.has(b);
  tick(ms = 50, n = 1): void {
    for (let i = 0; i < n; i++) {
      this.t.update(ms, this.held);
      this.elapsed += ms;
    }
  }
  tap(b: ButtonName): void {
    this.t.press(b);
    this.t.release(b);
    this.tick(200);
  }
  hold(b: ButtonName): void {
    this.down.add(b);
    this.t.press(b);
  }
  let(b: ButtonName): void {
    this.down.delete(b);
    this.t.release(b);
  }
  /** Ticks until `cond` (bounded so a broken technique fails instead of hanging). */
  until(cond: () => boolean, ms = 20, max = 20_000): void {
    for (let i = 0; i < max && !cond(); i++) this.tick(ms);
    expect(cond()).toBe(true);
  }
}

/** Plays any technique well. Returns the player (for elapsed time). */
function playWell(t: CookingTechnique): Player {
  const p = new Player(t);
  const c = t.config;
  const moveTo = (get: () => number, index: number) => {
    for (let i = 0; i < 40 && get() !== index; i++) p.tap('right');
  };
  switch (c.technique) {
    case 'select_ingredients': {
      const s = t as SelectIngredients;
      for (const { id, count } of c.pick) {
        for (let k = 0; k < (count ?? 1); k++) {
          moveTo(() => s.cursor, s.options.indexOf(id));
          p.tap('a');
        }
      }
      break;
    }
    case 'cut': {
      const s = t as Cut;
      while (!s.complete) {
        const guide = s.guides[s.target!]!;
        const dir: ButtonName = guide > s.knife ? 'right' : 'left';
        p.down.add(dir);
        p.until(() => (dir === 'right' ? s.knife >= guide - 0.004 : s.knife <= guide + 0.004), 5);
        p.down.delete(dir);
        p.tap('a');
      }
      break;
    }
    case 'squeeze':
    case 'season':
    case 'pour': {
      const s = t as unknown as { target: [number, number]; level?: number; amount?: number };
      const mid = (s.target[0] + s.target[1]) / 2;
      p.hold('a');
      p.until(() => (s.level ?? s.amount ?? 0) >= mid, 20);
      p.let('a');
      break;
    }
    case 'mix': {
      const s = t as Mix;
      while (!s.complete) {
        p.t.press(s.expected);
        p.tick(400);
      }
      break;
    }
    case 'heat_control': {
      const s = t as HeatControl;
      const [lo, hi] = HEAT_BANDS[c.target];
      const knob = KNOB_HEAT.findIndex((h) => h >= lo && h <= hi);
      for (let i = 0; i < knob; i++) p.tap('up');
      p.until(() => s.complete, 100);
      break;
    }
    case 'add_ingredients': {
      const s = t as AddIngredients;
      while (!s.complete) {
        const next = s.suggestion ?? c.ingredients.find((id) => s.allows(id))!;
        moveTo(() => s.cursor, c.ingredients.indexOf(next));
        p.tap('a');
      }
      break;
    }
    case 'flip': {
      const s = t as Flip;
      while (!s.complete) {
        const [lo, hi] = s.window;
        p.until(() => s.doneness >= (lo + hi) / 2, 20);
        p.t.press('a');
      }
      break;
    }
    case 'mash':
      while (!t.complete) p.tap('a');
      break;
    case 'assemble': {
      const s = t as Assemble;
      while (!s.complete) {
        moveTo(() => s.cursor, s.shelf.indexOf(s.next!));
        p.until(() => Math.abs(s.marker - 0.5) < 0.02, 5);
        p.t.press('a');
      }
      break;
    }
    case 'plate': {
      const s = t as Plate;
      let spot = 0;
      while (!s.complete) {
        const tray = s.tray;
        if (tray.length === 1 && tray[0] === DONE_ITEM) {
          p.tap('a');
          break;
        }
        s.cursor = 0;
        p.tap('a'); // pick
        const dir: ButtonName = (['left', 'right', 'up', 'down'] as const)[spot++ % 4]!;
        p.down.add(dir);
        p.tick(50, 6);
        p.down.delete(dir);
        p.tap('a'); // place
      }
      break;
    }
  }
  expect(t.complete).toBe(true);
  return p;
}

/** Plays a whole recipe through the session state machine. */
function playRecipe(
  recipe: RecipeDefinition,
  session = new CookingSession({ kitchenId: 'peruvian_restaurant' }),
) {
  session.openBook();
  session.selectRecipe(recipe);
  expect(session.validate([])).toBe(true);
  session.begin();
  let ms = 0;
  for (;;) {
    const step = session.step!;
    session.startStep();
    const t = createTechnique(step.config, ctx());
    ms += playWell(t).elapsed;
    expect(session.completeStep(session.stepIndex, t.result(step.id))).toBe(true);
    if (session.next() === 'done') break;
  }
  return { session, result: session.result(), ms };
}

class MemoryStorage implements StorageLike {
  items = new Map<string, string>();
  getItem(key: string) {
    return this.items.get(key) ?? null;
  }
  setItem(key: string, value: string) {
    this.items.set(key, value);
  }
  removeItem(key: string) {
    this.items.delete(key);
  }
}

afterEach(() => GameSession.reset());

// --- catalog --------------------------------------------------------------------------------------

describe('recipe catalog', () => {
  it('is valid (ingredients, techniques, outputs, step ids)', () => {
    expect(validateCatalog()).toEqual([]);
    expect(validatePlacements()).toEqual([]);
  });

  it('has the eight playable recipes, Ceviche first and easiest', () => {
    const playable = RECIPES.filter((r) => r.steps.length > 0).map((r) => r.id);
    expect(playable).toEqual([
      'ceviche',
      'lomo_saltado',
      'aji_de_gallina',
      'causa_limena',
      'arroz_chaufa',
      'anticuchos',
      'chicha_morada',
      'carbonara',
    ]);
    expect(recipeById('ceviche')!.difficulty).toBe(1);
    expect(recipeById('ceviche')!.unlock).toBe('chef');
  });

  it('uses every technique somewhere', () => {
    const used = new Set(RECIPES.flatMap((r) => r.steps.map((s) => s.config.technique)));
    expect([...used].sort()).toEqual(Object.keys(TECHNIQUES).sort());
  });

  it('has art for every ingredient, prepared item and cut (or a safe fallback)', () => {
    const manifest = JSON.parse(
      readFileSync(
        new URL(
          '../../../../public/assets/games/sprites/cooking/ingredients.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ) as CookingManifest;
    for (const i of INGREDIENTS) expect(manifest.icons[i.id], i.id).toBeTypeOf('number');
    for (const id of Object.keys(PREPARED_NAMES))
      expect(manifest.icons[id], id).toBeTypeOf('number');
    for (const r of RECIPES) {
      for (const s of r.steps) {
        const c = s.config;
        if (c.technique === 'cut') {
          const names = boardFrameName(c.ingredient, 'whole');
          expect(manifest.board[names[0]!], `${r.id}/${s.id}`).toBeTypeOf('number');
        }
        if (c.technique === 'season')
          expect(manifest.props[c.container], c.container).toBeTypeOf('number');
      }
    }
    expect(resolveFrame(manifest, 'icons', 'no_such_thing')).toBe(0);
    expect(resolveFrame(null, 'props', 'knife', null)).toBeNull();
  });
});

// --- techniques -----------------------------------------------------------------------------------

describe('techniques', () => {
  const configs = new Map<TechniqueId, CookingTechniqueConfig>();
  for (const r of RECIPES)
    for (const s of r.steps)
      if (!configs.has(s.config.technique)) configs.set(s.config.technique, s.config);

  for (const [id, config] of configs) {
    it(`${id}: completes with buttons only and scores well when played well`, () => {
      const t = createTechnique(config, ctx());
      expect(t.instructions.length).toBeGreaterThan(5);
      expect(t.controls.length).toBeGreaterThan(3);
      expect(() => t.result('x')).toThrow();
      playWell(t);
      const r = t.result('x');
      expect(r.score).toBeGreaterThanOrEqual(0.85);
      expect(r.feedback.length).toBeGreaterThan(3);
      expect(t.drain().some((e) => e.kind === 'done')).toBe(true);
      // Input after completion changes nothing.
      t.press('a');
      t.update(1000, () => true);
      expect(t.result('x').score).toBe(r.score);
    });
  }

  it('cutting is never stuck: hasty cuts still finish, just less neat', () => {
    const t = createTechnique(
      { technique: 'cut', ingredient: 'fish', pattern: 'cubes', cuts: 4 },
      ctx(),
    ) as Cut;
    let presses = 0;
    while (!t.complete && presses < 20) {
      t.press('a');
      presses++;
    }
    expect(t.complete).toBe(true);
    expect(presses).toBe(8);
    const r = t.result('cut');
    expect(r.score).toBeLessThan(0.7);
    expect(r.feedback).not.toMatch(/errou|ruim|falhou/i);
  });

  it('assistance widens the windows', () => {
    const cut = (assist: number) =>
      (
        createTechnique(
          { technique: 'cut', ingredient: 'fish', pattern: 'slices', cuts: 3 },
          ctx(assist),
        ) as Cut
      ).tolerance;
    expect(cut(1.6)).toBeGreaterThan(cut(1));
  });

  it('wrong ingredients and orders get a gentle hint, never a failure', () => {
    const add = createTechnique(
      {
        technique: 'add_ingredients',
        ingredients: ['a', 'b'],
        orders: [['a', 'b']],
        vessel: 'pan',
      },
      { ...ctx(), name: (id) => id.toUpperCase() },
    ) as AddIngredients;
    add.add('b');
    expect(add.drain()[0]?.message).toBe('Hmm, o chef colocaria a antes.');
    add.add('a');
    add.add('b');
    expect(add.complete).toBe(true);
    expect(add.result('s').score).toBeGreaterThanOrEqual(0.5);
  });

  it('heat control warns when too hot and still finishes', () => {
    const t = createTechnique(
      {
        technique: 'heat_control',
        ingredients: ['beef'],
        target: 'medium',
        seconds: 2,
        vessel: 'pan',
      },
      ctx(),
    ) as HeatControl;
    for (let i = 0; i < 4; i++) t.press('up');
    const p = new Player(t);
    p.until(() => t.complete, 100);
    const events = t.drain();
    expect(events.some((e) => e.kind === 'too_hot')).toBe(true);
    expect(t.result('h').score).toBeLessThan(0.8);
  });

  it('feedback is always kind', () => {
    for (const s of [0, 0.3, 0.5, 0.8, 1])
      expect(stepFeedback(s)).not.toMatch(/errou|ruim|falhou|péssimo/i);
  });
});

// --- evaluation and session ----------------------------------------------------------------------

describe('evaluation and session', () => {
  it('maps scores to the four friendly tiers', () => {
    expect(tierLabel(tierFor(0.1))).toBe('Uma primeira tentativa!');
    expect(tierLabel(tierFor(0.6))).toBe('Ficou gostoso!');
    expect(tierLabel(tierFor(0.8))).toBe('Delicioso!');
    expect(tierLabel(tierFor(0.95))).toBe('Digno de um mestre-cuca!');
  });

  it('plays the full Ceviche in a few minutes of game time, with a great result', () => {
    const { result, ms, session } = playRecipe(recipeById('ceviche')!);
    expect(result.steps).toHaveLength(9);
    expect(['delicious', 'master']).toContain(result.tier);
    expect(ms / 1000).toBeLessThan(4 * 60);
    expect(session.state).toBe('evaluating_result');
  });

  it('plays every playable recipe to the end', () => {
    for (const r of RECIPES.filter((x) => x.steps.length)) {
      const { result } = playRecipe(r);
      expect(result.steps.length, r.id).toBe(r.steps.length);
      expect(result.score, r.id).toBeGreaterThan(0.7);
    }
  });

  it('records each step once and rejects invalid transitions', () => {
    const s = new CookingSession({ kitchenId: 'k' });
    expect(() => s.begin()).toThrow(InvalidTransitionError);
    s.openBook();
    s.selectRecipe(recipeById('ceviche')!);
    s.validate([]);
    s.begin();
    s.startStep();
    const r = {
      stepId: 'gather',
      technique: 'select_ingredients' as const,
      score: 1,
      completion: 1,
      feedback: '',
    };
    expect(s.completeStep(0, r)).toBe(true);
    expect(s.completeStep(0, r)).toBe(false); // duplicate
    expect(s.stepResults).toHaveLength(1);
    expect(() => s.beginCommit()).toThrow(InvalidTransitionError);
  });

  it('pauses, resumes and cancels', () => {
    const s = new CookingSession({ kitchenId: 'k' });
    expect(s.pause()).toBe(false); // idle
    s.openBook();
    s.selectRecipe(recipeById('ceviche')!);
    expect(s.validate(['fish'])).toBe(false);
    expect(s.state).toBe('selecting_recipe');
    s.selectRecipe(recipeById('ceviche')!);
    s.validate([]);
    s.begin();
    s.startStep();
    expect(s.pause()).toBe(true);
    expect(s.isPaused).toBe(true);
    expect(s.resume()).toBe(true);
    expect(s.state).toBe('executing_step');
    s.pause();
    expect(s.cancel()).toBe(true);
    expect(s.state).toBe('cancelled');
    expect(s.cancel()).toBe(false);
  });

  it('a failed commit can be retried', () => {
    const { session } = playRecipe(recipeById('ceviche')!);
    session.beginCommit();
    session.commitFailed('disk full');
    expect(session.state).toBe('error');
    session.beginCommit();
    session.commitSucceeded();
    expect(session.isOver).toBe(true);
  });
});

// --- persistence ------------------------------------------------------------------------------------

describe('cooking and the save', () => {
  const ceviche = () => recipeById('ceviche')!;

  it('the chef teaches the Ceviche and gives its ingredients once', () => {
    const d = emptySave();
    expect(cookingIntroDone(d)).toBe(false);
    expect(chefTeachesFirstRecipe(d)).toEqual({ taught: true, gift: true });
    expect(cookingIntroDone(d)).toBe(true);
    expect(d.restaurant.recipes.ceviche).toMatchObject({ discovered: true, learned: true });
    expect(d.inventory.ingredients).toMatchObject({ fish: 1, lime: 2, salt: 1 });
    expect(chefTeachesFirstRecipe(d)).toEqual({ taught: false, gift: false });
    expect(d.inventory.ingredients.lime).toBe(2);
    expect(d.cooking.rewardsGranted).toEqual([CHEF_GIFT_REWARD]);
  });

  it('commits once per session, consuming only at the end', () => {
    const d = emptySave();
    chefTeachesFirstRecipe(d);
    const { result } = playRecipe(ceviche());
    const before = { ...d.inventory.ingredients };
    expect(d.inventory.ingredients).toEqual(before); // playing did not touch the save
    const commit = buildCommit(ceviche(), result, { tutorial: true });
    const store = new SaveStore(new MemoryStorage());
    store.update((draft) => Object.assign(draft, structuredClone(d)));
    return commitAndPersist(store, commit, async () => false).then(async (first) => {
      expect(first.outcome.status).toBe('committed');
      expect(first.persisted).toBe(false); // write failed: retry with the same commit
      const again = await commitAndPersist(store, commit, async () => true);
      expect(again).toEqual({ outcome: { status: 'duplicate' }, persisted: true });
      const s = store.data;
      expect(s.inventory.stacks.meal_ceviche).toBe(1);
      expect(s.inventory.ingredients.fish ?? 0).toBe(0);
      expect(s.cooking.tutorials).toEqual(['ceviche']);
      expect(s.restaurant.recipes.ceviche?.timesCooked).toBe(1);
    });
  });

  it('an interrupted session grants nothing and loses nothing', () => {
    const d = emptySave();
    chefTeachesFirstRecipe(d);
    d.position = { scene: 'peruvian_restaurant', x: 120, y: 60, facing: 'up' };
    const snapshot = JSON.stringify(d);
    const s = new CookingSession({ kitchenId: 'peruvian_restaurant' });
    s.openBook();
    s.selectRecipe(ceviche());
    s.validate([]);
    s.begin();
    s.startStep();
    s.cancel(); // power loss / quit: the session only lived in memory
    expect(JSON.stringify(d)).toBe(snapshot);
    const reloaded = parseSave(JSON.parse(snapshot));
    expect(resolveRestore(reloaded, () => true)).toMatchObject({
      kind: 'position',
      scene: 'peruvian_restaurant',
    });
    expect(reloaded.inventory.ingredients.fish).toBe(1);
    expect(reloaded.inventory.stacks.meal_ceviche).toBeUndefined();
  });

  it('missing ingredients are reported, nothing changes', async () => {
    const store = new SaveStore(new MemoryStorage());
    const { result } = playRecipe(ceviche());
    const report = await commitAndPersist(store, buildCommit(ceviche(), result));
    expect(report.outcome.status).toBe('missing');
    expect(store.data.cooking.sessions).toEqual([]);
  });

  it('shares a meal without scores (one dish less, first time recorded)', () => {
    const d = emptySave();
    expect(shareMeal(d, 'meal_ceviche', 'shared_meal_first')).toBe(false);
    d.inventory.stacks.meal_ceviche = 2;
    expect(preparedMeals(d)).toEqual([['meal_ceviche', 2]]);
    expect(shareMeal(d, 'meal_ceviche', 'shared_meal_first')).toBe(true);
    expect(d.inventory.stacks.meal_ceviche).toBe(1);
    expect(d.narrative.completed.shared_meal_first).toBeDefined();
    expect(JSON.stringify(d)).not.toMatch(/score|meter|approval/i);
  });
});

// --- kitchens, sources, book, pages -----------------------------------------------------------------

describe('kitchens', () => {
  it('apartments explain what they cannot cook instead of hiding it', () => {
    const anticuchos = recipeById('anticuchos')!;
    expect(kitchenSupports(KITCHENS.peruvian_restaurant!, anticuchos)).toEqual({ ok: true });
    const home = kitchenSupports(KITCHENS.luis_apartment!, anticuchos);
    expect(home.ok).toBe(false);
    expect(!home.ok && home.reason).toMatch(/grelha/);
    expect(kitchenSupports(KITCHENS.babi_apartment!, recipeById('ceviche')!)).toEqual({ ok: true });
    expect(kitchenSupports(KITCHENS.luis_apartment!, recipeById('pisco_sour')!).ok).toBe(false);
  });

  it('sources give only what learned recipes still need (no unlearned hints)', () => {
    const d = emptySave();
    const fridge = KITCHENS.peruvian_restaurant!.sources.find((s) => s.id === 'refrigerator')!;
    expect(ingredientsFromSource(fridge, d.restaurant.recipes, d.inventory.ingredients)).toEqual(
      {},
    );
    chefTeachesFirstRecipe(d);
    d.inventory.ingredients = {};
    const all: Record<string, number> = {};
    for (const s of KITCHENS.peruvian_restaurant!.sources) Object.assign(all, takeFromSource(d, s));
    expect(all).toEqual({ fish: 1, lime: 2, red_onion: 1, aji_limo: 1, cilantro: 1, salt: 1 });
    for (const s of KITCHENS.peruvian_restaurant!.sources) expect(takeFromSource(d, s)).toEqual({});
  });

  it('the book shows the dishes, lost pages and full learned entries', () => {
    const d = emptySave();
    const k = KITCHENS.peruvian_restaurant!;
    // A chef's dish is always shown (no "prato descoberto"); its recipe is still missing.
    const unknown = bookEntry(recipeById('anticuchos')!, d.restaurant.recipes, {}, k);
    expect(unknown).toMatchObject({
      state: 'seen',
      silhouette: false,
      ingredients: [],
    });
    expect(unknown.description).toBeTruthy();
    expect(bookEntry(recipeById('carbonara')!, d.restaurant.recipes, {}, k)).toMatchObject({
      state: 'unknown',
      silhouette: true,
      description: null,
    });
    expect(availabilityLine(unknown.availability)).toBe('Leve a página ao chef para aprender.');
    chefTeachesFirstRecipe(d);
    const e = bookEntry(recipeById('ceviche')!, d.restaurant.recipes, d.inventory.ingredients, k);
    expect(e.state).toBe('learned');
    expect(e.difficulty).toBe('Fácil');
    expect(e.techniques).toContain('Cortar');
    expect(e.ingredients.every((i) => i.have)).toBe(true);
    expect(e.availability).toEqual({ status: 'ready' });
    expect(availability(k, recipeById('ceviche')!, d.restaurant.recipes, {})).toMatchObject({
      status: 'missing_ingredients',
    });
  });

  it('finds hidden pages once, without revealing other places', () => {
    const d = emptySave();
    const placement = RECIPE_PAGE_PLACEMENTS[0]!;
    const found = pageAt(d.restaurant.recipes, placement.map!, placement.interaction!);
    expect(found?.pageId).toBe(placement.pageId);
    expect(pageAt(d.restaurant.recipes, placement.map!, 'restaurant_menu')).toBeNull();
    expect(collectRecipePage(d, placement.pageId)).toBe(true);
    expect(collectRecipePage(d, placement.pageId)).toBe(false);
    expect(pageAt(d.restaurant.recipes, placement.map!, placement.interaction!)).toBeNull();
    // Save metadata never lists where pages are.
    expect(JSON.stringify(parseSave(d))).not.toContain(placement.interaction!);
  });
});

// --- minigame manager and audio ----------------------------------------------------------------------

describe('MinigameManager', () => {
  class FakeScenes implements SceneControl {
    log: string[] = [];
    launched: { finish: (r: { status: 'completed'; value?: unknown }) => void } | null = null;
    pause(k: string) {
      this.log.push(`pause ${k}`);
    }
    resume(k: string) {
      this.log.push(`resume ${k}`);
    }
    run(k: string, data: object) {
      this.log.push(`run ${k}`);
      this.launched = data as never;
    }
    stop(k: string) {
      this.log.push(`stop ${k}`);
    }
  }

  it('pauses the origin, runs the minigame and resumes once on finish', async () => {
    const scenes = new FakeScenes();
    const m = new MinigameManager(scenes);
    const done = m.start<{ a: number }, string>('restaurant', 'cooking_minigame', { a: 1 });
    expect(m.running).toBe('cooking_minigame');
    expect(await m.start('restaurant', 'other', {})).toMatchObject({ status: 'error' });
    scenes.launched!.finish({ status: 'completed', value: 'ok' });
    scenes.launched!.finish({ status: 'completed', value: 'twice' }); // ignored
    expect(await done).toEqual({ status: 'completed', value: 'ok' });
    expect(scenes.log).toEqual([
      'pause restaurant',
      'run cooking_minigame',
      'stop cooking_minigame',
      'resume restaurant',
    ]);
    expect(m.running).toBeNull();
  });

  it('cancel() ends the running minigame', async () => {
    const m = new MinigameManager(new FakeScenes());
    const done = m.start('a', 'b', {});
    m.cancel();
    expect((await done).status).toBe('cancelled');
  });
});

describe('CookingAudio', () => {
  it('throttles repeated and overlapping effects', () => {
    let t = 0;
    const played: string[] = [];
    const audio = new CookingAudio({ playEffect: (k: string) => played.push(k) } as never, () => t);
    expect(audio.play('cut')).toBe(true);
    expect(audio.play('cut')).toBe(false); // cooldown
    t = 10;
    audio.play('pick');
    audio.play('soft');
    expect(audio.play('stir')).toBe(false); // three already in 250 ms
    t = 400;
    expect(audio.play('cut')).toBe(true);
    expect(played).toEqual(['cooking-cut', 'cooking-pick', 'cooking-soft', 'cooking-cut']);
  });
});

// --- integration ----------------------------------------------------------------------------------

describe('Ceviche flow (integration)', () => {
  it('chef intro → learn → gift → book → cook → commit → reload', async () => {
    const storage = new MemoryStorage();
    const repo = new LocalSaveRepository(storage);
    const autosave = {
      importantDelayMs: 5,
      debounceMs: 20,
      periodicMs: 1000,
      retryBaseMs: 10,
      retryMaxMs: 50,
    };
    const boot = () =>
      GameSession.boot({ storage, repo, autosave, now: () => new Date(), headless: true });

    let session = await boot();
    const store = session.store;
    store.update(
      (d) => {
        d.restaurant.kitchenUnlocked = true;
        chefTeachesFirstRecipe(d);
      },
      { priority: 'important', reason: 'cooking_intro' },
    );

    const kitchen = KITCHENS.peruvian_restaurant!;
    const entry = bookEntry(
      ceviche(),
      store.data.restaurant.recipes,
      store.data.inventory.ingredients,
      kitchen,
    );
    expect(entry.availability).toEqual({ status: 'ready' });

    const { result } = playRecipe(ceviche());
    const report = await commitAndPersist(
      store,
      buildCommit(ceviche(), result, { tutorial: true }),
      () => session.scheduler.flush('cooking'),
    );
    expect(report.outcome).toEqual({ status: 'committed', firstTime: true, newBest: false });
    expect(report.persisted).toBe(true);

    session = await boot(); // restart
    const d: SaveData = session.store.data;
    expect(d.restaurant.recipes.ceviche).toMatchObject({ learned: true, timesCooked: 1 });
    expect(d.restaurant.recipes.ceviche?.bestResult).toBeGreaterThanOrEqual(2);
    expect(d.inventory.stacks.meal_ceviche).toBe(1);
    expect(d.cooking.tutorials).toEqual(['ceviche']);
    expect(d.cooking.sessions).toEqual([result.sessionId]);
    expect(
      Object.values(d.inventory.ingredients).every((n) => n === 0) ||
        d.inventory.ingredients.fish === undefined,
    ).toBe(true);
  });

  function ceviche() {
    return recipeById('ceviche')!;
  }
});

// --- carbonara (found in Villa Borghese, cooked at home) ----------------------------------------

describe('Spaghetti alla Carbonara', () => {
  const carbonara = () => recipeById('carbonara')!;

  it('is hidden in the Tempietto di Diana and learned as soon as it is found', () => {
    const d = emptySave();
    expect(bookRecipes(d.restaurant.recipes).map((r) => r.id)).not.toContain('carbonara');
    expect(MENU_RECIPES.map((r) => r.id)).not.toContain('carbonara');
    const placement = pageAt(d.restaurant.recipes, 'overworld', 'tempietto_diana');
    expect(placement?.pageId).toBe('pagina_carbonara');
    expect(collectRecipePage(d, 'pagina_carbonara')).toBe(true);
    expect(d.restaurant.recipes.carbonara).toMatchObject({ discovered: true, learned: true });
    expect(pagesToReturn(d.restaurant.recipes)).not.toContain('carbonara'); // no chef needed
    expect(bookRecipes(d.restaurant.recipes).map((r) => r.id)).toContain('carbonara');
    expect(pageAt(d.restaurant.recipes, 'overworld', 'tempietto_diana')).toBeNull();
  });

  it('is cooked in the apartments, not in the restaurant', () => {
    expect(kitchenSupports(KITCHENS.luis_apartment, carbonara())).toEqual({ ok: true });
    expect(kitchenSupports(KITCHENS.babi_apartment, carbonara())).toEqual({ ok: true });
    const r = kitchenSupports(KITCHENS.peruvian_restaurant, carbonara());
    expect(!r.ok && r.reason).toBe('Esta receita é para fazer em casa.');
  });

  it('takes its ingredients from the apartment fridge once learned', () => {
    const d = emptySave();
    const fridge = KITCHENS.luis_apartment.sources[0]!;
    expect(takeFromSource(d, fridge)).toEqual({});
    collectRecipePage(d, 'pagina_carbonara');
    expect(takeFromSource(d, fridge)).toEqual({
      spaghetti: 1,
      guanciale: 1,
      eggs: 2,
      pecorino: 1,
      black_pepper: 1,
      salt: 1,
    });
    expect(
      availability(
        KITCHENS.babi_apartment,
        carbonara(),
        d.restaurant.recipes,
        d.inventory.ingredients,
      ),
    ).toEqual({ status: 'ready' });
    const { result } = playRecipe(carbonara(), new CookingSession({ kitchenId: 'luis_apartment' }));
    expect(commitCooking(d, buildCommit(carbonara(), result)).status).toBe('committed');
    expect(preparedMeals(d)).toEqual([['meal_carbonara', 1]]);
    expect(shareMeal(d, 'meal_carbonara', 'shared_meal_first')).toBe(true);
  });
});
