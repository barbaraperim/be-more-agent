import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { parseSeats } from '../apartment/model';
import { parseNpcSpots } from '../babi/model';
import { CHARACTERS, sheetsOf } from '../characters/registry';
import { parseOverworld, reachableTiles, type RawTiledObject } from '../overworld/world';
import { MEMORIES, memoriesAt, revisitableMemories } from '../state/memories';
import { MEMORY_IDS, emptySave, parseSave } from '../state/save';
import { parsePatrons, parseRoutes, tableSeats } from '../uba/model';
import { getLocation, locationOfScene } from '../worldmap/locations';
import {
  BABI_AT_RESTAURANT,
  CHEF_LINES,
  DATE_MEMORY,
  DATE_MEMORY_ID,
  DATE_TABLE_ID,
  LANDSCAPES,
  LIGHT_KINDS,
  LLAMA,
  MACHU_PICCHU,
  PERU_AUDIO,
  PERU_CAST_IDS,
  PERU_FX_FRAMES,
  PERU_IMAGES,
  PERU_LAYERS,
  PERU_LIGHT,
  PERU_MAP,
  PERU_ROLES,
  PERU_SHEETS,
  TEXTILES,
} from './content';
import { babiRestaurantSpots, parsePeruLights, parseStations, pickRestaurantSpot } from './model';
import { commitCooking } from '../state/actions';
import {
  COOKING_STATION_IDS,
  COOKING_STATIONS,
  INGREDIENTS,
  INGREDIENT_CATEGORIES,
  RECIPES,
  RECIPE_PAGES,
  addIngredients,
  discoverRecipe,
  ingredientById,
  learnRecipe,
  missingIngredients,
  pagesToReturn,
  recipeById,
  recipeProgress,
  recipeView,
  recoverPage,
  recipeEquipment,
} from './recipes';

const PUBLIC = '../../../../public/';

interface TiledJson {
  width: number;
  height: number;
  tilewidth: number;
  layers: { name: string; type: string; data?: number[]; objects?: RawTiledObject[] }[];
}

function readJson<T>(url: string): T {
  return JSON.parse(readFileSync(new URL(PUBLIC + url, import.meta.url), 'utf8')) as T;
}

const mapJson = readJson<TiledJson>(PERU_MAP.url);
const objectLayers = Object.fromEntries(
  mapJson.layers.filter((l) => l.type === 'objectgroup').map((l) => [l.name, l.objects ?? []]),
);
const objects = (name: string) => objectLayers[name] ?? [];
const world = parseOverworld({
  Locations: objects('Areas'),
  Interactive: objects('Interactive'),
  Transitions: objects('Transitions'),
  Spawns: objects('Spawns'),
});
const T = mapJson.tilewidth;
const W = mapJson.width;
const H = mapJson.height;
const solid = mapJson.layers.find((l) => l.name === 'Collisions')!.data!.map((g) => g !== 0);
const tileOf = (p: { x: number; y: number }) => Math.floor((p.y - 2) / T) * W + Math.floor(p.x / T);
const spawn = world.spawns.find((s) => s.id === 'entrance')!;
const start = { tx: Math.floor(spawn.x / T), ty: Math.floor(spawn.y / T) };
const reach = reachableTiles(solid, W, H, start);
const touches = (set: Set<number>, cells: number[]) =>
  cells.some((c) => [c, c - 1, c + 1, c - W, c + W].some((n) => set.has(n)));
const cellsOf = (b: { x: number; y: number; width: number; height: number }) => {
  const cells: number[] = [];
  for (let x = b.x; x < b.x + b.width; x += T) {
    for (let y = b.y; y < b.y + b.height; y += T) cells.push(tileOf({ x, y: y + 2 }));
  }
  return cells;
};

