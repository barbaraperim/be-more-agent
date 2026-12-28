import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { RECIPE_PAGES } from '../peru/recipes';
import { collect } from '../unesp/model';
import {
  GameState,
  addItem,
  advanceObjective,
  affectionNodes,
  applyDungeonReset,
  beginEvent,
  commitCooking,
  completeEvent,
  completeMinigame,
  completeObjective,
  completeQuest,
  discoverMemory,
  isEventDone,
  pendingMemoryNotifications,
  removeItem,
  setOutfit,
  setWorldObject,
  startQuest,
  worldObjectState,
  DEFAULT_DUNGEON_RESET,
} from './actions';
import { AutosaveScheduler, type AutosaveConfig } from './autosave';
import { positionIsSafe, resolveRestore, START_SCENE } from './checkpoint';
import { CURRENT_SCHEMA_VERSION, migrateSave } from './migrations';
import {
  LocalSaveRepository,
  SaveConflictError,
  type SaveRepository,
  type WriteOptions,
} from './repository';
import { SAVE_KEY, SaveStore, emptySave, parseSave, type SaveData, type StorageLike } from './save';
import { GameSession, MESSAGES } from './session';
import { SETTINGS_KEY, SettingsStore } from './settings';
import { recoverSave, validateSave } from './validator';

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

/** A repository whose writes can be delayed or made to fail (power loss, full disk...). */
class TestRepository implements SaveRepository {
  readonly kind = 'local' as const;
  inner: LocalSaveRepository;
  fail = false;
  delays: number[] = [];
  written: { revision: number; reason: string }[] = [];
  constructor(readonly storage = new MemoryStorage()) {
    this.inner = new LocalSaveRepository(storage);
  }
  load(slot?: string) {
    return this.inner.load(slot);
  }
  async write(save: SaveData, options: WriteOptions, slot?: string) {
    const delay = this.delays.shift() ?? 0;
    if (delay) await new Promise((r) => setTimeout(r, delay));
    if (this.fail) throw new Error('disk full');
    await this.inner.write(save, options, slot);
    this.written.push({ revision: save.meta.revision, reason: options.reason });
  }
  quarantine(source: string, slot?: string) {
    return this.inner.quarantine(source, slot);
  }
  list() {
    return this.inner.list();
  }
  async loadSettings() {
    return null;
  }
  async writeSettings() {}
}

const FAST: AutosaveConfig = {
  importantDelayMs: 10,
  debounceMs: 50,
  periodicMs: 1000,
  retryBaseMs: 20,
  retryMaxMs: 100,
};
const now = () => new Date('2026-11-29T10:00:00Z');

async function boot(storage = new MemoryStorage(), repo = new TestRepository(storage)) {
  GameSession.reset();
  const session = await GameSession.boot({ storage, repo, autosave: FAST, now, headless: true });
  return { session, storage, repo };
}

afterEach(() => {
  GameSession.reset();
  vi.useRealTimers();
});

// --- persistence -------------------------------------------------------------------------------

