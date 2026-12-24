import { readFileSync } from 'node:fs';
import { RECIPE_PAGE_PLACEMENTS } from '../cooking/pages';
import { trackById } from '../rhythm/tracks';
import { CHAPTERS } from '../cartography/chapters';
import { SIDE_QUESTS } from '../cartography/missions';
import { describe, expect, it } from 'vitest';
import { APARTMENT_LAYERS, parseCatSpots, parseSeats, seatFor } from '../apartment/model';
import { NavGrid } from '../apartment/nav';
import { parseNpcObjects } from '../characters/npcs';
import { parseOverworld, reachableTiles, type RawTiledObject } from '../overworld/world';
import { MEMORIES, memoriesAt } from '../state/memories';
import { MEMORY_IDS, parseSave } from '../state/save';
import { locationOfScene } from '../worldmap/locations';
import {
  BABI_AUDIO,
  BABI_FRIDGE_ITEMS,
  BABI_FRIDGE_ITEM_IDS,
  BABI_FX_FRAMES,
  BABI_IMAGES,
  BABI_LAYERS,
  BABI_MAP,
  BABI_SHEETS,
  BOOKSHELF,
  GI,
  GI_QUEST,
  GI_TALK,
  drawGiQuiz,
  RECORDS,
  ROOM_ACCESS,
  isRoomPrivate,
  recordById,
} from './content';
import { nextSpot, parseNpcSpots, parsePrivateRooms } from './model';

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

const mapJson = readJson<TiledJson>(BABI_MAP.url);
const objectLayers = Object.fromEntries(
  mapJson.layers.filter((l) => l.type === 'objectgroup').map((l) => [l.name, l.objects ?? []]),
);
const world = parseOverworld(objectLayers);
const T = mapJson.tilewidth;
const solid = mapJson.layers.find((l) => l.name === 'Collisions')!.data!.map((g) => g !== 0);
const spawn = world.spawns.find((s) => s.id === 'entrance')!;
const reach = reachableTiles(solid, mapJson.width, mapJson.height, {
  tx: Math.floor(spawn.x / T),
  ty: Math.floor(spawn.y / T),
});
const tileOf = (p: { x: number; y: number }) =>
  Math.floor((p.y - 2) / T) * mapJson.width + Math.floor(p.x / T);
const nearReach = (p: { x: number; y: number }) => {
  const i = tileOf(p);
  return [i, i - 1, i + 1, i - mapJson.width, i + mapJson.width].some((n) => reach.has(n));
};

/** Every interaction asked for in the brief (stable ids). */
const INTERACTION_IDS = [
  'babi_klimt_fan',
  'babi_cabaret_vinyl',
  'babi_record_player',
  'babi_bookshelf',
  'babi_sofa',
  'babi_computer',
  'babi_office_notes',
  'babi_bed',
  'babi_wardrobe',
  'sirius_food_bowl',
  'sirius_litter_box',
  'babi_fridge',
  'babi_stove',
  'babi_coffee',
  'babi_living_room_balcony',
  'babi_private_balcony',
];