describe('Restaurante Peruano map', () => {
  it('is the peruvian_restaurant location, reached from the overworld', () => {
    expect(locationOfScene('peruvian_restaurant')?.id).toBe('peruvian_restaurant');
    const location = getLocation('peruvian_restaurant');
    expect(location?.name).toBe('Restaurante Peruano');
    expect(location?.arrival).toEqual({ scene: 'overworld', spawn: 'peruvian_restaurant' });
    expect(mapJson.tilewidth).toBe(16);
  });

  it('is made of separate tile and object layers (not one background image)', () => {
    const names = mapJson.layers.map((l) => l.name);
    for (const layer of [
      'Ground',
      'StoneFloor',
      'Walls',
      'Furniture',
      'Kitchen',
      'Decorations',
      'Plants',
      'Overhead',
      'Collisions',
      'Interactive',
      'Transitions',
      'Spawns',
      'NPCs',
      'NpcRoutes',
      'Seats',
      'NpcSpots',
      'CookingStations',
      'Lighting',
    ]) {
      expect(names).toContain(layer);
    }
  });

  it('has every interaction of the brief', () => {
    const ids = new Set(world.interactions.map((i) => i.id));
    for (const id of [
      'restaurant_menu',
      'peruvian_date_table',
      'machu_picchu_painting',
      'llama_wall',
      'peruvian_tv',
      'andean_textiles',
      'chef_recipe_book',
      'kitchen_door',
      'service_window',
      'cooking_station',
    ]) {
      expect(ids.has(id), id).toBe(true);
    }
    const stations = world.interactions
      .filter((i) => i.id === 'cooking_station')
      .map((i) => i.variant);
    expect(new Set(stations)).toEqual(new Set(COOKING_STATION_IDS));
    for (const t of world.interactions.filter((i) => i.id === 'andean_textiles')) {
      expect(TEXTILES[t.variant ?? '']).toBeDefined();
    }
  });

  it('reaches every interaction and the exit from the entrance', () => {
    for (const i of world.interactions) {
      expect(i.shape.kind, i.id).toBe('rect');
      const ok = touches(reach, cellsOf(i.shape as never));
      expect(ok, `${i.id}:${i.variant ?? ''}`).toBe(true);
    }
    expect(world.transitions).toHaveLength(1);
    expect(world.transitions[0]).toMatchObject({
      enabled: true,
      targetScene: 'overworld',
      targetSpawn: 'peruvian_restaurant',
    });
  });

  it('keeps the kitchen behind its door (closed at runtime until the chef talks)', () => {
    // Without the doorway the stations are unreachable: the cord there really closes it.
    const closed = solid.map((s, i) => s || i === 10 * W + 14 || i === 10 * W + 15);
    const outside = reachableTiles(closed, W, H, start);
    const kitchen = world.interactions.filter(
      (i) => i.id === 'cooking_station' && i.variant !== 'service_counter',
    );
    for (const k of kitchen)
      expect(touches(outside, cellsOf(k.shape as never)), k.variant).toBe(false);
    expect(solid[10 * W + 14]).toBe(false);
  });

  it('never spawns Luís inside furniture, walls or people', () => {
    expect(reach.has(tileOf(spawn))).toBe(true);
    for (const p of parsePatrons(objects(PERU_LAYERS.npcs), PERU_ROLES)) {
      expect(tileOf(p)).not.toBe(tileOf(spawn));
    }
  });

  it('seats Luís and Babi across from each other at the special table', () => {
    const seats = parseSeats(objects(PERU_LAYERS.seats));
    const { luis, babi } = tableSeats(seats, DATE_TABLE_ID);
    expect(luis && babi).toBeTruthy();
    expect(luis!.x).toBe(babi!.x);
    expect(luis!.y).toBeGreaterThan(babi!.y);
    expect([luis!.facing, babi!.facing]).toEqual(['up', 'down']);
    expect(touches(reach, [tileOf(luis!)])).toBe(true);
  });

  it('has the chef, the waiter, four customers, axis-aligned routes and Babi spots', () => {
    const cast = parsePatrons(objects(PERU_LAYERS.npcs), PERU_ROLES);
    expect(new Set(cast.map((p) => p.characterId))).toEqual(new Set(PERU_CAST_IDS));
    expect(cast.filter((p) => p.role.startsWith('customer')).every((p) => p.pose === 'sit')).toBe(
      true,
    );
    const routes = parseRoutes(objects(PERU_LAYERS.routes));
    for (const p of cast.filter((pp) => pp.route)) {
      const route = routes.get(p.route)!;
      expect(route.length).toBeGreaterThanOrEqual(3);
      route.forEach((a, i) => {
        const b = route[(i + 1) % route.length]!;
        expect(a.x === b.x || a.y === b.y, `${p.route} ${i}`).toBe(true);
      });
    }
    // The chef stays in the kitchen (behind the pass at most).
    const chef = routes.get(cast.find((p) => p.role === 'chef')!.route)!;
    expect(chef.every((r) => r.y < 11 * T)).toBe(true);
    const spots = parseNpcSpots(objects(PERU_LAYERS.npcSpots));
    expect(spots.map((s) => s.id).sort()).toEqual(
      ['cardapio', 'cozinha', 'decoracao', 'entrada', 'mesa_date'].sort(),
    );
  });

  it('has the cooking stations and static lights of known kinds', () => {
    const stations = parseStations(objects(PERU_LAYERS.stations));
    expect(stations.map((s) => s.id).sort()).toEqual([...COOKING_STATION_IDS].sort());
    const lights = parsePeruLights(objects(PERU_LAYERS.lighting));
    expect(lights.length).toBeGreaterThan(8);
    expect(lights.length).toBeLessThan(40);
    expect(new Set(lights.map((l) => l.kind)).size).toBe(Object.keys(LIGHT_KINDS).length);
  });
});