describe('persistence', () => {
  it('saves and reloads every domain through a restart', async () => {
    const { session, storage, repo } = await boot();
    const gs = session.gameState;
    gs.transaction('everything', (d) => {
      d.position = { scene: 'overworld', x: 100, y: 200, facing: 'left' };
      d.checkpoint = { scene: 'overworld', spawn: 'luis_apartment', facing: 'down' };
      setOutfit(d, 'russian');
      d.exploration.locations.unesp = { at: '2026-11-29T09:00:00Z', order: 1, revealed: true };
      d.exploration.explored = 'ff00';
      discoverMemory(d, 'mirror_photo');
      startQuest(d, 'receitas_perdidas', 'falar_com_chef');
      completeObjective(d, 'receitas_perdidas', 'falar_com_chef', 'achar_paginas');
      addItem(d, 'lime', 3, 'ingredient');
      addItem(d, 'chave_arquivo', 1, 'unique');
      d.restaurant.recipes.ceviche = {
        discovered: true,
        pageRecovered: true,
        learned: true,
        timesCooked: 0,
        bestResult: null,
      };
      d.dungeon.doorsOpen.push('gate_labirinto');
      setWorldObject(d, 'unesp_library_dungeon', 'bau_tesouro', 'opened');
    });
    expect(await session.scheduler.flush()).toBe(true);

    // Restart: a new session reads the durable copy.
    const { session: again } = await boot(storage, repo);
    const d = again.store.data;
    expect(d.position).toEqual({ scene: 'overworld', x: 100, y: 200, facing: 'left' });
    expect(d.player.outfit).toBe('russian');
    expect(d.exploration.locations.unesp?.order).toBe(1);
    expect(d.exploration.explored).toBe('ff00');
    expect(d.memories.mirror_photo?.order).toBe(1);
    expect(d.quests.receitas_perdidas).toMatchObject({
      status: 'active',
      completedObjectives: ['falar_com_chef'],
      currentObjective: 'achar_paginas',
    });
    expect(d.inventory.ingredients.lime).toBe(3);
    expect(d.inventory.items).toEqual(['chave_arquivo']);
    expect(d.restaurant.recipes.ceviche?.pageRecovered).toBe(true);
    expect(d.dungeon.doorsOpen).toEqual(['gate_labirinto']);
    expect(worldObjectState(d, 'unesp_library_dungeon', 'bau_tesouro')).toBe('opened');
  });

  it('starts a new adventure with metadata and both outfits unlocked', () => {
    const save = emptySave(now());
    expect(save.version).toBe(CURRENT_SCHEMA_VERSION);
    expect(save.meta).toMatchObject({ revision: 0, playtimeMs: 0, createdAt: now().toISOString() });
    expect(save.meta.saveId.length).toBeGreaterThan(4);
    expect(save.player.unlockedOutfits).toEqual(['finn', 'russian']);
  });

  it('never stores settings or media in the adventure', () => {
    const json = JSON.stringify(emptySave());
    expect(json).not.toContain('settings');
    expect(json).not.toContain('personal/');
  });

  it('keeps settings apart: a new adventure does not reset them', async () => {
    const { session, storage } = await boot();
    session.settings.update({ masterVolume: 0.4, textSpeed: 'fast' });
    session.gameState.transaction('x', (d) => void addItem(d, 'lime', 1, 'ingredient'));
    await session.newGame();
    expect(session.store.data.inventory.ingredients).toEqual({});
    expect(new SettingsStore(storage).data).toMatchObject({ masterVolume: 0.4, textSpeed: 'fast' });
    expect(storage.getItem(SETTINGS_KEY)).toContain('"language":"pt-BR"');
  });
});

// --- consistency -----------------------------------------------------------------------------