describe('Babi apartment map', () => {
  it('is at the Golden Park location', () => {
    expect(locationOfScene('babi_apartment_interior')?.id).toBe('babi_apartment');
  });

  it('has separate tile and object layers', () => {
    const names = mapJson.layers.map((l) => l.name);
    for (const layer of ['Floor', 'Rugs', 'Walls', 'Furniture', 'Decorations', 'AbovePlayer']) {
      expect(names).toContain(layer);
    }
    expect(names).toContain('Collisions');
    for (const layer of [...Object.values(APARTMENT_LAYERS), ...Object.values(BABI_LAYERS)]) {
      expect(names).toContain(layer);
    }
    for (const layer of ['Interactive', 'Entrances', 'Transitions', 'Spawns']) {
      expect(names).toContain(layer);
    }
  });

  it('has every interaction with its stable id', () => {
    const ids = world.interactions.map((i) => i.id);
    for (const id of INTERACTION_IDS) expect(ids, id).toContain(id);
    expect(ids).toContain('babi_apartment_exit');
  });

  it('reaches every interaction, door and spot from the entrance', () => {
    expect(reach.has(tileOf(spawn))).toBe(true);
    for (const interaction of world.interactions) {
      const s = interaction.shape;
      if (s.kind !== 'rect') throw new Error('expected rect');
      const cells: number[] = [];
      for (let x = Math.floor(s.x / T) - 1; x <= Math.ceil((s.x + s.width) / T); x++) {
        for (let y = Math.floor(s.y / T) - 1; y <= Math.ceil((s.y + s.height) / T); y++) {
          cells.push(y * mapJson.width + x);
        }
      }
      expect(
        cells.some((c) => reach.has(c)),
        interaction.id,
      ).toBe(true);
    }
    for (const spot of parseNpcSpots(objectLayers[BABI_LAYERS.npcSpots] ?? [])) {
      expect(nearReach(spot), spot.id).toBe(true);
    }
    for (const spot of parseCatSpots(objectLayers[APARTMENT_LAYERS.catSpots] ?? [])) {
      expect(nearReach(spot), spot.id).toBe(true);
    }
  });

  it('leads back to Golden Park through the front door', () => {
    const exit = world.transitions.find((t) => t.targetScene === 'overworld');
    expect(exit).toMatchObject({ targetSpawn: 'babi_apartment', enabled: true });
    const overworld = readJson<TiledJson>('assets/games/tilemaps/overworld.json');
    const spawns = parseOverworld(
      Object.fromEntries(overworld.layers.map((l) => [l.name, l.objects ?? []])),
    ).spawns;
    expect(spawns.some((s) => s.id === 'babi_apartment')).toBe(true);
  });

  it('places seats for Luís and Babi on real interactions', () => {
    const seats = parseSeats(objectLayers[APARTMENT_LAYERS.seats] ?? []);
    for (const id of ['babi_sofa', 'babi_bed', 'babi_living_room_balcony']) {
      expect(seatFor(seats, id, 'luis'), id).toBeDefined();
      expect(seatFor(seats, id, 'babi'), id).toBeDefined();
    }
    const ids = new Set(world.interactions.map((i) => i.id));
    for (const seat of seats) expect(ids.has(seat.interactionId), seat.id).toBe(true);
  });

  it('gives Babi her resting points', () => {
    const spots = parseNpcSpots(objectLayers[BABI_LAYERS.npcSpots] ?? []);
    const ids = spots.map((s) => s.id);
    for (const id of [
      'sofa',
      'bookshelf',
      'record_player',
      'office_desk',
      'bedroom',
      'private_balcony',
      'kitchen',
    ]) {
      expect(ids).toContain(id);
    }
    expect(spots.find((s) => s.id === 'sofa')?.pose).toBe('sit');
  });

  it("is home to Sirius, Siena (Gi's cat) and Babi (Tocheco and Virgílio live with Luís)", () => {
    const npcs = parseNpcObjects(objectLayers[APARTMENT_LAYERS.npcs] ?? []);
    expect(npcs.map((n) => n.characterId).sort()).toEqual(['babi', 'siena', 'sirius']);
    expect(npcs.find((n) => n.characterId === 'siena')?.behavior).toBe('cat');
    expect(npcs.find((n) => n.characterId === 'sirius')?.behavior).toBe('cat');
    expect(npcs.find((n) => n.characterId === 'babi')?.behavior).toBe('resident');
  });

  it("closes Gi's rooms by default, with a door to come back from", () => {
    const rooms = parsePrivateRooms(objectLayers[BABI_LAYERS.privacy] ?? []);
    expect(rooms.map((r) => r.id).sort()).toEqual(['gi_bathroom', 'gi_bedroom']);
    for (const room of rooms) {
      expect(isRoomPrivate(room.id)).toBe(ROOM_ACCESS[room.id]?.private);
      expect(reach.has(room.back.ty * mapJson.width + room.back.tx), room.id).toBe(true);
    }
    expect(isRoomPrivate('kitchen')).toBe(false);
  });

  it('lets Gi walk only between reachable tiles of the shared rooms', () => {
    const rooms = parsePrivateRooms(objectLayers[BABI_LAYERS.privacy] ?? []);
    const shared = new Set(['sala', 'corredor', 'cozinha']);
    for (const spot of GI.spots) {
      const { x, y } = spot.tile;
      expect(reach.has(y * mapJson.width + x), spot.id).toBe(true);
      const px = x * 16 + 8;
      const py = y * 16 + 8;
      const room = (objectLayers[APARTMENT_LAYERS.rooms] ?? []).find((o) => {
        const ox = o.x ?? 0;
        const oy = o.y ?? 0;
        return px >= ox && px < ox + (o.width ?? 0) && py >= oy && py < oy + (o.height ?? 0);
      });
      const props = (room?.properties ?? []) as { name: string; value: unknown }[];
      const roomId = props.find((q) => q.name === 'locationId')?.value;
      expect(shared.has(String(roomId)), `${spot.id} in ${String(roomId)}`).toBe(true);
      for (const r of rooms) {
        const inside =
          x * 16 >= r.x && x * 16 < r.x + r.width && y * 16 >= r.y && y * 16 < r.y + r.height;
        expect(inside, spot.id).toBe(false);
      }
    }
  });

  it('has a cat spot next to the bowl and next to the litter box', () => {
    const spots = parseCatSpots(objectLayers[APARTMENT_LAYERS.catSpots] ?? []);
    expect(spots.filter((s) => s.kind === 'eat')).toHaveLength(1);
    expect(spots.some((s) => s.near === 'litter')).toBe(true);
    expect(spots.some((s) => s.onFurniture && s.near === 'sofa')).toBe(true);
  });
});