describe('Restaurante Peruano content', () => {
  it('uses the lines of the brief', () => {
    expect(CHEF_LINES.stories).toBe(
      'Uma receita guarda mais do que ingredientes. Guarda histórias, lugares e pessoas.',
    );
    expect(MACHU_PICCHU.description).toBe(
      'Uma paisagem distante. Talvez ainda existam muitas aventuras esperando por vocês.',
    );
    expect(LLAMA.text).toBe('Uma lhama observa silenciosamente suas escolhas gastronômicas.');
    expect(LANDSCAPES.map((l) => l.id)).toEqual([
      'machu_picchu',
      'vinicunca',
      'cusco',
      'lima',
      'andes',
    ]);
  });

  it('defines the memory "Visão de um date com o Luís" with local photos only', () => {
    expect(MEMORY_IDS).toContain(DATE_MEMORY_ID);
    const memory = MEMORIES[DATE_MEMORY_ID];
    expect(memory).toMatchObject({
      title: 'Visão de um date com o Luís',
      locationId: 'peruvian_restaurant',
      interactionId: 'peruvian_date_table',
      category: 'Memórias afetivas',
    });
    expect(memory.media?.aspect).toBeCloseTo(3 / 4);
    expect(memory.media?.urls.every((u) => u.startsWith('personal/'))).toBe(true);
    expect(memoriesAt('peruvian_restaurant')).toEqual([DATE_MEMORY_ID]);
    expect(revisitableMemories()).toContain(DATE_MEMORY_ID);
    expect(DATE_MEMORY.intro).toBe(
      'Por um instante, o guerreiro pôde enxergar o mundo pelos olhos da princesa.',
    );
    // The photos never go to version control.
    const ignore = readFileSync(new URL('../../../../../.gitignore', import.meta.url), 'utf8');
    expect(ignore).toContain('frontend/public/personal/*');
  });

  it('places Babi at a configured spot, never in the closed kitchen', () => {
    const spots = parseNpcSpots(objects(PERU_LAYERS.npcSpots));
    const closed = babiRestaurantSpots(spots, false, BABI_AT_RESTAURANT.kitchenSpots);
    expect(closed.map((s) => s.id)).not.toContain('cozinha');
    expect(babiRestaurantSpots(spots, true, BABI_AT_RESTAURANT.kitchenSpots)).toHaveLength(5);
    expect(pickRestaurantSpot(closed, 'mesa_date', 0.5)?.id).toBe('mesa_date');
    expect(pickRestaurantSpot(closed, 'cozinha', 0.999)?.id).not.toBe('cozinha');
    expect(pickRestaurantSpot([], 'random', 0)).toBeUndefined();
  });
});