describe('consistency', () => {
  it('repeated discovery never duplicates a memory, and notifications are tracked', () => {
    const d = emptySave();
    expect(discoverMemory(d, 'klimt_fan')).toBe(true);
    expect(discoverMemory(d, 'klimt_fan')).toBe(false);
    expect(Object.keys(d.memories)).toEqual(['klimt_fan']);
    expect(pendingMemoryNotifications(d)).toEqual(['klimt_fan']);
  });

  it('completing a quest twice grants its rewards once', () => {
    const d = emptySave();
    const reward = {
      id: 'pagina_ceviche',
      apply: (s: SaveData) => void addItem(s, 'pagina', 1, 'stack'),
    };
    startQuest(d, 'q');
    expect(completeQuest(d, 'q', [reward], ['q2'])).toBe(true);
    expect(completeQuest(d, 'q', [reward], ['q2'])).toBe(false);
    // Reloading the save and completing again still grants nothing new.
    const reloaded = parseSave(JSON.parse(JSON.stringify(d)));
    completeQuest(reloaded, 'q', [reward]);
    expect(reloaded.inventory.stacks.pagina).toBe(1);
    expect(reloaded.quests.q2?.status).toBe('available');
  });

  it("the princess's outfit and crown survive a reload, and bad values fall back", () => {
    const d = emptySave();
    expect(d.babiStyle).toEqual({ outfit: 'default', crown: false });
    d.babiStyle = { outfit: 'gown', crown: true };
    expect(parseSave(JSON.parse(JSON.stringify(d))).babiStyle).toEqual({
      outfit: 'gown',
      crown: true,
    });
    d.babiStyle = { outfit: 'frost', crown: false };
    expect(parseSave(JSON.parse(JSON.stringify(d))).babiStyle.outfit).toBe('frost');
    const broken = {
      ...JSON.parse(JSON.stringify(d)),
      babiStyle: { outfit: 'armadura', crown: 'sim' },
    };
    expect(parseSave(broken).babiStyle).toEqual({ outfit: 'default', crown: false });
  });

  it('objective counters complete once and never go past the target', () => {
    const d = emptySave();
    startQuest(d, 'livros', 'ler');
    advanceObjective(d, 'livros', 'ler', 3);
    advanceObjective(d, 'livros', 'ler', 3, 5);
    expect(d.quests.livros?.counters.ler).toBe(3);
    expect(d.quests.livros?.completedObjectives).toEqual(['ler']);
    expect(completeObjective(d, 'livros', 'ler')).toBe(false);
  });

  it('inventory: no negatives, unique items once, stacks capped', () => {
    const d = emptySave();
    expect(addItem(d, 'chave', 1, 'unique')).toBe(1);
    expect(addItem(d, 'chave', 1, 'unique')).toBe(0);
    expect(removeItem(d, 'lime', 1, 'ingredient')).toBe(false);
    addItem(d, 'lime', 2, 'ingredient');
    expect(removeItem(d, 'lime', 3, 'ingredient')).toBe(false);
    expect(d.inventory.ingredients.lime).toBe(2);
    expect(addItem(d, 'pao', 5000)).toBe(999);
    expect(addItem(d, 'pao', -4)).toBe(0);
  });

  it('an already collected recipe page is not collected again', () => {
    const d = emptySave();
    const page = RECIPE_PAGES[0]!;
    const item = {
      id: 'p',
      type: 'recipe_page' as const,
      itemId: '',
      recipeId: page.recipeId,
      roomId: '',
      x: 0,
      y: 0,
      enabled: true,
    };
    expect(collect(d, item)).toBe(true);
    expect(collect(d, item)).toBe(false);
    expect(d.dungeon.collected).toEqual(['p']);
  });

  it('cooking uses ingredients and records the dish in one consistent change', () => {
    const d = emptySave();
    const commit = {
      sessionId: 'cook_a',
      recipeId: 'ceviche',
      ingredients: [
        { id: 'fish', amount: 1 },
        { id: 'lime', amount: 2 },
      ],
      mealId: 'meal_ceviche',
      result: 2,
    };
    // Nothing available: nothing changes.
    expect(commitCooking(d, commit)).toEqual({ status: 'missing', missing: ['fish', 'lime'] });
    expect(d.restaurant.recipes).toEqual({});
    expect(d.cooking.sessions).toEqual([]);
    addItem(d, 'fish', 2, 'ingredient');
    addItem(d, 'lime', 4, 'ingredient');
    expect(commitCooking(d, commit)).toEqual({
      status: 'committed',
      firstTime: true,
      newBest: false,
    });
    expect(d.inventory.ingredients).toEqual({ fish: 1, lime: 2 });
    expect(d.inventory.stacks.meal_ceviche).toBe(1);
    expect(d.restaurant.recipes.ceviche).toMatchObject({ timesCooked: 1, bestResult: 2 });
    // The same session replayed (retry after a failed write): nothing twice.
    expect(commitCooking(d, commit)).toEqual({ status: 'duplicate' });
    expect(d.inventory.ingredients).toEqual({ fish: 1, lime: 2 });
    expect(d.inventory.stacks.meal_ceviche).toBe(1);
    // A new session with a better result.
    expect(commitCooking(d, { ...commit, sessionId: 'cook_b', result: 3 })).toEqual({
      status: 'committed',
      firstTime: false,
      newBest: true,
    });
    expect(d.restaurant.recipes.ceviche?.bestResult).toBe(3);
    expect(parseSave(JSON.parse(JSON.stringify(d))).cooking.sessions).toEqual(['cook_a', 'cook_b']);
  });

  it('one-time events: pending until completed, never replayed after', () => {
    const d = emptySave();
    beginEvent(d, 'chegada_babi');
    const afterCrash = parseSave(JSON.parse(JSON.stringify(d)));
    expect(afterCrash.narrative.pending).toEqual(['chegada_babi']); // can trigger again
    completeEvent(afterCrash, 'chegada_babi');
    expect(isEventDone(afterCrash, 'chegada_babi')).toBe(true);
    expect(beginEvent(afterCrash, 'chegada_babi')).toBe(false);
    expect(afterCrash.narrative.pending).toEqual([]);
  });

  it('minigames record runs and grant rewards once', () => {
    const d = emptySave();
    const rewards = [
      { id: 'primeira_vez', apply: (s: SaveData) => void addItem(s, 'trofeu', 1, 'unique') },
    ];
    expect(completeMinigame(d, 'sinuca', { score: 10, rewards })).toBe(true);
    expect(completeMinigame(d, 'sinuca', { score: 5, rewards })).toBe(false);
    expect(d.minigames.sinuca).toMatchObject({
      completions: 2,
      best: 10,
      rewardsGranted: ['primeira_vez'],
    });
    expect(d.inventory.items).toEqual(['trofeu']);
  });

  it('dungeon reset policy keeps permanent progress', () => {
    const d = emptySave();
    d.dungeon.switchesOn = ['interruptor_1', 'interruptor_2', 'alavanca'];
    d.dungeon.puzzlesSolved = ['simbolos'];
    d.dungeon.chestsOpened = ['bau'];
    applyDungeonReset(d, DEFAULT_DUNGEON_RESET, {
      interruptor_1: 'interruptores',
      interruptor_2: 'interruptores',
      alavanca: 'simbolos',
    });
    expect(d.dungeon.switchesOn).toEqual(['alavanca']);
    expect(d.dungeon.chestsOpened).toEqual(['bau']);
  });

  it('Rede de Afetos nodes are derived, not stored twice', () => {
    const d = emptySave();
    discoverMemory(d, 'cabaret_vinyl');
    startQuest(d, 'q');
    completeQuest(d, 'q');
    expect(affectionNodes(d)).toEqual([
      { kind: 'memory', id: 'cabaret_vinyl' },
      { kind: 'quest', id: 'q' },
    ]);
  });

  it('GameState facade emits events only for real changes', () => {
    const store = new SaveStore(null, 'k', now);
    const gs = new GameState(store);
    const events: string[] = [];
    gs.on((e) => events.push(e.type));
    const before = store.revision;
    expect(gs.startQuest('q')).toBe(true);
    expect(gs.startQuest('q')).toBe(false);
    expect(store.revision).toBe(before + 1); // no empty save for the repeat
    expect(gs.setPlayerOutfit('russian')).toBe(true);
    expect(events).toEqual(['quest_started', 'outfit_changed']);
  });
});

