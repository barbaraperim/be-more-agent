import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { parseSeats } from '../apartment/model';
import { parseNpcSpots } from '../babi/model';
import { CHARACTERS, sheetsOf } from '../characters/registry';
import { parseOverworld, reachableTiles, type RawTiledObject } from '../overworld/world';
import { getLocation, locationOfScene } from '../worldmap/locations';
import { MEMORIES } from '../state/memories';
import {
  ANNIE,
  LESTAT,
  BABI_GREETING,
  BABI_TALK,
  BARTENDER_GREETING,
  LIGHT_KINDS,
  ORDERS,
  OUTFIT_REACTIONS,
  PATRON_LINES,
  PATRON_NAMES,
  POSTERS,
  SONGS,
  UBA_AUDIO,
  UBA_FX_FRAMES,
  UBA_LAYERS,
  UBA_LIGHT,
  UBA_MAP,
  UBA_MEMORY_HOOKS,
  UBA_PATRON_IDS,
  UBA_SHEETS,
  lestatIsHere,
  memoryForHook,
  outfitReaction,
  pickRumor,
} from './content';
import { registerUbaMinigame, ubaMinigame } from './minigames';
import {
  babiPresent,
  cycleLine,
  parseLights,
  parsePatrons,
  parseRoofZones,
  parseRoutes,
  pickBabiSpot,
  roofAlpha,
  tableSeats,
  underRoof,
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

const mapJson = readJson<TiledJson>(UBA_MAP.url);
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
const solid = mapJson.layers.find((l) => l.name === 'Collisions')!.data!.map((g) => g !== 0);
const tileOf = (p: { x: number; y: number }) => Math.floor((p.y - 2) / T) * W + Math.floor(p.x / T);
const spawn = world.spawns.find((s) => s.id === 'entrance')!;
const reach = reachableTiles(solid, W, mapJson.height, {
  tx: Math.floor(spawn.x / T),
  ty: Math.floor(spawn.y / T),
});
const nearReach = (p: { x: number; y: number }) => {
  const i = tileOf(p);
  return [i, i - 1, i + 1, i - W, i + W].some((n) => reach.has(n));
};

describe('UBA Taverna map', () => {
  it('belongs to the bar_uba location, renamed UBA Taverna', () => {
    expect(locationOfScene('uba_taverna')?.id).toBe('bar_uba');
    const location = getLocation('bar_uba');
    expect(location?.name).toBe('UBA Taverna');
    expect(location?.arrival).toEqual({ scene: 'uba_taverna', spawn: 'courtyard' });
  });

  it('is made of separate tile and object layers (not one background image)', () => {
    const names = mapJson.layers.map((l) => l.name);
    for (const layer of [
      'Ground',
      'Pattern',
      'Walls',
      'Furniture',
      'Vegetation',
      'Decorations',
      'Overhead',
      'Roof',
      'Collisions',
      'Interactive',
      'Transitions',
      'Spawns',
      'NPCs',
      'NpcRoutes',
      'Seats',
      'NpcSpots',
      'RoofZones',
      'Lighting',
    ]) {
      expect(names).toContain(layer);
    }
  });

  it('has every interaction of the brief', () => {
    const ids = new Set(world.interactions.map((i) => i.id));
    for (const id of [
      'uba_counter',
      'uba_pool_table',
      'uba_speaker',
      'uba_seating',
      'uba_posters',
      'uba_outdoor_trees',
    ]) {
      expect(ids.has(id), id).toBe(true);
    }
    for (const poster of world.interactions.filter((i) => i.id === 'uba_posters')) {
      expect(POSTERS[poster.variant ?? ''], poster.variant).toBeDefined();
    }
  });

  it('reaches every interaction and exit from the entrance', () => {
    for (const i of world.interactions) {
      const b = i.shape.kind === 'rect' ? i.shape : null;
      expect(b, i.id).not.toBeNull();
      const cells: number[] = [];
      for (let x = b!.x; x < b!.x + b!.width; x += T) {
        for (let y = b!.y; y < b!.y + b!.height; y += T) cells.push(tileOf({ x, y: y + 2 }));
      }
      const ok = cells.some((c) => [c, c - 1, c + 1, c - W, c + W].some((n) => reach.has(n)));
      expect(ok, `${i.id}:${i.variant ?? ''}`).toBe(true);
    }
    expect(world.transitions.every((t) => t.enabled && t.targetScene === 'overworld')).toBe(true);
    expect(world.transitions.length).toBeGreaterThanOrEqual(2);
  });

  it('never spawns Luís inside furniture, walls or people', () => {
    const patrons = parsePatrons(objects(UBA_LAYERS.npcs));
    for (const id of ['entrance', 'courtyard']) {
      const s = world.spawns.find((sp) => sp.id === id)!;
      expect(reach.has(tileOf(s)), id).toBe(true);
      for (const p of patrons) expect(tileOf(p)).not.toBe(tileOf(s));
    }
  });

  it('seats Luís and Babi at the tables, next to a reachable floor tile', () => {
    const seats = parseSeats(objects(UBA_LAYERS.seats));
    const tables = world.interactions.filter((i) => i.id === 'uba_seating');
    expect(tables.length).toBeGreaterThanOrEqual(8);
    for (const t of tables) {
      const { luis } = tableSeats(seats, t.variant ?? '');
      expect(luis, t.variant).toBeDefined();
      expect(nearReach(luis!)).toBe(true);
    }
    const quiet = tableSeats(seats, 'mesa_quieta');
    expect(quiet.luis && quiet.babi).toBeTruthy();
  });

  it('puts Annie on a reachable patio tile, with her line', () => {
    expect(reach.has(ANNIE.tile.y * W + ANNIE.tile.x)).toBe(true);
    expect(ANNIE.line).toBe('Luís, queridoo! Vamos rachar um litrão com a Babi!');
    expect(UBA_PATRON_IDS).toContain('annie');
  });

  it('has Lestat under the lamp (the theatre invitation; a vampire Luís is Louis to him)', () => {
    expect(reach.has(LESTAT.tile.y * W + LESTAT.tile.x)).toBe(true);
    expect(UBA_PATRON_IDS).toContain('uba_lestat');
    expect(CHARACTERS.uba_lestat.lazy).toBe(true);
    const outfits = CHARACTERS.luis.outfits;
    expect(outfits.filter(lestatIsHere).map((o) => o.id)).toEqual(['russian', 'louis']);
    expect(LESTAT.greeting.length).toBeGreaterThan(0);
    expect(LESTAT.lines.length).toBeGreaterThan(0);
  });

  it('has the patrons (6 to 10 active), their routes and Babi spots', () => {
    const patrons = parsePatrons(objects(UBA_LAYERS.npcs));
    expect(patrons.length).toBeGreaterThanOrEqual(6);
    expect(patrons.length).toBeLessThanOrEqual(10);
    // Annie and Lestat are placed by the scene (uba/content.ts ANNIE, LESTAT), not by the map.
    expect(new Set(patrons.map((p) => p.characterId))).toEqual(
      new Set(UBA_PATRON_IDS.filter((id) => id !== 'annie' && id !== 'uba_lestat')),
    );
    const routes = parseRoutes(objects(UBA_LAYERS.routes));
    for (const p of patrons.filter((pp) => pp.route)) {
      const route = routes.get(p.route)!;
      expect(route.length, p.route).toBeGreaterThanOrEqual(2);
      // Straight legs only (no pathfinding at runtime).
      route.forEach((a, i) => {
        const b = route[(i + 1) % route.length]!;
        expect(a.x === b.x || a.y === b.y, `${p.route} ${i}`).toBe(true);
      });
    }
    const spots = parseNpcSpots(objects(UBA_LAYERS.npcSpots));
    expect(spots.map((s) => s.id).sort()).toEqual(
      ['balcao', 'conversa', 'mesa_quieta', 'patio', 'sinuca'].sort(),
    );
  });

  it('has a roof zone over the veranda and lights of known kinds', () => {
    const zones = parseRoofZones(objects(UBA_LAYERS.roofZones));
    expect(zones).toHaveLength(1);
    expect(underRoof(zones, { x: 20 * T, y: 10 * T })).toBe(true);
    expect(underRoof(zones, spawn)).toBe(false);
    const lights = parseLights(objects(UBA_LAYERS.lighting));
    expect(lights.length).toBeGreaterThan(10);
    expect(lights.length).toBeLessThan(60);
    expect(new Set(lights.map((l) => l.kind)).size).toBe(Object.keys(LIGHT_KINDS).length);
  });
});

describe('UBA Taverna content', () => {
  it('uses the lines of the brief', () => {
    expect(BARTENDER_GREETING).toBe('Boa noite, guerreiro! Sobreviveu a mais um dia na UNESP?');
    expect(BABI_GREETING).toBe('Guerreiro Luís! Que surpresa encontrar você por aqui.');
    expect(BABI_TALK[0]).toBe(
      'Depois de tantas aventuras, acho que merecemos uma pausa na taverna.',
    );
    expect(POSTERS.guerreiro?.text).toContain(
      'Procura-se guerreiro para sobreviver ao último semestre.',
    );
    expect(PATRON_LINES.engineer).toContain(
      'Sinuca é uma questão de física. O problema é que eu reprovei em física.',
    );
    expect(PATRON_LINES.vampire_fan).toContain(
      'Você também acha que o Lestat é dramaticamente incompreendido?',
    );
    expect(ORDERS.map((o) => o.label)).toEqual([
      'Pedir uma cerveja',
      'Pedir um refrigerante',
      'Pedir uma porção',
    ]);
  });

  it('has no economy yet (prices and inventory are empty hooks)', () => {
    expect(ORDERS.every((o) => o.price === null && o.inventoryItem === null)).toBe(true);
  });

  it('reacts to the outfits, with no mechanical effect', () => {
    expect(outfitReaction('russian', 'vampire_fan')).toBe(
      'Finalmente alguém vestido adequadamente para a eternidade.',
    );
    expect(outfitReaction('finn', 'bartender')).toBe(
      'Um aventureiro! Você aceita missões ou veio só pela cerveja?',
    );
    expect(outfitReaction('default', 'bartender')).toBeNull();
    for (const reactions of Object.values(OUTFIT_REACTIONS)) {
      for (const role of Object.keys(reactions ?? {})) expect(PATRON_NAMES).toHaveProperty(role);
    }
  });

  it('never invents memories: hooks are empty or point to an owner photo memory of the Uba', () => {
    for (const hook of Object.keys(UBA_MEMORY_HOOKS) as (keyof typeof UBA_MEMORY_HOOKS)[]) {
      const id = memoryForHook(hook);
      if (id === null) continue;
      expect(MEMORIES[id].locationId).toBe('bar_uba');
      expect(MEMORIES[id].media?.urls.every((u) => u.startsWith('personal/'))).toBe(true);
    }
    expect(memoryForHook('beer_with_babi')).toBe('uba_night');
    expect(memoryForHook('courtyard')).toBeNull();
    expect(memoryForHook('babi_conversation')).toBeNull();
  });

  it('picks rumors and lines safely', () => {
    expect(pickRumor([], 0.5)).toBeNull();
    expect(pickRumor(['a', 'b'], 0.99)).toBe('b');
    expect(cycleLine(['a', 'b'], 3)).toBe('b');
    expect(cycleLine([], 3)).toBe('');
  });

  it('places Babi where configured, or at a random spot', () => {
    const spots = parseNpcSpots(objects(UBA_LAYERS.npcSpots));
    expect(pickBabiSpot(spots, 'sinuca', 0)?.id).toBe('sinuca');
    expect(pickBabiSpot(spots, 'random', 0.999)).toBeDefined();
    expect(babiPresent('absent', 0)).toBe(false);
    expect(babiPresent('present', 0.9)).toBe(true);
  });

  it('fades the roof smoothly', () => {
    expect(roofAlpha(1, true, 110)).toBeCloseTo(0.5);
    expect(roofAlpha(0.1, true, 500)).toBe(0);
    expect(roofAlpha(0.9, false, 500)).toBe(1);
  });

  it('lets future minigames plug in', async () => {
    expect(ubaMinigame('pool')).toBeNull();
    let partner: string | null = 'none';
    const off = registerUbaMinigame('pool', async (ctx) => {
      partner = ctx.partner;
    });
    await ubaMinigame('pool')?.({ partner: 'babi' });
    expect(partner).toBe('babi');
    off();
    expect(ubaMinigame('pool')).toBeNull();
  });

  it('has lazy patrons with sheets, and its sprites and sounds', () => {
    const size = (url: string) => {
      const png = readFileSync(new URL(PUBLIC + url, import.meta.url));
      return { w: png.readUInt32BE(16), h: png.readUInt32BE(20) };
    };
    for (const id of UBA_PATRON_IDS) {
      expect(CHARACTERS[id].lazy).toBe(true);
      for (const sheet of sheetsOf(CHARACTERS[id]))
        expect(size(sheet.url)).toEqual({ w: 64, h: 96 });
    }
    const fx = size(UBA_SHEETS.fx.url);
    expect((fx.w / 16) * (fx.h / 16)).toBeGreaterThanOrEqual(UBA_FX_FRAMES.length);
    expect(size(UBA_LIGHT.url)).toEqual({ w: UBA_LIGHT.size, h: UBA_LIGHT.size });
    for (const sound of [...Object.values(UBA_AUDIO), ...SONGS]) {
      const wav = readFileSync(new URL(PUBLIC + sound.url, import.meta.url));
      expect(wav.subarray(0, 4).toString()).toBe('RIFF');
      expect(wav.length, sound.url).toBeLessThan(700_000);
    }
  });
});

describe('Funk no pátio (side quest)', () => {
  it('counts the best score on either funk song of the courtyard', async () => {
    const { FUNK_QUEST, formatPoints, funkBest, funkQuestStatus } = await import('./funk');
    const { VENUES } = await import('../rhythm/venues');
    const { emptySave } = await import('../state/save');
    const { missionPhases } = await import('../cartography/missions');
    const { IMPOSTOR_CHAPTER } = await import('../impostor/quest');
    for (const id of FUNK_QUEST.tracks) expect(VENUES.uba_taverna_music.playlist).toContain(id);
    expect(formatPoints(80000)).toBe('80.000');
    expect(formatPoints(123456)).toBe('123.456');

    const d = emptySave();
    expect(funkBest(d)).toBeNull();
    expect(funkQuestStatus(d)).toBe('pending');
    const best = (score: number) => ({
      score,
      accuracy: 0.8,
      maxCombo: 20,
      className: 'mandou_bem' as const,
    });
    d.rhythm.tracks['noite_na_uba'] = {
      discoveredAt: '',
      completions: 1,
      best: { insano: best(200000) },
    };
    expect(funkQuestStatus(d)).toBe('pending'); // not a funk
    d.rhythm.tracks['bolhas_makiavelicas'] = {
      discoveredAt: '',
      completions: 1,
      best: { tranquilo: best(54300) },
    };
    expect(funkQuestStatus(d)).toBe('active');

    d.quests[IMPOSTOR_CHAPTER] = {
      status: 'active',
      currentObjective: null,
      completedObjectives: [],
    } as never;
    const phase = () => missionPhases(d).find((p) => p.id === IMPOSTOR_CHAPTER)!;
    expect(phase().side.active[0]?.steps[0]?.text).toBe(
      'Faça 80.000 pontos dançando um funk no UBA (melhor: 54.300).',
    );
    d.rhythm.tracks['ela_e_profissional'] = {
      discoveredAt: '',
      completions: 1,
      best: { animado: best(81000) },
    };
    expect(funkQuestStatus(d)).toBe('completed');
    expect(phase().side.completed).toContain(FUNK_QUEST.title);
  });
});

describe('Cerveja com a Babi (Chapter V)', () => {
  it("is the owner's moment, one of the chapter's objectives (not a side quest)", async () => {
    const { BEER_WITH_BABI } = await import('./content');
    const { emptySave } = await import('../state/save');
    const { completeEvent } = await import('../state/actions');
    const { missionPhases } = await import('../cartography/missions');
    const { IMPOSTOR_CHAPTER } = await import('../impostor/quest');
    expect(BEER_WITH_BABI.lines.map((l) => l.speaker)).toEqual([
      'Princesa Babi',
      'Luís',
      'Princesa Babi',
    ]);
    const d = emptySave();
    d.quests[IMPOSTOR_CHAPTER] = {
      status: 'active',
      currentObjective: null,
      completedObjectives: [],
    } as never;
    const { CHAPTERS } = await import('../cartography/chapters');
    const { chapterObjectivesMet } = await import('../cartography/model');
    const chapter = CHAPTERS.find((c) => c.id === IMPOSTOR_CHAPTER)!;
    const phase = () => missionPhases(d).find((p) => p.id === IMPOSTOR_CHAPTER)!;
    const titles = () =>
      [...phase().side.pending, ...phase().side.completed].map((q) =>
        typeof q === 'string' ? q : q.title,
      );
    expect(titles()).not.toContain(BEER_WITH_BABI.title);
    expect(chapterObjectivesMet(d, chapter).map((o) => o.id)).not.toContain('cerveja');
    expect(completeEvent(d, BEER_WITH_BABI.event)).toBe(true);
    expect(chapterObjectivesMet(d, chapter).map((o) => o.id)).toContain('cerveja');
  });
});