describe('Receitas Perdidas', () => {
  it('has the ten dishes, each with its picture, ingredients and difficulty', () => {
    expect(RECIPES.map((r) => r.name)).toEqual([
      'Ceviche Peruano',
      'Lomo Saltado',
      'Ají de Gallina',
      'Causa Limeña',
      'Papa a la Huancaína',
      'Arroz Chaufa',
      'Anticuchos',
      'Chicha Morada',
      'Pisco Sour',
      'Spaghetti alla Carbonara',
    ]);
    expect(RECIPES.map((r) => r.frame)).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8, 9]);
    for (const r of RECIPES) {
      expect(r.description.length).toBeGreaterThan(10);
      expect([1, 2, 3, 4, 5]).toContain(r.difficulty);
      for (const i of r.ingredients) expect(ingredientById(i.id), `${r.id}: ${i.id}`).toBeDefined();
    }
    expect(new Set(RECIPE_PAGES.map((p) => p.id)).size).toBe(RECIPES.length);
    for (const i of INGREDIENTS) expect(INGREDIENT_CATEGORIES[i.category]).toBeDefined();
  });

  it('makes the ceviche the reference recipe (no stove, every technique of the tutorial)', () => {
    const ceviche = recipeById('ceviche')!;
    expect(ceviche.steps.map((s) => s.id)).toEqual([
      'gather',
      'cut_fish',
      'slice_onion',
      'chop_cilantro',
      'chop_pepper',
      'squeeze',
      'combine',
      'season',
      'plate',
    ]);
    expect(recipeEquipment(ceviche)).not.toContain('stove');
    expect(ceviche.ingredients.map((i) => i.id)).toEqual([
      'fish',
      'lime',
      'red_onion',
      'aji_limo',
      'cilantro',
      'salt',
    ]);
    const roles = Object.values(COOKING_STATIONS).map((s) => s.role);
    expect(roles.filter((r) => r === 'source')).toHaveLength(4);
    expect(roles).toContain('cook');
    expect(roles).toContain('serve');
  });

  it('keeps progress flags independent: seeing a dish never teaches it', () => {
    const save = emptySave();
    expect(discoverRecipe(save, 'ceviche')).toBe(true);
    expect(discoverRecipe(save, 'ceviche')).toBe(false);
    let view = recipeView(recipeById('ceviche')!, save.restaurant.recipes, {});
    expect(view.silhouette).toBe(false);
    expect(view.instructions).toBeNull();
    expect(learnRecipe(save, 'ceviche')).toBe(false); // no page yet

    // The chef's dishes are always known; only the secret one waits for its page.
    expect(recipeView(recipeById('pisco_sour')!, save.restaurant.recipes, {}).silhouette).toBe(
      false,
    );
    expect(recipeView(recipeById('carbonara')!, save.restaurant.recipes, {}).silhouette).toBe(true);
    const other = emptySave();
    expect(recoverPage(other, 'pagina_carbonara')).toBe(true);
    expect(recipeView(recipeById('carbonara')!, other.restaurant.recipes, {}).silhouette).toBe(
      false,
    );
    // Pages can be recovered in any order.
    expect(recoverPage(save, 'pagina_pisco_sour')).toBe(true);
    expect(recoverPage(save, 'pagina_ceviche')).toBe(true);
    expect(recoverPage(save, 'pagina_ceviche')).toBe(false);
    expect(recoverPage(save, 'pagina_inexistente')).toBe(false);
    expect(pagesToReturn(save.restaurant.recipes)).toEqual(['ceviche', 'pisco_sour']);
    expect(recipeProgress(recipeById('pisco_sour')!, save.restaurant.recipes, {}).stage).toBe(
      'page_recovered',
    );

    expect(learnRecipe(save, 'ceviche')).toBe(true);
    view = recipeView(recipeById('ceviche')!, save.restaurant.recipes, {});
    expect(view.instructions?.length).toBeGreaterThan(5);
    expect(view.progress.stage).toBe('learned');
    addIngredients(save, { fish: 1, lime: 2, red_onion: 1, aji_limo: 1, cilantro: 1, salt: 1 });
    commitCooking(save, {
      sessionId: 'cook_t',
      recipeId: 'ceviche',
      ingredients: recipeById('ceviche')!.ingredients,
    });
    expect(recipeProgress(recipeById('ceviche')!, save.restaurant.recipes, {})).toMatchObject({
      stage: 'prepared',
      timesCooked: 1,
    });
  });

  it('derives "ingredients available" from the inventory (never stored)', () => {
    const save = emptySave();
    const ceviche = recipeById('ceviche')!;
    expect(missingIngredients(ceviche, save.inventory.ingredients)).toHaveLength(6);
    addIngredients(save, { fish: 1, lime: 4, red_onion: 1, aji_limo: 1, cilantro: 1, salt: 2 });
    addIngredients(save, { unicorn: 3 }); // unknown: ignored
    expect(save.inventory.ingredients.unicorn).toBeUndefined();
    expect(recipeProgress(ceviche, {}, save.inventory.ingredients).ingredientsAvailable).toBe(true);
    expect(Object.keys(parseSave(save).restaurant.recipes)).toHaveLength(0);
  });
});