describe('Babi apartment content', () => {
  it("registers the apartment's memories (two objects, and Sirius's)", () => {
    expect(MEMORY_IDS).toContain('klimt_fan');
    expect(MEMORY_IDS).toContain('cabaret_vinyl');
    expect(memoriesAt('babi_apartment').sort()).toEqual([
      'cabaret_vinyl',
      'klimt_fan',
      'sirius_para_sempre',
    ]);
    expect(MEMORIES.klimt_fan.title).toBe('O Beijo');
    expect(MEMORIES.cabaret_vinyl.title).toBe('Life is a Cabaret');
    const ids = world.interactions.map((i) => i.id);
    expect(ids).toContain(MEMORIES.klimt_fan.interactionId);
    expect(ids).toContain(MEMORIES.cabaret_vinyl.interactionId);
  });

  it('saves the bowl and litter box of Sirius', () => {
    const save = parseSave({ babiApartment: { bowlFull: true, litterCleaned: 2.6 } });
    expect(save.babiApartment).toEqual({ bowlFull: true, litterCleaned: 2 });
    expect(parseSave({}).babiApartment).toEqual({ bowlFull: false, litterCleaned: 0 });
  });

  it('only plays local, personal recordings (never a downloaded soundtrack)', () => {
    expect(recordById('cabaret')).toBeDefined();
    for (const record of RECORDS) {
      for (const id of record.tracks) {
        const track = trackById(id);
        expect(track).toBeDefined();
        // The owner's files (personal/) or the game's own original songs; never a download.
        expect(track?.audio.url).toMatch(
          track?.audio.personal ? /^personal\// : /^assets\/games\//,
        );
      }
    }
    expect(new Set(RECORDS.map((r) => r.id)).size).toBe(RECORDS.length);
  });

  it('describes the books, the fridge and the wardrobe', () => {
    expect(BOOKSHELF.map((b) => b.id)).toEqual(['kundera', 'sacks', 'nunez', 'skinner', 'vinyls']);
    expect([...BABI_FRIDGE_ITEM_IDS]).toEqual([
      'coffee',
      'coke_zero',
      'leftovers',
      'ceviche',
      'sweet_potato',
      'cat_food',
    ]);
    for (const id of BABI_FRIDGE_ITEM_IDS) expect(BABI_FRIDGE_ITEMS[id].name).not.toBe('');
  });

  it('picks a different spot for Babi each time', () => {
    const spots = [{ id: 'a' }, { id: 'b' }, { id: 'c' }];
    for (const roll of [0, 0.4, 0.99]) expect(nextSpot(spots, 'a', roll)?.id).not.toBe('a');
    expect(nextSpot([{ id: 'a' }], 'a', 0.5)?.id).toBe('a');
    expect(nextSpot([], null, 0.5)).toBeUndefined();
  });

  it('has sprite sheets, close-up images and sounds of the right size', () => {
    const size = (url: string) => {
      const png = readFileSync(new URL(PUBLIC + url, import.meta.url));
      return { w: png.readUInt32BE(16), h: png.readUInt32BE(20) };
    };
    const frames = (sheet: { url: string; frameWidth: number; frameHeight: number }) => {
      const { w, h } = size(sheet.url);
      return (w / sheet.frameWidth) * (h / sheet.frameHeight);
    };
    expect(frames(BABI_SHEETS.fx)).toBeGreaterThanOrEqual(BABI_FX_FRAMES.length);
    expect(frames(BABI_SHEETS.fridge)).toBeGreaterThanOrEqual(BABI_FRIDGE_ITEM_IDS.length);
    for (const image of Object.values(BABI_IMAGES)) {
      expect(size(image.url), image.key).toEqual({ w: image.w, h: image.h });
    }
    for (const sound of Object.values(BABI_AUDIO)) {
      const wav = readFileSync(new URL(PUBLIC + sound.url, import.meta.url));
      expect(wav.subarray(0, 4).toString()).toBe('RIFF');
    }
  });
});

