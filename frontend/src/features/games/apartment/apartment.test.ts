import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { parseNpcObjects } from '../characters/npcs';
import {
  objectClass,
  parseOverworld,
  reachableTiles,
  type RawTiledObject,
} from '../overworld/world';
import { emptySave, parseSave, SaveStore, type StorageLike } from '../state/save';
import {
  APARTMENT_MAP,
  APARTMENT_SHEETS,
  FRIDGE_ITEMS,
  FRIDGE_ITEM_IDS,
  FX_FRAMES,
  MIRROR_FRAME,
  MIRROR_VAMPIRE_EPILOGUE,
  TV_FRAMES,
  TV_PROGRAM_IDS,
  TV_VAMPIRE_EXCLUSIVE,
  mirrorGreeting,
  timeOfDay,
  tvReaction,
} from './content';
import { APARTMENT_LAYERS, isResidentCat, parseCatSpots, parseSeats, seatFor } from './model';

// --- save -------------------------------------------------------------------------------

class MemoryStorage implements StorageLike {
  readonly items = new Map<string, string>();
  getItem(key: string): string | null {
    return this.items.get(key) ?? null;
  }
  setItem(key: string, value: string): void {
    this.items.set(key, value);
  }
}

describe('save store', () => {
  const at = () => new Date('2026-11-27T12:00:00Z');
  // emptySave() gets a fresh saveId and timestamps: compare everything else.
  const content = (save: ReturnType<typeof emptySave>) => ({ ...save, meta: null });

  it('sanitises unknown or broken data', () => {
    expect(content(parseSave(null))).toEqual(content(emptySave()));
    expect(content(parseSave('nope'))).toEqual(content(emptySave()));
    const parsed = parseSave({
      player: { outfit: 'russian', accessories: { cap: true, sunglasses: 'yes' } },
      memories: { mirror_photo: '2026-01-01', broken_memory: 'x', future_memory: '2026-02-01' },
      apartment: { bowlFull: true, litterCleaned: -3, dishesWashed: 2.7 },
      visits: { babi: 1 },
    });
    expect(parsed.player).toMatchObject({ outfit: 'russian', accessories: { cap: true } });
    // v1 memory stamps migrate to progress entries; unknown ids are kept (content may be added later).
    expect(parsed.memories.mirror_photo).toMatchObject({ at: '2026-01-01', notified: true });
    expect(Object.keys(parsed.memories).sort()).toEqual(['future_memory', 'mirror_photo']);
    expect(parsed.apartment).toEqual({
      bowlFull: true,
      washerOn: false,
      litterCleaned: 0,
      dishesWashed: 2,
    });
    expect(parsed.visits.babi).toBe(false);
  });

  it('discovers a memory only once and persists it', () => {
    const storage = new MemoryStorage();
    const store = new SaveStore(storage, 'k', at);
    expect(store.discoverMemory('mirror_photo')).toBe(true);
    expect(store.discoverMemory('mirror_photo')).toBe(false);
    expect(store.unlockAchievement('dish_warrior')).toBe(true);
    expect(store.unlockAchievement('dish_warrior')).toBe(false);
    const reloaded = new SaveStore(storage, 'k', at);
    expect(reloaded.isMemoryDiscovered('mirror_photo')).toBe(true);
    expect(reloaded.isMemoryDiscovered('shower_song')).toBe(false);
    expect(reloaded.data.memories.mirror_photo).toEqual({
      at: '2026-11-27T12:00:00.000Z',
      order: 1,
      notified: false,
      viewed: false,
    });
    expect(reloaded.data.achievements.dish_warrior).toBeDefined();
  });

  it('keeps working when storage throws', () => {
    const broken: StorageLike = {
      getItem: () => {
        throw new Error('blocked');
      },
      setItem: () => {
        throw new Error('quota');
      },
    };
    const store = new SaveStore(broken, 'k', at);
    expect(content(store.data)).toEqual(content(emptySave()));
    expect(() => store.update((d) => (d.apartment.bowlFull = true))).not.toThrow();
    expect(store.data.apartment.bowlFull).toBe(true);
    expect(new SaveStore(null, 'k', at).discoverMemory('shower_song')).toBe(true);
  });

  it('ignores corrupt JSON', () => {
    const storage = new MemoryStorage();
    storage.setItem('k', '{not json');
    expect(content(new SaveStore(storage, 'k', at).data)).toEqual(content(emptySave()));
  });
});