// --- autosave --------------------------------------------------------------------------------

describe('autosave', () => {
  beforeEach(() => vi.useFakeTimers());

  function setup() {
    const repo = new TestRepository();
    const store = new SaveStore(new MemoryStorage(), 'k', now);
    const scheduler = new AutosaveScheduler(store, repo, FAST);
    scheduler.start();
    return { repo, store, scheduler };
  }

  it('coalesces changes, prioritises important ones and ignores passive ones', async () => {
    const { repo, store } = setup();
    for (let i = 0; i < 5; i++) store.update((d) => void (d.apartment.dishesWashed = i));
    await vi.advanceTimersByTimeAsync(60);
    expect(repo.written).toHaveLength(1);
    store.update((d) => void (d.position = { scene: 'overworld', x: 1, y: 2, facing: 'up' }), {
      priority: 'passive',
    });
    await vi.advanceTimersByTimeAsync(200);
    expect(repo.written).toHaveLength(1); // passive: waits for the periodic save
    await vi.advanceTimersByTimeAsync(1000);
    expect(repo.written).toHaveLength(2);
    store.update((d) => void discoverMemory(d, 'shower_song'), { priority: 'important' });
    await vi.advanceTimersByTimeAsync(15);
    expect(repo.written).toHaveLength(3);
  });

  it('does not write when nothing changed', async () => {
    const { repo } = setup();
    await vi.advanceTimersByTimeAsync(5000);
    expect(repo.written).toHaveLength(0);
  });

  it('never overlaps writes, and an old write cannot overwrite a newer revision', async () => {
    const { repo, store, scheduler } = setup();
    repo.delays = [100];
    store.update((d) => void (d.apartment.dishesWashed = 1), { priority: 'important' });
    await vi.advanceTimersByTimeAsync(15); // write #1 in flight
    store.update((d) => void (d.apartment.dishesWashed = 2), { priority: 'important' });
    await vi.advanceTimersByTimeAsync(300);
    expect(repo.written.map((w) => w.revision)).toEqual([1, 2]);
    expect(scheduler.dirty).toBe(false);
    // A stale write (e.g. from another tab) is refused by the repository.
    const stale = structuredClone(store.data) as SaveData;
    stale.meta.revision = 1;
    await expect(repo.inner.write(stale, { reason: 'stale' })).rejects.toBeInstanceOf(
      SaveConflictError,
    );
  });

  it('keeps changes dirty when a write fails and retries', async () => {
    const { repo, store, scheduler } = setup();
    const statuses: string[] = [];
    scheduler.onStatus((e) => statuses.push(e.status));
    repo.fail = true;
    store.update((d) => void (d.visits.babi = true), { priority: 'important' });
    await vi.advanceTimersByTimeAsync(15);
    expect(scheduler.dirty).toBe(true);
    expect(statuses).toContain('failed');
    repo.fail = false;
    await vi.advanceTimersByTimeAsync(100);
    expect(scheduler.dirty).toBe(false);
    expect(statuses.at(-1)).toBe('saved');
  });

  it('manual save resolves only after the storage confirms', async () => {
    const { repo, store, scheduler } = setup();
    repo.delays = [80];
    store.update((d) => void (d.visits.babi = true), { priority: 'passive' });
    let done: boolean | null = null;
    void scheduler.saveManually().then((ok) => (done = ok));
    await vi.advanceTimersByTimeAsync(40);
    expect(done).toBeNull();
    await vi.advanceTimersByTimeAsync(60);
    expect(done).toBe(true);
    repo.fail = true;
    expect(await scheduler.saveManually()).toBe(false);
  });
});

