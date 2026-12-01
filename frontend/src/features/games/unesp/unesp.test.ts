import { existsSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { CHARACTERS } from '../characters/registry';
import { parseOverworld, reachableTiles, type RawTiledObject } from '../overworld/world';
import { RECIPE_PAGES } from '../peru/recipes';
import { emptySave, parseSave } from '../state/save';
import { parsePatrons, parseRoutes, tableSeats } from '../uba/model';
import { parseSeats } from '../apartment/model';
import {
  childLocations,
  getLocation,
  locationOfScene,
  publicLocations,
  topLocationId,
} from '../worldmap/locations';
import {
  BOOKS,
  CATALOG,
  DUNGEON_AUDIO,
  DUNGEON_MAP,
  LIBRARIAN_LINES,
  LIBRARY_AUDIO,
  LIBRARY_CAST_IDS,
  LIBRARY_LAYERS,
  LIBRARY_MAP,
  LIBRARY_ROLES,
  MURAL,
  MURAL_EVENTS,
  MYSTERIOUS_BOOK,
  SECRET_SHELF,
  SHELVES,
  UNESP_IMAGES,
  UNESP_LIGHT,
  UNESP_SHEETS,
  UNESP_MEMORY_HOOKS,
} from './content';
import {
  activeCollectibles,
  collect,
  doorOpen,
  doorTiles,
  groupPuzzles,
  parseAmbient,
  parseCollectibles,
  parseEnemySpawns,
  parseLockedDoors,
  parsePuzzleObjects,
  parseRequirement,
  parseRooms,
  parseUnespLights,
  roomAt,
  sequenceSolved,
} from './model';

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

function loadMap(url: string, spawnId = 'entrance', areas = 'Areas') {
  const json = readJson<TiledJson>(url);
  const layers = Object.fromEntries(
    json.layers.filter((l) => l.type === 'objectgroup').map((l) => [l.name, l.objects ?? []]),
  );
  const objects = (name: string): RawTiledObject[] => layers[name] ?? [];
  const world = parseOverworld({
    Locations: objects(areas),
    Interactive: objects('Interactive'),
    Entrances: objects('Entrances'),
    Transitions: objects('Transitions'),
    Spawns: objects('Spawns'),
  });
  const T = json.tilewidth;
  const W = json.width;
  const solid = json.layers.find((l) => l.name === 'Collisions')!.data!.map((g) => g !== 0);
  const spawn = world.spawns.find((s) => s.id === spawnId)!;
  const reach = reachableTiles(solid, W, json.height, {
    tx: Math.floor(spawn.x / T),
    ty: Math.floor(spawn.y / T),
  });
  /** An interaction is usable when a reachable tile touches it. */
  const usable = (i: { shape: unknown }) => {
    const b = i.shape as { x: number; y: number; width: number; height: number };
    for (let x = b.x; x < b.x + b.width; x += T) {
      for (let y = b.y; y < b.y + b.height; y += T) {
        const c = Math.floor(y / T) * W + Math.floor(x / T);
        if ([c, c - 1, c + 1, c - W, c + W].some((n) => reach.has(n))) return true;
      }
    }
    return false;
  };
  return { json, objects, world, usable, names: json.layers.map((l) => l.name) };
}

const library = loadMap(LIBRARY_MAP.url);
const dungeon = loadMap(DUNGEON_MAP.url);
const overworld = loadMap('assets/games/tilemaps/overworld.json', 'unesp_library', 'Locations');

describe('As 40s and the mural (overworld)', () => {
  it('has the mural, the 40s sign and the library door near the 40s', () => {
    const ids = overworld.world.interactions.map((i) => i.id);
    expect(ids).toEqual(
      expect.arrayContaining(['unesp_lich_mural', 'unesp_40s_sign', 'unesp_library_door']),
    );
    const door = overworld.world.interactions.find((i) => i.id === 'unesp_library_door');
    expect(door).toMatchObject({ targetScene: 'unesp_library', targetSpawn: 'entrance' });
    expect(overworld.world.spawns.map((s) => s.id)).toContain('unesp_library');
    const mural = overworld.world.interactions.find((i) => i.id === 'unesp_lich_mural')!;
    expect(overworld.usable(mural)).toBe(true);
  });

  it('signs the mural "@aragaios", keeps the photo private and the hooks off', () => {
    expect(MURAL.signature).toBe('@aragaios');
    expect(MURAL.options).toEqual({
      look: 'Observar desenho',
      signature: 'Examinar assinatura',
      leave: 'Sair',
    });
    expect(MURAL.photoUrl.startsWith('personal/')).toBe(true);
    const ignore = readFileSync(new URL('../../../../../.gitignore', import.meta.url), 'utf8');
    expect(ignore).toContain('frontend/public/personal/*');
    expect(Object.values(MURAL_EVENTS).every((v) => v === false)).toBe(true);
  });
});

describe('Biblioteca da UNESP map', () => {
  it('is a UNESP sub-location reached from the overworld', () => {
    expect(locationOfScene('unesp_library')?.id).toBe('unesp_library');
    const location = getLocation('unesp_library');
    expect(location).toMatchObject({
      name: 'Biblioteca da UNESP',
      parent: 'unesp',
      arrival: { scene: 'overworld', spawn: 'unesp_library' },
    });
    expect(location?.fastTravel).toBe(true);
    expect(topLocationId('unesp_library')).toBe('unesp');
  });

  it('is made of separate tile and object layers', () => {
    for (const layer of [
      'Ground',
      'Walls',
      'Furniture',
      'Bookshelves',
      'Decorations',
      'Overhead',
      'Collisions',
      'Areas',
      'Interactive',
      'Transitions',
      'Spawns',
      'NPCs',
      'NpcRoutes',
      'Seats',
      'LockedDoors',
      'PuzzleObjects',
      'Collectibles',
      'Lighting',
    ]) {
      expect(library.names).toContain(layer);
    }
  });

  it('has every interaction of the brief, all reachable from the entrance', () => {
    const ids = new Set(library.world.interactions.map((i) => i.id));
    for (const id of [
      'library_bookshelf',
      'library_computer',
      'library_study_table',
      'library_reception',
      'library_return_counter',
      'library_rules',
      'library_archive_shelf',
      'library_archive_door',
      'unesp_secret_shelf',
      'unesp_mysterious_book',
    ]) {
      expect(ids).toContain(id);
    }
    const unreachable = library.world.interactions
      .filter((i) => !library.usable(i))
      .map((i) => i.name);
    expect(unreachable).toEqual([]);
  });

  it('leads back to the overworld and keeps the dungeon passage closed', () => {
    const exit = library.world.transitions.find((t) => t.enabled);
    expect(exit).toMatchObject({ targetScene: 'overworld', targetSpawn: 'unesp_library' });
    expect(
      library.world.transitions.find((t) => t.targetScene === 'unesp_library_dungeon')?.enabled,
    ).toBe(false);
    expect(library.world.spawns.map((s) => s.id)).toEqual(
      expect.arrayContaining(['entrance', 'secret_shelf']),
    );

    const doors = parseLockedDoors(library.objects('LockedDoors'));
    const passage = doors.find((d) => d.id === 'dungeon_passage')!;
    expect(passage).toMatchObject({
      targetScene: 'unesp_library_dungeon',
      targetSpawn: 'entrance',
    });
    const save = emptySave();
    expect(doorOpen(passage, save)).toBe(false);
    save.library.dungeonUnlocked = true;
    expect(doorOpen(passage, save)).toBe(true);
  });

  it('seats Luís at every study table and places the cast', () => {
    const seats = parseSeats(library.objects(LIBRARY_LAYERS.seats));
    for (const table of ['mesa_a', 'mesa_b', 'mesa_c', 'cabine']) {
      expect(tableSeats(seats, table).luis, table).toBeTruthy();
    }
    const routes = parseRoutes(library.objects(LIBRARY_LAYERS.routes));
    const cast = parsePatrons(library.objects(LIBRARY_LAYERS.npcs), LIBRARY_ROLES);
    expect(cast.map((p) => p.role).sort()).toEqual([...LIBRARY_ROLES].sort());
    for (const p of cast) if (p.route) expect(routes.get(p.route)?.length).toBeGreaterThan(1);
    for (const id of LIBRARY_CAST_IDS) expect(CHARACTERS[id], id).toBeDefined();
  });

  it("keeps the brief's texts and only fictional books", () => {
    expect(LIBRARIAN_LINES.greeting).toBe(
      'Silêncio, guerreiro. Aqui até os monstros precisam falar baixo.',
    );
    expect(SECRET_SHELF.locked).toBe('Há algo estranho atrás desta estante...');
    expect(MYSTERIOUS_BOOK.description).toContain(
      'Este livro não parece constar no catálogo da biblioteca.',
    );
    expect(BOOKS.map((b) => b.title)).toEqual(
      expect.arrayContaining([
        'Manual de Sobrevivência ao TCC',
        'Introdução à Filosofia dos Vampiros',
        'A Arte de Procrastinar',
        'Tratado sobre Guerreiros e Princesas',
        'Como Entender Gatos — Volume I de 97',
        'A Imortalidade e Outros Pequenos Problemas',
      ]),
    );
    for (const shelf of Object.values(SHELVES)) {
      for (const id of shelf.books)
        expect(
          BOOKS.some((b) => b.id === id),
          id,
        ).toBe(true);
    }
    expect(CATALOG.menu).toMatchObject({
      browse: 'Consultar catálogo',
      search: 'Pesquisar livro',
      leave: 'Sair',
    });
    expect(Object.values(UNESP_MEMORY_HOOKS).every((v) => v.memoryId === null)).toBe(true);
  });

  it('has lights of known kinds only', () => {
    const lights = parseUnespLights(library.objects('Lighting'));
    expect(lights.length).toBe(library.objects('Lighting').length);
  });
});

describe('Biblioteca dos Conhecimentos Proibidos map', () => {
  it('is a secret UNESP sub-location without fast travel', () => {
    const location = getLocation('unesp_library_dungeon');
    expect(location).toMatchObject({
      name: 'Biblioteca dos Conhecimentos Proibidos',
      parent: 'unesp',
    });
    expect(location?.fastTravel).toBeFalsy();
    expect(location?.arrival).toBeNull();
    expect(publicLocations().map((l) => l.id)).not.toContain('unesp_library_dungeon');
    expect(childLocations('unesp').map((l) => l.id)).toEqual([
      'unesp_library',
      'unesp_library_dungeon',
    ]);
  });

  it('has the progression rooms, all reachable from the stairs (gates are runtime-only)', () => {
    const rooms = parseRooms(dungeon.objects('Areas'));
    expect(rooms.map((r) => r.id)).toEqual(
      expect.arrayContaining([
        'entrada',
        'labirinto',
        'enigmas',
        'arquivo_proibido',
        'camara',
        'tesouro',
      ]),
    );
    const unreachable = dungeon.world.interactions
      .filter((i) => !dungeon.usable(i))
      .map((i) => i.name);
    expect(unreachable).toEqual([]);
    const entrance = dungeon.world.spawns.find((s) => s.id === 'entrance')!;
    expect(roomAt(rooms, entrance)?.id).toBe('entrada');
    for (const layer of [
      'PuzzleObjects',
      'EnemySpawns',
      'Collectibles',
      'LockedDoors',
      'Lighting',
    ]) {
      expect(dungeon.names).toContain(layer);
    }
  });

  it('locks its gates behind keys, puzzles and flags', () => {
    const doors = parseLockedDoors(dungeon.objects('LockedDoors'));
    expect(doors.map((d) => d.id).sort()).toEqual([
      'gate_camara',
      'gate_enigmas',
      'gate_labirinto',
      'gate_tesouro',
    ]);
    const save = emptySave();
    expect(doors.every((d) => !doorOpen(d, save))).toBe(true);
    save.inventory.items.push('chave_arquivo');
    save.dungeon.puzzlesSolved.push('simbolos');
    save.dungeon.flags.push('bossDefeated');
    expect(
      doors
        .filter((d) => doorOpen(d, save))
        .map((d) => d.id)
        .sort(),
    ).toEqual(['gate_enigmas', 'gate_labirinto', 'gate_tesouro']);
    const tesouro = doors.find((d) => d.id === 'gate_tesouro')!;
    expect(tesouro.vertical).toBe(true);
    expect(doorTiles(tesouro, 16)).toHaveLength(2);
    expect(parseRequirement('nonsense')).toEqual({ kind: 'none' });
  });

  it('prepares puzzles, enemies and collectibles as disabled hooks', () => {
    const pieces = parsePuzzleObjects(dungeon.objects('PuzzleObjects'));
    const groups = groupPuzzles(pieces);
    const symbols = groups.get('simbolos')!;
    expect(symbols.map((p) => p.order)).toEqual([1, 2, 3, 4]);
    expect(sequenceSolved(symbols, [1, 2, 3, 4])).toBe(true);
    expect(sequenceSolved(symbols, [3, 1, 4, 2])).toBe(false);
    expect(groups.get('ordem_dos_livros')?.[0]?.solution).toHaveLength(5);

    const enemies = parseEnemySpawns(dungeon.objects('EnemySpawns'));
    expect(enemies.length).toBeGreaterThan(0);
    expect(enemies.every((e) => !e.enabled)).toBe(true);
    expect(enemies.map((e) => e.type)).toContain('boss');

    const items = parseCollectibles(dungeon.objects('Collectibles'));
    expect(items.filter((c) => c.type === 'recipe_page').every((c) => c.recipeId === '')).toBe(
      true,
    );
    expect(activeCollectibles(items, emptySave())).toEqual([]);
    expect(parseAmbient(dungeon.objects('Ambient')).length).toBeGreaterThan(0);
  });

  it('routes collectibles through the inventory and the recipe-page system', () => {
    const save = emptySave();
    const key = {
      id: 'k',
      type: 'key',
      itemId: 'chave_arquivo',
      recipeId: '',
      roomId: '',
      x: 0,
      y: 0,
      enabled: true,
    } as const;
    expect(collect(save, key)).toBe(true);
    expect(collect(save, key)).toBe(false);
    expect(save.inventory.items).toEqual(['chave_arquivo']);

    const unassigned = { ...key, id: 'p0', type: 'recipe_page' as const, itemId: '' };
    expect(collect(save, unassigned)).toBe(false);
    const page = RECIPE_PAGES[0]!;
    const assigned = { ...unassigned, id: 'p1', recipeId: page.recipeId };
    expect(collect(save, assigned)).toBe(true);
    expect(save.dungeon.collected).toEqual(['k', 'p1']);
  });
});

describe('UNESP save data', () => {
  it('defaults and parses the library and dungeon progress', () => {
    const empty = emptySave();
    expect(empty.library.dungeonUnlocked).toBe(false);
    expect(empty.dungeon).toMatchObject({
      doorsOpen: [],
      puzzlesSolved: [],
      collected: [],
      flags: [],
    });
    expect(empty.inventory.items).toEqual([]);
    const old = parseSave({ version: 1 });
    expect(old.library.booksRead).toEqual([]);
    const parsed = parseSave({
      ...empty,
      library: { ...empty.library, muralSeen: true, booksRead: ['tcc', 3] },
      dungeon: { doorsOpen: 'x' },
    });
    expect(parsed.library.muralSeen).toBe(true);
    expect(parsed.library.booksRead).toEqual(['tcc']);
    expect(parsed.dungeon.doorsOpen).toEqual([]);
  });
});

describe('UNESP assets', () => {
  it('ships every sprite, image and sound it loads', () => {
    const urls = [
      ...Object.values(UNESP_SHEETS).map((s) => s.url),
      ...Object.values(UNESP_IMAGES).map((s) => s.url),
      UNESP_LIGHT.url,
      ...Object.values(LIBRARY_AUDIO).map((s) => s.url),
      ...Object.values(DUNGEON_AUDIO).map((s) => s.url),
      ...LIBRARY_MAP.tilesets.map((t) => t.url),
      ...DUNGEON_MAP.tilesets.map((t) => t.url),
    ];
    for (const url of urls)
      expect(existsSync(new URL(PUBLIC + url, import.meta.url)), url).toBe(true);
  });
});

describe('the playable dungeon path', () => {
  it('opens the shelf only after the mural, in Chapter IV, once', async () => {
    const { canUnlockDungeon, unlockDungeon } = await import('./dungeon');
    const { DUNGEON_PATH } = await import('./content');
    const d = emptySave(new Date('2026-12-01T00:00:00Z'));
    expect(canUnlockDungeon(d)).toBe(false);
    d.library.muralSeen = true;
    expect(canUnlockDungeon(d)).toBe(false); // not in Chapter IV yet
    d.quests.conhecimentos_proibidos = {
      status: 'active',
      currentObjective: null,
      completedObjectives: [],
      counters: {},
      flags: [],
      rewardsGranted: [],
      startedAt: null,
      completedAt: null,
    };
    expect(canUnlockDungeon(d)).toBe(true);
    expect(unlockDungeon(d)).toBe(true);
    expect(unlockDungeon(d)).toBe(false);
    expect(d.library.dungeonUnlocked).toBe(true);
    expect(d.narrative.completed[DUNGEON_PATH.unlockEvent]).toBeTruthy();
  });

  it('solves the symbols in their order and starts over on a mistake', async () => {
    const { touchSymbol } = await import('./dungeon');
    let seq: number[] = [];
    for (const order of [1, 2, 3]) {
      const r = touchSymbol(seq, order, 4);
      expect(r.step).toBe('lit');
      seq = r.sequence;
    }
    expect(touchSymbol(seq, 4, 4).step).toBe('solved');
    expect(touchSymbol([1], 3, 4)).toEqual({ sequence: [], step: 'wrong' });
  });

  it('matches the map: pedestals, the riddle order, keys and gates', async () => {
    const { DUNGEON_PATH, DUNGEON_PATH_TEXT } = await import('./content');
    const { parseCollectibles, parseLockedDoors, parsePuzzleObjects } = await import('./model');
    const map = JSON.parse(
      readFileSync('public/assets/games/tilemaps/unesp_library_dungeon.json', 'utf8'),
    ) as { layers: { name: string; objects?: RawTiledObject[] }[] };
    const layer = (n: string) => map.layers.find((l) => l.name === n)?.objects ?? [];
    const pieces = parsePuzzleObjects(layer('PuzzleObjects')).filter(
      (p) => p.puzzleId === DUNGEON_PATH.symbolsPuzzle,
    );
    // The riddle reads: livro, vela, caveira, olho.
    const order = [...pieces]
      .sort((a, b) => a.order - b.order)
      .map(
        (p) =>
          DUNGEON_PATH.pedestals[
            p.name.replace('simbolo_', '') as keyof typeof DUNGEON_PATH.pedestals
          ],
      );
    expect(order).toEqual(['livro', 'vela', 'caveira', 'olho']);
    expect(DUNGEON_PATH_TEXT.inscriptions.enigmas).toHaveLength(4);
    const keys = parseCollectibles(layer('Collectibles')).filter((c) =>
      (DUNGEON_PATH.collectibles as readonly string[]).includes(c.id),
    );
    expect(keys.map((k) => k.itemId).sort()).toEqual(['chave_arquivo', 'chave_camara']);
    const doors = parseLockedDoors(layer('LockedDoors'));
    for (const k of keys) {
      expect(doors.some((d) => d.requires.kind === 'key' && d.requires.id === k.itemId)).toBe(true);
    }
  });

  it('can be drawn with the pixel font', async () => {
    const { DUNGEON_PATH_TEXT } = await import('./content');
    const xml = readFileSync('public/assets/games/fonts/bmo-pixel.xml', 'utf8');
    const glyphs = new Set([...xml.matchAll(/char id="(\d+)"/g)].map((m) => Number(m[1])));
    const strings = (v: unknown): string[] =>
      typeof v === 'string'
        ? [v]
        : typeof v === 'function'
          ? [String((v as (s: string) => string)('Chave'))]
          : Array.isArray(v)
            ? v.flatMap(strings)
            : v && typeof v === 'object'
              ? Object.values(v).flatMap(strings)
              : [];
    const missing = new Set<string>();
    for (const t of strings(DUNGEON_PATH_TEXT))
      for (const ch of t) if (!glyphs.has(ch.codePointAt(0) ?? 0)) missing.add(ch);
    expect([...missing]).toEqual([]);
  });
});