describe('NavGrid', () => {
  // 0 = floor, 1 = wall. Two rooms joined by a doorway at (3, 2).
  const plan = ['#######', '#..#..#', '#.....#', '#..#..#', '#######'];
  const nav = new NavGrid(7, 5, (x, y) => plan[y]?.[x] !== '.');

  it('finds the way through a doorway', () => {
    const path = nav.path({ tx: 1, ty: 1 }, { tx: 5, ty: 1 });
    expect(path).not.toBeNull();
    expect(path!.some((t) => t.tx === 3 && t.ty === 2)).toBe(true);
    expect(path![0]).toEqual({ tx: 1, ty: 1 });
    expect(path![path!.length - 1]).toEqual({ tx: 5, ty: 1 });
  });

  it('snaps to the nearest floor and returns null when there is no way', () => {
    expect(nav.nearestWalkable({ tx: 0, ty: 1 })).toEqual({ tx: 1, ty: 1 });
    const closed = new NavGrid(7, 5, (x, y) => plan[y]?.[x] !== '.' || (x === 3 && y === 2));
    expect(closed.path({ tx: 1, ty: 1 }, { tx: 5, ty: 1 })).toBeNull();
  });

  it('keeps only the corners as waypoints', () => {
    const points = nav.waypoints(nav.feetOf({ tx: 1, ty: 2 }), nav.feetOf({ tx: 5, ty: 2 }));
    expect(points).toEqual([nav.feetOf({ tx: 5, ty: 2 })]);
    const turn = nav.waypoints(nav.feetOf({ tx: 1, ty: 1 }), nav.feetOf({ tx: 5, ty: 3 }))!;
    expect(turn[turn.length - 1]).toEqual(nav.feetOf({ tx: 5, ty: 3 }));
    expect(turn.length).toBeGreaterThan(1);
  });
});