// --- recovery & migrations --------------------------------------------------------------------

describe('recovery', () => {
  it('validates: corrupt, unsupported, and old saves that only lack fields', () => {
    expect(validateSave('{not json')).toMatchObject({ ok: false, reason: 'corrupt' });
    expect(validateSave('[]')).toMatchObject({ ok: false, reason: 'corrupt' });
    expect(validateSave('{"version":2}')).toMatchObject({ ok: false, reason: 'corrupt' });
    expect(validateSave('{"version":99,"meta":{"saveId":"x"}}')).toMatchObject({
      ok: false,
      reason: 'unsupported',
    });
    expect(validateSave('{"version":1}')).toMatchObject({ ok: true, migratedFrom: 1 });
  });

  it('recovers from the newest valid backup and reports corrupt copies', () => {
    const good = (rev: number) => {
      const s = emptySave();
      s.meta.revision = rev;
      return JSON.stringify(s);
    };
    const result = recoverSave([
      { source: 'primary', text: '{"version":2,"meta":{"saveId"' },
      { source: 'backup:1', text: 'garbage' },
      { source: 'backup:2', text: good(7) },
      { source: 'backup:3', text: good(3) },
    ]);
    expect(result).toMatchObject({
      status: 'recovered',
      source: 'backup:2',
      corrupt: ['primary', 'backup:1'],
    });
    expect(recoverSave([{ source: 'primary', text: null }])).toEqual({ status: 'empty' });
    expect(recoverSave([{ source: 'primary', text: 'x' }])).toEqual({
      status: 'unrecoverable',
      corrupt: ['primary'],
    });
  });

  it('boots from a backup after a corrupted save file, keeping the bad copy', async () => {
    const storage = new MemoryStorage();
    const repo = new TestRepository(storage);
    const first = await boot(storage, repo);
    first.session.gameState.transaction('a', (d) => void discoverMemory(d, 'mirror_photo'));
    await first.session.scheduler.flush();
    first.session.gameState.transaction('b', (d) => void discoverMemory(d, 'shower_song'));
    await first.session.scheduler.flush();
    // Power loss corrupts the primary and the journal.
    storage.setItem('bmo:be-more-affection:slot:main', '{"version":2,"me');
    storage.setItem(SAVE_KEY, '{oops');
    const { session } = await boot(storage, repo);
    expect(session.status).toBe('ready');
    expect(session.notices.map((n) => n.message)).toContain(MESSAGES.recovered);
    expect(Object.keys(session.store.data.memories)).toEqual(['mirror_photo']);
    expect([...storage.items.keys()].some((k) => k.includes(':corrupted:'))).toBe(true);
  });

  it('prefers the local journal when it is newer than the durable copy (crash between autosaves)', async () => {
    const storage = new MemoryStorage();
    const repo = new TestRepository(storage);
    const first = await boot(storage, repo);
    first.session.gameState.transaction('a', (d) => void addItem(d, 'lime', 1, 'ingredient'));
    await first.session.scheduler.flush();
    // Changed after the last durable write (journal only), then the device lost power.
    first.session.store.update((d) => void addItem(d, 'lime', 4, 'ingredient'), {
      priority: 'passive',
    });
    const { session } = await boot(storage, repo);
    expect(session.store.data.inventory.ingredients.lime).toBe(5);
  });

  it('never overwrites a save from a newer game version', async () => {
    const storage = new MemoryStorage();
    const future = JSON.stringify({ version: 99, meta: { saveId: 'abc12', revision: 3 } });
    storage.setItem('bmo:be-more-affection:slot:main', future);
    const { session, repo } = await boot(storage);
    expect(session.status).toBe('unsupported');
    expect(session.store.readOnly).toBe(true);
    session.store.update((d) => void (d.visits.babi = true), { priority: 'important' });
    expect(await session.scheduler.flush('test', { force: true })).toBe(false);
    expect(storage.getItem('bmo:be-more-affection:slot:main')).toBe(future);
    expect(repo.written).toEqual([]);
    expect(await session.newGame()).toBe(false);
  });

  it('shows a recovery state (no destruction) when nothing can be read', async () => {
    const storage = new MemoryStorage();
    storage.setItem('bmo:be-more-affection:slot:main', 'bad');
    storage.setItem('bmo:be-more-affection:slot:main:backup:1', 'bad too');
    const { session } = await boot(storage);
    expect(session.status).toBe('unrecoverable');
    expect(storage.getItem('bmo:be-more-affection:slot:main:backup:1')).toBe('bad too');
    expect(await session.startOverAfterFailure()).toBe(true);
    expect(session.status).toBe('ready');
  });

  it('new game backs the old adventure up first', async () => {
    const { session, storage } = await boot();
    session.gameState.transaction('a', (d) => void discoverMemory(d, 'klimt_fan'));
    const oldId = session.store.data.meta.saveId;
    await session.newGame();
    expect(session.store.data.meta.saveId).not.toBe(oldId);
    const backups = [1, 2, 3]
      .map((i) => storage.getItem(`bmo:be-more-affection:slot:main:backup:${i}`))
      .filter((t): t is string => Boolean(t))
      .map((t) => JSON.parse(t) as SaveData);
    expect(backups.some((b) => b.meta.saveId === oldId && b.memories.klimt_fan)).toBe(true);
  });
});

