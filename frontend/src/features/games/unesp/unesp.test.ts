import { existsSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { CHARACTERS } from '../characters/registry';
import { parseOverworld, reachableTiles, type RawTiledObject } from '../overworld/world';
import { RECIPES, RECIPE_PAGES } from '../peru/recipes';
import { RECIPE_PAGE_PLACEMENTS } from '../cooking/pages';
import {
  SECRETS,
  SECRETS_TEXT,
  SHELF_BOOKS,
  isSecretSolved,
  moonOf,
  pullBook,
  secretPage,
  shelvesRight,
  solveSecret,
} from './secrets';
import { emptySave, parseSave, type SaveData } from '../state/save';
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
  BELLY_TALKS,
  bellyLines,
  FORTIES_FRIENDS,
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
  return { json, objects, world, usable, reach, names: json.layers.map((l) => l.name) };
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

  it('puts Vic and Belly side by side outside As 40s, on reachable tiles, facing each other', () => {
    const W = overworld.json.width;
    const sign = overworld.world.interactions.find((i) => i.id === 'unesp_40s_sign')!;
    const signTile = {
      x: (sign.shape as { x: number }).x / 16,
      y: (sign.shape as { y: number }).y / 16,
    };
    expect(FORTIES_FRIENDS.map((f) => f.name)).toEqual(['Vic (bleeh)', 'Belly']);
    for (const f of FORTIES_FRIENDS) {
      expect(CHARACTERS[f.id].lazy).toBe(false);
      expect(overworld.reach.has(f.tile.y * W + f.tile.x)).toBe(true);
      expect(Math.hypot(f.tile.x - signTile.x, f.tile.y - signTile.y)).toBeLessThan(8);
      expect(f.line.length).toBeGreaterThan(0);
    }
    const [vic, belly] = FORTIES_FRIENDS;
    expect(belly.tile.x - vic.tile.x).toBe(1);
    expect([vic.facing, belly.facing]).toEqual(['right', 'left']);
  });

  it('gives Belly her greeting first, then a new talk each visit, round and round', () => {
    expect(bellyLines(0)).toEqual(FORTIES_FRIENDS[1].line);
    BELLY_TALKS.forEach((talk, i) => expect(bellyLines(i + 1)).toBe(talk));
    expect(bellyLines(BELLY_TALKS.length + 1)).toBe(BELLY_TALKS[0]);
    for (const talk of BELLY_TALKS) {
      expect(talk.length).toBeGreaterThan(0);
      for (const line of talk) {
        // Belly's own lines, or Vic chiming in under the name her portrait knows.
        if (typeof line !== 'string') expect(line.speaker).toBe(FORTIES_FRIENDS[0].name);
      }
    }
    expect(JSON.stringify(BELLY_TALKS)).not.toMatch(/giig/i);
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
        'A Interpretação dos Sonhos, de Sigmund Freud',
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
      'gate_significado',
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
  it('opens the shelf only by the Enchiridion, in Chapter VI, once', async () => {
    const { noticeLibraryStrangeness, unlockDungeon } = await import('./dungeon');
    const { DUNGEON_PATH } = await import('./content');
    const d = emptySave(new Date('2026-12-01T00:00:00Z'));
    // Before Chapter VI nothing counts.
    expect(noticeLibraryStrangeness(d)).toBe(false);
    startChapterVI(d);
    expect(noticeLibraryStrangeness(d)).toBe(true);
    expect(noticeLibraryStrangeness(d)).toBe(false);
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
    // On the floor: the archive key. The chamber key comes from the safe (unesp/escape.ts).
    expect(keys.map((k) => k.itemId)).toEqual(['chave_arquivo']);
    const doors = parseLockedDoors(layer('LockedDoors'));
    for (const id of [...keys.map((k) => k.itemId), 'chave_camara']) {
      expect(doors.some((d) => d.requires.kind === 'key' && d.requires.id === id)).toBe(true);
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

describe('leaf sword (dungeon)', () => {
  it('is found once, then equipped or stored, and only once found', async () => {
    const leaf = await import('./leafSword');
    const d = emptySave();
    expect(leaf.setLeafSwordEquipped(d, true)).toBe(false);
    expect(leaf.isLeafSwordEquipped(d)).toBe(false);
    expect(leaf.takeLeafSword(d)).toBe(true);
    expect(leaf.takeLeafSword(d)).toBe(false);
    expect(leaf.hasLeafSword(d)).toBe(true);
    expect(leaf.setLeafSwordEquipped(d, true)).toBe(true);
    expect(d.player.equipped).toEqual({ weapon: 'espadinha_folha' });
    // It survives a save round trip.
    expect(leaf.isLeafSwordEquipped(parseSave(JSON.parse(JSON.stringify(d))))).toBe(true);
    expect(leaf.setLeafSwordEquipped(d, false)).toBe(false);
    expect(d.player.equipped).toEqual({});
  });

  it('lies on free floor in the labyrinth, reachable from the entrance without any key', async () => {
    const { LEAF_SWORD, LEAF_SWORD_PIXELS } = await import('./leafSword');
    const json = JSON.parse(
      readFileSync('public/assets/games/tilemaps/unesp_library_dungeon.json', 'utf8'),
    ) as {
      width: number;
      height: number;
      layers: { name: string; data?: number[]; objects?: RawTiledObject[] }[];
    };
    const W = json.width;
    const layer = (name: string) => json.layers.find((l) => l.name === name);
    const collisions = layer('Collisions')?.data ?? [];
    const solid = collisions.map((v) => v !== 0);
    // Locked gates stay shut.
    for (const o of layer('LockedDoors')?.objects ?? []) {
      for (
        let x = Math.floor((o.x ?? 0) / 16);
        x < Math.ceil(((o.x ?? 0) + (o.width ?? 16)) / 16);
        x++
      )
        for (
          let y = Math.floor((o.y ?? 0) / 16);
          y < Math.ceil(((o.y ?? 0) + (o.height ?? 16)) / 16);
          y++
        )
          solid[y * W + x] = true;
    }
    const spawn = layer('Spawns')?.objects?.[0];
    const reach = reachableTiles(solid, W, json.height, {
      tx: Math.floor((spawn?.x ?? 0) / 16),
      ty: Math.floor((spawn?.y ?? 0) / 16),
    });
    const { x, y } = LEAF_SWORD.tile;
    expect(reach.has(y * W + x)).toBe(true);
    for (const name of ['Furniture', 'Bookshelves', 'Decorations'])
      expect(layer(name)?.data?.[y * W + x] ?? 0, name).toBe(0);
    const room = (layer('Areas')?.objects ?? []).find(
      (o) =>
        x * 16 >= (o.x ?? 0) &&
        x * 16 < (o.x ?? 0) + (o.width ?? 0) &&
        y * 16 >= (o.y ?? 0) &&
        y * 16 < (o.y ?? 0) + (o.height ?? 0),
    );
    expect(room?.name).toBe('labirinto');
    expect(new Set(LEAF_SWORD_PIXELS.map((r) => r.length)).size).toBe(1);
  });
});

describe('escape room (dungeon)', () => {
  it('books, in their numerals order, give the bronze key; the riddle opens the safe', async () => {
    const e = await import('./escape');
    const d = emptySave();
    expect(e.slotsState(d)).toBe('none');
    expect(e.unlockSafe(d)).toBe(false);
    expect(e.takeBook(d, 'livro_azul')).toBe(true);
    expect(e.takeBook(d, 'livro_azul')).toBe(false);
    expect(e.placeBooks(d, ['livro_azul'])).toBe('missing');
    e.takeBook(d, 'livro_verde');
    e.takeBook(d, 'livro_vermelho');
    expect(e.placeBooks(d, ['livro_azul', 'livro_verde', 'livro_vermelho'])).toBe('wrong');
    expect(d.inventory.items).not.toContain('chave_bronze');
    expect(e.placeBooks(d, ['livro_verde', 'livro_vermelho', 'livro_azul'])).toBe('solved');
    expect(e.slotsState(d)).toBe('done');
    // The safe: padlock, then the rings (in the riddle's order, not the books').
    expect(e.tryCode(d, ['ampulheta', 'lua', 'olho'])).toBe('locked');
    expect(e.unlockSafe(d)).toBe(true);
    expect(e.unlockSafe(d)).toBe(false);
    expect(e.tryCode(d, ['olho', 'ampulheta', 'lua'])).toBe('wrong');
    expect(e.tryCode(d, ['ampulheta', 'lua', 'olho'])).toBe('solved');
    expect(e.safeState(d)).toBe('open');
    expect(d.inventory.items).toContain('chave_camara');
    expect(d.dungeon.collected).toContain('chave_camara');
    // The riddle's answer is exactly the books' symbols, each once.
    expect([...e.ESCAPE.safe.code].sort()).toEqual(e.MARKED_BOOKS.map((b) => b.symbol).sort());
    expect(e.ESCAPE.dial).toEqual(expect.arrayContaining([...e.ESCAPE.safe.code]));
  });

  it('each item leaves the inventory once used: books in the slots, the key in the padlock', async () => {
    const e = await import('./escape');
    const d = emptySave();
    for (const b of e.MARKED_BOOKS) e.takeBook(d, b.id);
    expect(e.placeBooks(d, ['livro_verde', 'livro_vermelho', 'livro_azul'])).toBe('solved');
    expect(e.booksHeld(d)).toEqual([]);
    expect(d.inventory.items).toEqual(['chave_bronze']);
    // In their slots, they are neither on the floor again nor taken twice, and still recalled.
    for (const b of e.MARKED_BOOKS) {
      expect(e.bookTaken(d, b.id)).toBe(true);
      expect(e.takeBook(d, b.id)).toBe(false);
    }
    expect(e.booksRead(d)).toHaveLength(3);
    expect(e.unlockSafe(d)).toBe(true);
    expect(d.inventory.items).not.toContain('chave_bronze');
    expect(e.safeState(d)).toBe('unlocked');
    expect(e.tryCode(d, ['ampulheta', 'lua', 'olho'])).toBe('solved');
    expect(d.inventory.items).toEqual(['chave_camara']);
  });

  it('drops the used items of an older save, and nothing else', async () => {
    const e = await import('./escape');
    const d = emptySave();
    d.inventory.items = ['livro_verde', 'livro_vermelho', 'livro_azul', 'chave_bronze', 'x'];
    expect(e.dropUsedEscapeItems(d)).toBe(false);
    d.dungeon.puzzlesSolved.push(e.ESCAPE.shelfPuzzle);
    expect(e.dropUsedEscapeItems(d)).toBe(true);
    expect(d.inventory.items).toEqual(['chave_bronze', 'x']);
    d.dungeon.flags.push(e.ESCAPE.safe.unlockedFlag);
    expect(e.dropUsedEscapeItems(d)).toBe(true);
    expect(d.inventory.items).toEqual(['x']);
  });

  it('puts every book on reachable floor in its room, and the safe blocks no way through', async () => {
    const { ESCAPE, MARKED_BOOKS } = await import('./escape');
    const json = JSON.parse(
      readFileSync('public/assets/games/tilemaps/unesp_library_dungeon.json', 'utf8'),
    ) as {
      width: number;
      height: number;
      layers: { name: string; data?: number[]; objects?: RawTiledObject[] }[];
    };
    const W = json.width;
    const layer = (name: string) => json.layers.find((l) => l.name === name);
    const free = (layer('Collisions')?.data ?? []).map((v) => v !== 0);
    const spawn = layer('Spawns')?.objects?.[0];
    const start = {
      tx: Math.floor((spawn?.x ?? 0) / 16),
      ty: Math.floor((spawn?.y ?? 0) / 16),
    };
    // All gates open: the books must be on walkable floor, in the room they say.
    const open = reachableTiles(free, W, json.height, start);
    const roomAt = (x: number, y: number) =>
      (layer('Areas')?.objects ?? []).find(
        (o) =>
          x * 16 >= (o.x ?? 0) &&
          x * 16 < (o.x ?? 0) + (o.width ?? 0) &&
          y * 16 >= (o.y ?? 0) &&
          y * 16 < (o.y ?? 0) + (o.height ?? 0),
      )?.name;
    for (const b of MARKED_BOOKS) {
      expect(open.has(b.tile.y * W + b.tile.x), b.id).toBe(true);
      expect(roomAt(b.tile.x, b.tile.y), b.id).toBe(b.room);
    }
    // The safe becomes solid: every tile reachable before is still reachable (but itself).
    const { x, y } = ESCAPE.safe.tile;
    expect(roomAt(x, y)).toBe('arquivo_proibido');
    expect(open.has(y * W + x)).toBe(true);
    const withSafe = [...free];
    withSafe[y * W + x] = true;
    const after = reachableTiles(withSafe, W, json.height, start);
    expect(after.size).toBe(open.size - 1);
  });
});

describe("the dungeon's secrets", () => {
  const pieces = parsePuzzleObjects(dungeon.objects('PuzzleObjects'));
  const T = dungeon.json.tilewidth;
  const W = dungeon.json.width;
  const tileOf = (p: { x: number; y: number }) => Math.floor(p.y / T) * W + Math.floor(p.x / T);

  it('puts the moon plates on reachable floor, in an order that is not the row', () => {
    const plates = pieces.filter((p) => p.puzzleId === SECRETS.plates);
    expect(plates).toHaveLength(3);
    expect(plates.every((p) => dungeon.reach.has(tileOf(p)))).toBe(true);
    expect(plates.map((p) => moonOf(p.order))).toEqual(['cheia', 'minguante', 'crescente']);
    expect([...plates].sort((a, b) => a.x - b.x).map((p) => p.order)).not.toEqual([1, 2, 3]);
  });

  it('can reach the shelves of the secrets', () => {
    for (const id of [SECRETS.shelf, SECRETS.disciplines]) {
      const piece = pieces.find((p) => p.puzzleId === id)!;
      // As the scene does: the disciplines' zone also covers the shelf's bottom row.
      const shape = { ...piece, height: piece.height + (id === SECRETS.disciplines ? T : 0) };
      expect(dungeon.usable({ shape })).toBe(true);
    }
  });

  it('hides one recipe page per secret, and every playable page is somewhere now', () => {
    const ids = [SECRETS.shelf, SECRETS.plates, SECRETS.disciplines, SECRETS.chest];
    const pages = ids.map((id) => secretPage(id)?.pageId);
    expect(new Set(pages).size).toBe(4);
    expect(pages.every((p) => p && RECIPE_PAGES.some((r) => r.id === p))).toBe(true);
    const placed = new Set(RECIPE_PAGE_PLACEMENTS.map((p) => p.pageId));
    const missing = RECIPES.filter((r) => r.unlock === 'page' && r.steps.length > 0).filter(
      (r) => !placed.has(r.pageId),
    );
    expect(missing.map((r) => r.id)).toEqual([]);
  });

  it('opens the creaky shelf with the nameless book only', () => {
    expect(SHELF_BOOKS.filter((b) => pullBook(b.id) === 'lever').map((b) => b.id)).toEqual([
      'sem_nome',
    ]);
    expect(pullBook('nope')).toBeNull();
    expect(SECRETS_TEXT.inscription.reveal.join(' ')).toContain('perdeu o nome');
  });

  it('wants each fallen book on its own shelf', () => {
    expect(shelvesRight(['filosofia', 'artes', 'psicologia'])).toBe(true);
    expect(shelvesRight(['artes', 'filosofia', 'psicologia'])).toBe(false);
    expect(shelvesRight(['filosofia', 'artes'])).toBe(false);
  });

  it('saves a secret once', () => {
    const save = emptySave();
    expect(solveSecret(save, SECRETS.plates)).toBe(true);
    expect(solveSecret(save, SECRETS.plates)).toBe(false);
    expect(isSecretSolved(save, SECRETS.plates)).toBe(true);
    expect(save.dungeon.puzzlesSolved).toEqual(['interruptores']);
  });

  it('opens the treasure once the Lich is beaten', () => {
    const gate = parseLockedDoors(dungeon.objects('LockedDoors')).find(
      (d) => d.id === 'gate_tesouro',
    )!;
    const save = emptySave();
    expect(doorOpen(gate, save)).toBe(false);
    save.dungeon.bossesDefeated.push('lich');
    expect(doorOpen(gate, save)).toBe(true);
  });
});

describe('dungeon keys', () => {
  it('leave the inventory once their gate is recorded open, and the gate stays open', async () => {
    const { dropUsedKeys, markDoorOpen } = await import('./dungeon');
    const doors = parseLockedDoors(dungeon.objects('LockedDoors'));
    const gate = doors.find((g) => g.requires.kind === 'key' && g.requires.id === 'chave_arquivo')!;
    const d = emptySave();
    d.inventory.items = ['chave_arquivo', 'chave_camara'];
    expect(dropUsedKeys(d, doors)).toBe(false);
    expect(doorOpen(gate, d)).toBe(true);
    markDoorOpen(d, gate.id);
    expect(dropUsedKeys(d, doors)).toBe(true);
    expect(d.inventory.items).toEqual(['chave_camara']);
    expect(doorOpen(gate, d)).toBe(true);
    expect(doorOpen(gate, parseSave(JSON.parse(JSON.stringify(d))))).toBe(true);
  });
});

describe('the dungeon, played in order (gates closed until their requirement is met)', () => {
  it('reaches every puzzle, clue and key at the stage that needs it, by either route', async () => {
    const { ESCAPE, MARKED_BOOKS } = await import('./escape');
    const { LEAF_SWORD } = await import('./leafSword');
    const T = dungeon.json.tilewidth;
    const W = dungeon.json.width;
    const H = dungeon.json.height;
    const collisions = dungeon.json.layers.find((l) => l.name === 'Collisions')?.data ?? [];
    const doors = parseLockedDoors(dungeon.objects('LockedDoors'));
    const spawn = dungeon.world.spawns.find((s) => s.id === 'entrance')!;
    const start = { tx: Math.floor(spawn.x / T), ty: Math.floor(spawn.y / T) };
    /** What Luís can walk to with only these gates open (the safe is solid, as in the scene). */
    const reach = (open: readonly string[]) => {
      const solid = collisions.map((g) => g !== 0);
      solid[ESCAPE.safe.tile.y * W + ESCAPE.safe.tile.x] = true;
      for (const door of doors) {
        if (open.includes(door.id)) continue;
        for (const t of doorTiles(door, T)) {
          const [x = 0, y = 0] = t.split(',').map(Number);
          solid[y * W + x] = true;
        }
      }
      return reachableTiles(solid, W, H, start);
    };
    const objects = [
      ...dungeon.objects('Interactive'),
      ...dungeon.objects('PuzzleObjects'),
      ...dungeon.objects('Collectibles'),
    ];
    /** Tiles of each thing Luís has to touch: Tiled objects, plus the runtime books and safe. */
    const things = new Map<string, { x: number; y: number; w: number; h: number }>();
    for (const o of objects) {
      things.set(o.name ?? '', {
        x: Math.floor((o.x ?? 0) / T),
        y: Math.floor((o.y ?? 0) / T),
        w: Math.max(1, Math.round((o.width ?? 0) / T)),
        h: Math.max(1, Math.round((o.height ?? 0) / T)),
      });
    }
    for (const b of MARKED_BOOKS) things.set(b.id, { ...b.tile, w: 1, h: 1 });
    things.set('cofre', { ...ESCAPE.safe.tile, w: 1, h: 1 });
    things.set('espadinha', { ...LEAF_SWORD.tile, w: 1, h: 1 });
    const usable = (r: Set<number>, name: string) => {
      const t = things.get(name);
      if (!t) throw new Error(name);
      for (let x = t.x; x < t.x + t.w; x++) {
        for (let y = t.y; y < t.y + t.h; y++) {
          const c = y * W + x;
          if ([c, c - 1, c + 1, c - W, c + W].some((n) => r.has(n))) return true;
        }
      }
      return false;
    };
    const all = (r: Set<number>, names: readonly string[]) => names.filter((n) => !usable(r, n));

    // Arriving: the maze (its key), the puzzle room (symbols, slots, moon plates), two of the
    // three marked books, the creaky shelf, the leaf sword, and the gallery's seal as a teaser.
    const first = [
      'chave_arquivo',
      'simbolo_1',
      'simbolo_2',
      'simbolo_3',
      'simbolo_4',
      'dungeon_inscription_enigmas',
      'dungeon_book_slots',
      'interruptor_1',
      'interruptor_2',
      'interruptor_3',
      'estante_movel',
      'livro_azul',
      'livro_verde',
      'espadinha',
      'dungeon_gate_gate_labirinto',
      'dungeon_gate_gate_enigmas',
      'dungeon_gate_gate_significado',
    ];
    const archive = [
      'livro_vermelho',
      'cofre',
      'disciplinas',
      'inscricao_oculta',
      'dungeon_statue',
      'meaning_pedestal',
      'meaning_shelf_casa',
      'meaning_shelf_promessa',
      'meaning_object_chave',
      'meaning_object_fotografia',
      'meaning_object_disco',
      'meaning_records',
      'dungeon_gate_gate_camara',
    ];
    const none = reach([]);
    expect(all(none, first)).toEqual([]);
    expect(archive.filter((n) => usable(none, n))).toEqual([]);
    // Either way into the archive is enough for everything there (and the gallery).
    for (const route of ['gate_labirinto', 'gate_enigmas']) {
      const r = reach([route]);
      expect(all(r, archive), route).toEqual([]);
      expect(usable(r, 'dungeon_throne'), route).toBe(false);
      const chamber = reach([route, 'gate_camara']);
      expect(
        all(chamber, ['dungeon_throne', 'dungeon_banner', 'dungeon_gate_gate_tesouro']),
      ).toEqual([]);
      expect(usable(chamber, 'dungeon_chest')).toBe(false);
      expect(usable(reach([route, 'gate_camara', 'gate_tesouro']), 'dungeon_chest')).toBe(true);
    }
  });
});

function startChapterVI(d: SaveData): void {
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
}