describe('Conquistar a Gi', () => {
  it('offers four topics, and only music (twenty one pilots) wins her over', () => {
    expect(GI_TALK.topics).toHaveLength(4);
    const music = GI_TALK.topics.filter((t) => t.id === 'musica');
    expect(music).toHaveLength(1);
    expect(music[0]?.label).toBe('Falar sobre música');
    expect(Object.values(GI_TALK.music).join(' ')).toContain('twenty one pilots');
    for (const t of GI_TALK.topics) {
      if (t.id !== 'musica' && t.id !== 'comida') expect(t.reply.length, t.id).toBeGreaterThan(0);
    }
    expect(GI_QUEST.title).toBe('Conquistar a Gi');
    expect(Object.keys(GI_QUEST.objectives)).toEqual(['conversa']);
  });

  it("quizzes him with the owner's questions: each has one right answer, never the first", () => {
    const q = GI_TALK.music.quiz;
    expect(q.questions).toHaveLength(7);
    for (const question of q.questions) {
      const ids = question.options.map((o) => o.id);
      expect(
        ids.filter((id) => id === question.answer),
        question.id,
      ).toHaveLength(1);
      expect(new Set(ids).size, question.id).toBe(ids.length);
      expect(ids[0], question.id).not.toBe(question.answer);
    }
    const answer = (id: string) => {
      const question = q.questions.find((x) => x.id === id);
      return question?.options.find((o) => o.id === question.answer)?.label;
    };
    expect(answer('album')).toBe('Vessel');
    expect(answer('ao_vivo')).toBe('The Line, no The Game Awards');
    expect(answer('pior')).toBe('The Craving');
    expect(answer('mais_ouvida')).toBe('Snap Back');
    expect(answer('coworkers')).toBe('Verdadeiro');
    expect(answer('tattoos')).toBe('Falso');
    expect(answer('grade')).toBe('Falso');
    expect([q.ask, q.pass]).toEqual([3, 2]);
  });

  it('draws three different questions for each try', () => {
    let seed = 1;
    const random = () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646;
    const seen = new Set<string>();
    for (let i = 0; i < 30; i++) {
      const ids = drawGiQuiz(random).map((x) => x.id);
      expect(ids).toHaveLength(3);
      expect(new Set(ids).size).toBe(3);
      ids.forEach((id) => seen.add(id));
    }
    expect(seen.size).toBe(7);
    expect(drawGiQuiz(() => 0)).toHaveLength(3);
    expect(drawGiQuiz(() => 0.9999)).toHaveLength(3);
  });

  it('is a Capítulo II objective, not a side quest', () => {
    const ii = CHAPTERS.find((c) => c.id === 'pequenas_coisas');
    expect(ii?.objectives.find((o) => o.id === 'gi')?.when).toEqual({
      kind: 'event',
      id: GI_QUEST.events.won,
    });
    expect(SIDE_QUESTS.some((s) => s.id === GI_QUEST.id)).toBe(false);
  });

  it('hints at the carbonara when they talk about food', () => {
    expect(GI_TALK.topics.find((t) => t.id === 'comida')?.label).toBe('Falar sobre comida');
    const hint = GI_TALK.food.hint.join(' ');
    expect(hint).toContain('carbonara');
    expect(hint).toContain('Villa Borghese');
    expect(RECIPE_PAGE_PLACEMENTS.find((p) => p.pageId === 'pagina_carbonara')?.interaction).toBe(
      'tempietto_diana',
    );
  });

  it('can be drawn with the pixel font', () => {
    const xml = readFileSync('public/assets/games/fonts/bmo-pixel.xml', 'utf8');
    const glyphs = new Set([...xml.matchAll(/char id="(\d+)"/g)].map((m) => Number(m[1])));
    const strings = (v: unknown): string[] =>
      typeof v === 'string'
        ? [v]
        : Array.isArray(v)
          ? v.flatMap(strings)
          : v && typeof v === 'object'
            ? Object.values(v).flatMap(strings)
            : [];
    const missing = new Set<string>();
    for (const t of strings([GI_TALK, GI_QUEST.title, GI_QUEST.objectives, GI.lines]))
      for (const ch of t) if (!glyphs.has(ch.codePointAt(0) ?? 0)) missing.add(ch);
    expect([...missing]).toEqual([]);
  });
});