describe('new game while storage fails', () => {
  it('keeps the adventure on disk (and in memory) when the new one cannot be written', async () => {
    const { session, storage, repo } = await boot();
    session.gameState.transaction('a', (d) => void discoverMemory(d, 'klimt_fan'));
    expect(await session.scheduler.flush('test')).toBe(true);
    const oldId = session.store.data.meta.saveId;
    repo.fail = true;
    expect(await session.newGame()).toBe(false);
    // "Continuar" still has the old adventure, both in memory and in the journal.
    expect(session.store.data.meta.saveId).toBe(oldId);
    expect(session.store.data.memories.klimt_fan).toBeDefined();
    const journal = storage.getItem('bmo:be-more-affection:save');
    expect(journal && (JSON.parse(journal) as SaveData).meta.saveId).toBe(oldId);
    repo.fail = false;
    expect(await session.newGame()).toBe(true);
    expect(session.store.data.meta.saveId).not.toBe(oldId);
  });

  it('does not start over when the current adventure could not be saved first', async () => {
    const { session, repo } = await boot();
    repo.fail = true;
    session.gameState.transaction('a', (d) => void discoverMemory(d, 'klimt_fan'));
    const oldId = session.store.data.meta.saveId;
    expect(await session.newGame()).toBe(false);
    expect(session.store.data.meta.saveId).toBe(oldId);
    expect(session.store.data.memories.klimt_fan).toBeDefined();
  });
});