describe('save', () => {
  it('keeps the restaurant and inventory, dropping anything malformed', () => {
    const save = parseSave({
      restaurant: {
        kitchenUnlocked: true,
        recipes: {
          ceviche: { discovered: true, pageRecovered: 'yes', learned: true, timesCooked: 2.7 },
          'Bad Id': { discovered: true },
          lomo_saltado: 'nope',
        },
      },
      inventory: { ingredients: { lime: 3, fish: -1, salt: 'x', 'NO!': 2 } },
    });
    expect(save.restaurant).toEqual({
      kitchenUnlocked: true,
      recipes: {
        ceviche: {
          discovered: true,
          pageRecovered: false,
          learned: true,
          timesCooked: 2,
          bestResult: null,
        },
      },
    });
    expect(save.inventory.ingredients).toEqual({ lime: 3 });
  });

  it('loads older saves without the new fields', () => {
    const save = parseSave({ version: 1, memories: { mirror_photo: '2026-01-01T00:00:00Z' } });
    expect(save.restaurant).toEqual({ kitchenUnlocked: false, recipes: {} });
    expect(save.inventory).toEqual({ ingredients: {}, items: [], stacks: {} });
    expect(save.memories.mirror_photo).toBeDefined();
  });
});

describe('Restaurante Peruano assets', () => {
  const size = (url: string) => {
    const png = readFileSync(new URL(PUBLIC + url, import.meta.url));
    return { w: png.readUInt32BE(16), h: png.readUInt32BE(20) };
  };

  it('has a lazy cast with sheets of the shared size', () => {
    for (const id of PERU_CAST_IDS) {
      expect(CHARACTERS[id].lazy).toBe(true);
      for (const sheet of sheetsOf(CHARACTERS[id])) {
        expect(size(sheet.url)).toEqual({ w: 64, h: 96 });
      }
    }
  });

  it('has its sprite sheets, images and sounds', () => {
    const fx = size(PERU_SHEETS.fx.url);
    expect((fx.w / 16) * (fx.h / 16)).toBeGreaterThanOrEqual(PERU_FX_FRAMES.length);
    expect(size(PERU_SHEETS.dishes.url)).toEqual({ w: 32 * RECIPES.length, h: 32 });
    expect(size(PERU_SHEETS.landscapes.url)).toEqual({ w: 96 * LANDSCAPES.length, h: 64 });
    expect(size(PERU_LIGHT.url)).toEqual({ w: PERU_LIGHT.size, h: PERU_LIGHT.size });
    for (const image of Object.values(PERU_IMAGES)) expect(size(image.url).w).toBeGreaterThan(0);
    expect(size('assets/games/sprites/memories/frame-3x4.png')).toEqual({ w: 141, h: 180 });
    for (const sound of Object.values(PERU_AUDIO)) {
      const wav = readFileSync(new URL(PUBLIC + sound.url, import.meta.url));
      expect(wav.subarray(0, 4).toString()).toBe('RIFF');
      expect(wav.length, sound.url).toBeLessThan(1_000_000);
    }
  });
});