// --- content ------------------------------------------------------------------------------

describe('apartment content', () => {
  it('greets in the mirror according to the outfit', () => {
    expect(mirrorGreeting(false)).toBe('Pronto para mais uma aventura!');
    expect(mirrorGreeting(true)).toBe('Estranho... não consigo ver meu reflexo.');
    expect(MIRROR_VAMPIRE_EPILOGUE).toBe(
      'Até um vampiro encontra seu reflexo em certas companhias.',
    );
  });

  it('gives the vampire his exclusive TV line', () => {
    expect(tvReaction('vampire', true, 0.3)).toBe(TV_VAMPIRE_EXCLUSIVE);
    for (const program of TV_PROGRAM_IDS) {
      for (const roll of [0, 0.5, 0.999]) {
        const line = tvReaction(program, false, roll);
        expect(line).not.toBe('');
        expect(line).not.toBe(TV_VAMPIRE_EXCLUSIVE);
      }
    }
  });

  it('tells day from night by the clock', () => {
    expect(timeOfDay(new Date(2026, 0, 1, 12))).toBe('day');
    expect(timeOfDay(new Date(2026, 0, 1, 6))).toBe('day');
    expect(timeOfDay(new Date(2026, 0, 1, 18))).toBe('day'); // sunset: still day on the balcony
    expect(timeOfDay(new Date(2026, 0, 1, 19))).toBe('night');
    expect(timeOfDay(new Date(2026, 0, 1, 2))).toBe('night');
  });

  it('describes every fridge item, including the wine warning', () => {
    for (const id of FRIDGE_ITEM_IDS) {
      expect(FRIDGE_ITEMS[id].name).not.toBe('');
      expect(FRIDGE_ITEMS[id].description).not.toBe('');
    }
    expect(FRIDGE_ITEMS.wine.description).toBe(
      'Vinho — consumir com cautela, especialmente em território italiano.',
    );
  });

  it('has sprite sheets whose size matches the frame lists', () => {
    const size = (url: string) => {
      const png = readFileSync(new URL('../../../../public/' + url, import.meta.url));
      return { w: png.readUInt32BE(16), h: png.readUInt32BE(20) };
    };
    const frames = (sheet: { url: string; frameWidth: number; frameHeight: number }) => {
      const { w, h } = size(sheet.url);
      return (w / sheet.frameWidth) * (h / sheet.frameHeight);
    };
    expect(frames(APARTMENT_SHEETS.fx)).toBeGreaterThanOrEqual(FX_FRAMES.length);
    expect(frames(APARTMENT_SHEETS.tv)).toBeGreaterThanOrEqual(TV_FRAMES.length);
    expect(frames(APARTMENT_SHEETS.fridge)).toBeGreaterThanOrEqual(FRIDGE_ITEM_IDS.length);
    expect(size(MIRROR_FRAME.url)).toEqual({ w: MIRROR_FRAME.size, h: MIRROR_FRAME.size });
  });
});

// --- the real exported map ------------------------------------------------------------------

interface TiledJson {
  width: number;
  height: number;
  tilewidth: number;
  layers: { name: string; type: string; data?: number[]; objects?: RawTiledObject[] }[];
}

const mapJson = JSON.parse(
  readFileSync(new URL('../../../../public/' + APARTMENT_MAP.url, import.meta.url), 'utf8'),
) as TiledJson;
const objectLayers = Object.fromEntries(
  mapJson.layers.filter((l) => l.type === 'objectgroup').map((l) => [l.name, l.objects ?? []]),
);
const world = parseOverworld(objectLayers);
const T = mapJson.tilewidth;

const INTERACTION_IDS = [
  'luis_wardrobe',
  'luis_mirror',
  'luis_television',
  'luis_sofa',
  'luis_bed',
  'luis_shower',
  'luis_fridge',
  'luis_stove',
  'luis_dining_table',
  'cat_food_bowl',
  'cat_litter_box',
  'luis_washing_machine',
  'luis_sink',
  'luis_toilet',
  'luis_balcony',
  'luis_guitar',
];