describe('migrations', () => {
  const v1 = {
    version: 1,
    player: { outfit: 'russian', accessories: { cap: true } },
    memories: { shower_song: '2026-11-02T10:00:00Z', mirror_photo: '2026-11-01T10:00:00Z' },
    exploration: {
      locations: { luis_apartment: { at: '2026-10-30T10:00:00Z', order: 1, revealed: true } },
      explored: 'ff',
    },
    restaurant: { kitchenUnlocked: true, recipes: {} },
    position: { scene: 'overworld', x: 10, y: 20, facing: 'up' },
    settings: { volume: 0.3, muted: true },
  };

  it('migrates v1 → v2 without losing progress', () => {
    const { data, from, to } = migrateSave(structuredClone(v1));
    expect([from, to]).toEqual([1, 2]);
    const save = parseSave(data);
    expect(save.version).toBe(2);
    expect(save.player.outfit).toBe('russian');
    expect(save.memories.mirror_photo).toMatchObject({ order: 1, notified: true });
    expect(save.memories.shower_song).toMatchObject({ order: 2 });
    expect(save.exploration.locations.luis_apartment?.revealed).toBe(true);
    expect(save.position).toEqual(v1.position);
    expect(save.meta.createdAt).toBe('2026-10-30T10:00:00Z');
    expect('settings' in save).toBe(false);
  });

  it('boots an old v1 journal: settings move to the settings store, backup before writing', async () => {
    const storage = new MemoryStorage();
    storage.setItem(SAVE_KEY, JSON.stringify(v1));
    const { session, repo } = await boot(storage);
    expect(session.settings.data).toMatchObject({ masterVolume: 0.3, muted: true });
    expect(session.store.data.player.outfit).toBe('russian');
    await session.scheduler.flush();
    // The migrated save reaches durable storage (the old copy is backed up by that write).
    expect(repo.written[0]?.reason).toBe('migration');
  });

  it('rejects unsupported future versions', () => {
    expect(() => migrateSave({ version: CURRENT_SCHEMA_VERSION + 1 })).toThrow();
  });
});