describe('apartment map', () => {
  it('has separate tile and object layers', () => {
    const names = mapJson.layers.map((l) => l.name);
    for (const layer of ['Floor', 'Walls', 'Furniture', 'AbovePlayer', 'Collisions']) {
      expect(names).toContain(layer);
    }
    for (const layer of Object.values(APARTMENT_LAYERS)) expect(names).toContain(layer);
  });

  it('has all 16 interactions with stable ids, plus the exit door', () => {
    const ids = world.interactions.map((i) => i.id);
    expect(ids.filter((id) => id !== 'luis_apartment_exit').sort()).toEqual(
      [...INTERACTION_IDS].sort(),
    );
    expect(ids).toContain('luis_apartment_exit');
  });

  it('reaches every interaction from the entrance', () => {
    const collisions = mapJson.layers.find((l) => l.name === 'Collisions')!.data!;
    const solid = collisions.map((gid) => gid !== 0);
    const spawn = world.spawns.find((s) => s.id === 'entrance')!;
    const reach = reachableTiles(solid, mapJson.width, mapJson.height, {
      tx: Math.floor(spawn.x / T),
      ty: Math.floor(spawn.y / T),
    });
    for (const interaction of world.interactions) {
      const s = interaction.shape;
      if (s.kind !== 'rect') throw new Error('expected rect');
      const x0 = Math.floor(s.x / T);
      const y0 = Math.floor(s.y / T);
      const x1 = Math.ceil((s.x + s.width) / T) - 1;
      const y1 = Math.ceil((s.y + s.height) / T) - 1;
      const neighbours: number[] = [];
      for (let x = x0; x <= x1; x++) {
        neighbours.push((y0 - 1) * mapJson.width + x, (y1 + 1) * mapJson.width + x);
      }
      for (let y = y0; y <= y1; y++) {
        neighbours.push(y * mapJson.width + x0 - 1, y * mapJson.width + x1 + 1);
      }
      expect(
        neighbours.some((n) => reach.has(n)),
        interaction.id,
      ).toBe(true);
    }
  });

  it('leads back to the overworld through the front door', () => {
    const exit = world.transitions.find((t) => t.targetScene === 'overworld');
    expect(exit).toMatchObject({ targetSpawn: 'luis_apartment', enabled: true });
  });

  it('places seats for Luís and Babi on real interactions', () => {
    const seats = parseSeats(objectLayers[APARTMENT_LAYERS.seats] ?? []);
    for (const id of ['luis_sofa', 'luis_bed', 'luis_dining_table', 'luis_balcony']) {
      expect(seatFor(seats, id, 'luis'), id).toBeDefined();
      expect(seatFor(seats, id, 'babi'), id).toBeDefined();
    }
    const ids = new Set(world.interactions.map((i) => i.id));
    for (const seat of seats) expect(ids.has(seat.interactionId)).toBe(true);
  });

  it('has cat spots to eat next to the bowl and to nap', () => {
    const spots = parseCatSpots(objectLayers[APARTMENT_LAYERS.catSpots] ?? []);
    expect(spots.filter((s) => s.kind === 'eat')).toHaveLength(2);
    expect(spots.some((s) => s.kind === 'sleep')).toBe(true);
  });

  it('lives with Tocheco and Virgílio; Babi only visits; Sirius stays outside', () => {
    const npcs = parseNpcObjects(objectLayers[APARTMENT_LAYERS.npcs] ?? []);
    const residents = npcs.filter((n) => !n.visitOnly).map((n) => n.characterId);
    expect(residents.sort()).toEqual(['tocheco', 'virgilio']);
    expect(residents.every(isResidentCat)).toBe(true);
    expect(npcs.find((n) => n.characterId === 'babi')?.visitOnly).toBe(true);
    expect(npcs.some((n) => n.characterId === 'sirius')).toBe(false);
    expect((objectLayers.NPCs ?? []).every((o) => objectClass(o) === 'npc')).toBe(true);
  });
});