describe('checkpoints', () => {
  const exists = (k: string) =>
    ['overworld', 'luis_apartment_interior', 'unesp_library'].includes(k);

  it('uses the position, then the checkpoint, then the starting place', () => {
    const d = emptySave();
    expect(resolveRestore(d, exists)).toEqual({ kind: 'start', scene: START_SCENE });
    d.checkpoint = { scene: 'unesp_library', spawn: 'entrance', facing: 'up' };
    expect(resolveRestore(d, exists)).toMatchObject({ kind: 'checkpoint', spawn: 'entrance' });
    d.position = { scene: 'overworld', x: 5, y: 6, facing: 'down' };
    expect(resolveRestore(d, exists)).toMatchObject({ kind: 'position', scene: 'overworld' });
    // A removed map falls back, keeping all progress.
    d.position = { scene: 'removed_map', x: 5, y: 6, facing: 'down' };
    expect(resolveRestore(d, exists)).toMatchObject({ kind: 'checkpoint' });
    d.checkpoint = { scene: 'also_removed', spawn: 'x', facing: 'up' };
    expect(resolveRestore(d, exists)).toEqual({ kind: 'start', scene: START_SCENE });
  });

  it('rejects positions inside walls or off the map', () => {
    const map = { width: 160, height: 160, tileSize: 16 };
    const wall = (tx: number, ty: number) => tx === 2 && ty === 2;
    expect(positionIsSafe({ x: 40, y: 44 }, map, wall)).toBe(false);
    expect(positionIsSafe({ x: 72, y: 44 }, map, wall)).toBe(true);
    expect(positionIsSafe({ x: -1, y: 44 }, map, wall)).toBe(false);
  });

  it('the scene transition state survives: entering a map sets a checkpoint, never resets progress', () => {
    const store = new SaveStore(null, 'k', now);
    store.update((d) => void discoverMemory(d, 'mirror_photo'));
    store.update(
      (d) =>
        void (d.checkpoint = { scene: 'luis_apartment_interior', spawn: 'door', facing: 'up' }),
    );
    expect(store.data.memories.mirror_photo).toBeDefined();
    expect(store.data.checkpoint?.spawn).toBe('door');
  });
});

describe('BMO mode switching', () => {
  it('suspending flushes; coming back reuses the same session', async () => {
    const { session, repo } = await boot();
    session.gameState.transaction('x', (d) => void addItem(d, 'lime', 2, 'ingredient'), 'passive');
    expect(await session.suspend()).toBe(true);
    expect(repo.written.at(-1)?.reason).toBe('suspend');
    expect(await GameSession.boot()).toBe(session);
  });
});

// --- save slots --------------------------------------------------------------------------------

describe('save slots', () => {
  it('keeps the main slot on the original journal key and opens with the last slot played', async () => {
    const { journalKey, readActiveSlot, ACTIVE_SLOT_KEY } = await import('./slots');
    expect(journalKey('main')).toBe(SAVE_KEY);
    expect(journalKey('aventura2')).not.toBe(SAVE_KEY);
    const storage = new MemoryStorage();
    expect(readActiveSlot(storage)).toBe('main');
    storage.setItem(ACTIVE_SLOT_KEY, 'aventura2');
    expect(readActiveSlot(storage)).toBe('aventura2');
    storage.setItem(ACTIVE_SLOT_KEY, 'nope');
    expect(readActiveSlot(storage)).toBe('main');
  });

  it('switches between two independent adventures without touching the other one', async () => {
    const { session, storage, repo } = await boot();
    expect(session.slot).toBe('main');
    session.gameState.setPlayerOutfit('russian');
    session.store.update((d) => {
      d.player.lastLocation = 'luis_apartment';
      d.exploration.locations.luis_apartment = { at: d.meta.savedAt, order: 1, revealed: false };
    });

    const second = await GameSession.switchSlot('aventura2', {
      storage,
      repo,
      autosave: FAST,
      now,
      headless: true,
    });
    expect(second).not.toBe(session);
    expect(GameSession.current).toBe(second);
    expect(second.slot).toBe('aventura2');
    expect(second.hasProgress()).toBe(false);
    // The first adventure was saved on the way out and is still there.
    const main = await second.previewSlot('main');
    expect(main?.outfit).toBe('russian');
    expect(await second.previewSlot('aventura2')).toBeNull();

    await second.newGame();
    second.store.update((d) => {
      d.player.lastLocation = 'babi_apartment';
      d.exploration.locations.babi_apartment = { at: d.meta.savedAt, order: 1, revealed: false };
    });
    await second.scheduler.flush('test');

    // A restart opens the last slot played; the main slot is untouched.
    GameSession.reset();
    const again = await GameSession.boot({ storage, repo, autosave: FAST, now, headless: true });
    expect(again.slot).toBe('aventura2');
    expect(again.store.data.player.lastLocation).toBe('babi_apartment');
    const back = await GameSession.switchSlot('main', {
      storage,
      repo,
      autosave: FAST,
      now,
      headless: true,
    });
    expect(back.store.data.player.outfit).toBe('russian');
    expect(back.store.data.player.lastLocation).toBe('luis_apartment');
  });
});
