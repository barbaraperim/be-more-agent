import { existsSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { OVERWORLD_MAP } from '../overworld/config';
import {
  LOCATION_IDS,
  containsPoint,
  parseOverworld,
  reachableTiles,
  type RawTiledObject,
} from '../overworld/world';
import { SaveStore, emptySave, parseSave, type StorageLike } from '../state/save';
import { saveSummary } from '../state/session';
import {
  DISCOVERY_SOUND_DIR,
  LANDMARK_ART,
  UI_FRAMES,
  WORLDMAP_ASSETS,
  landmarkFrame,
} from './assets';
import { DiscoveryService } from './discovery';
import {
  STARTING_LOCATION,
  discoverySoundIds,
  getLocation,
  locationOfScene,
  publicLocations,
  registerLocation,
} from './locations';
import {
  FogGrid,
  checkTravel,
  discoveryAt,
  landmarkAnchor,
  nearestOpenTile,
  parseDiscoveryZones,
  parseWorldMapData,
  pickNeighbour,
  type RawTiledMap,
} from './model';

const PUBLIC_DIR = '../../../../public/';
const read = (path: string) => readFileSync(new URL(PUBLIC_DIR + path, import.meta.url));
const exists = (path: string) => existsSync(new URL(PUBLIC_DIR + path, import.meta.url));

interface OverworldJson extends RawTiledMap {
  layers: { name: string; type: string; data?: number[]; objects?: RawTiledObject[] }[];
}
const raw = JSON.parse(read(OVERWORLD_MAP.url).toString('utf8')) as OverworldJson;
const data = parseWorldMapData(raw);
const objectLayers = Object.fromEntries(
  raw.layers.filter((l) => l.type === 'objectgroup').map((l) => [l.name, l.objects ?? []]),
);
const world = parseOverworld(objectLayers);
const solid = raw.layers.find((l) => l.name === 'Collisions')!.data!.map((g) => g !== 0);
const T = raw.tilewidth;
const isSolid = (tx: number, ty: number) => solid[ty * raw.width + tx] === true;

class MemoryStorage implements StorageLike {
  readonly items = new Map<string, string>();
  getItem(key: string) {
    return this.items.get(key) ?? null;
  }
  setItem(key: string, value: string) {
    this.items.set(key, value);
  }
}

function newService(storage = new MemoryStorage()) {
  let t = 0;
  const now = () => new Date(Date.UTC(2026, 10, 27, 12, 0, t++));
  const save = new SaveStore(storage, 'k', now);
  return { save, service: new DiscoveryService(save, now), storage };
}

// --- registry vs. the real map -------------------------------------------------------------

describe('location registry', () => {
  it('has the six initial places with their Portuguese names', () => {
    const names = Object.fromEntries(publicLocations().map((l) => [l.id, l.name]));
    expect(names).toEqual({
      luis_apartment: 'Residencial Up Club — Apartamento do Guerreiro Luís',
      babi_apartment: 'Golden Park — Apartamento da Princesa Babi',
      villa_borghese: 'Villa Borghese',
      peruvian_restaurant: 'Restaurante Peruano',
      bar_uba: 'UBA Taverna',
      unesp: 'Universidade UNESP',
    });
    expect(
      publicLocations()
        .map((l) => l.id)
        .sort(),
    ).toEqual([...LOCATION_IDS].sort());
  });

  it('places every landmark from its Tiled Locations zone', () => {
    for (const l of publicLocations()) {
      const anchor = landmarkAnchor(data, l.id);
      expect(anchor, l.id).not.toBeNull();
      expect(containsPoint(data.zones.get(l.id)!, anchor!.x, anchor!.y), l.id).toBe(true);
    }
  });

  it('discovers places at entrances (zones), all reachable on foot', () => {
    const start = world.spawns.find((s) => s.isDefault)!;
    const reach = reachableTiles(solid, raw.width, raw.height, {
      tx: Math.floor(start.x / T),
      ty: Math.floor(start.y / T),
    });
    for (const l of publicLocations()) {
      const zones = data.discovery.filter((z) => z.locationId === l.id);
      expect(zones.length, l.id).toBeGreaterThan(0);
      for (const z of zones) {
        if (z.shape.kind !== 'rect') throw new Error('expected rect');
        let walkable = false;
        for (let ty = z.shape.y / T; ty < (z.shape.y + z.shape.height) / T; ty++) {
          for (let tx = z.shape.x / T; tx < (z.shape.x + z.shape.width) / T; tx++) {
            if (reach.has(ty * raw.width + tx)) walkable = true;
          }
        }
        expect(walkable, z.name).toBe(true);
      }
    }
  });

  it('arrives outside, on a walkable tile reachable from home', () => {
    const start = world.spawns.find((s) => s.isDefault)!;
    const reach = reachableTiles(solid, raw.width, raw.height, {
      tx: Math.floor(start.x / T),
      ty: Math.floor(start.y / T),
    });
    // The UBA Taverna lands in its own courtyard (tested in uba.test.ts); the rest outside.
    for (const l of publicLocations().filter((pl) => pl.id !== 'bar_uba')) {
      expect(l.arrival?.scene, l.id).toBe('overworld');
      const spawn = world.spawns.find((s) => s.id === l.arrival?.spawn);
      expect(spawn, l.id).toBeDefined();
      const tx = Math.floor(spawn!.x / T);
      const ty = Math.floor(spawn!.y / T);
      expect(isSolid(tx, ty), l.id).toBe(false);
      expect(reach.has(ty * raw.width + tx), l.id).toBe(true);
    }
    expect(getLocation('villa_borghese')?.arrival?.spawn).toBe('villa_borghese_gate');
  });

  it('knows which interiors belong to which place', () => {
    expect(locationOfScene('luis_apartment_interior')?.id).toBe('luis_apartment');
    expect(locationOfScene('overworld')).toBeUndefined();
    expect(STARTING_LOCATION).toBe('luis_apartment');
  });

  it('has art and a sound file for every place (plus the shared and secret ones)', () => {
    for (const l of publicLocations()) expect(LANDMARK_ART).toContain(l.art);
    for (const id of discoverySoundIds()) {
      expect(exists(`${DISCOVERY_SOUND_DIR}/${id}.wav`), id).toBe(true);
    }
  });

  it('has sprite sheets matching the frame lists', () => {
    const size = (url: string) => {
      const png = read(url);
      return { w: png.readUInt32BE(16), h: png.readUInt32BE(20) };
    };
    const lm = size(WORLDMAP_ASSETS.landmarks.url);
    expect((lm.w / 64) * (lm.h / 48)).toBe(LANDMARK_ART.length * 2);
    expect(landmarkFrame('secret', true)).toBe(LANDMARK_ART.length * 2 - 1);
    const ui = size(WORLDMAP_ASSETS.ui.url);
    expect((ui.w / 16) * (ui.h / 16)).toBeGreaterThanOrEqual(UI_FRAMES.length);
    const mini = size(WORLDMAP_ASSETS.minimap.url);
    expect(mini).toEqual({ w: (raw.width * T) / 8, h: (raw.height * T) / 8 });
  });
});

// --- discovery zones -----------------------------------------------------------------------

describe('discovery zones', () => {
  const zones = parseDiscoveryZones([
    {
      name: 'a',
      type: 'discovery',
      x: 0,
      y: 0,
      width: 32,
      height: 32,
      properties: [{ name: 'locationId', value: 'villa_borghese' }],
    },
    {
      name: 'b',
      type: 'discovery',
      x: 100,
      y: 0,
      width: 32,
      height: 32,
      properties: [
        { name: 'locationId', value: 'vampire_crypt' },
        { name: 'requiresOutfit', value: 'russian' },
      ],
    },
    { name: 'c', type: 'spawn', x: 0, y: 0 },
  ] as RawTiledObject[]);

  it('parses only discovery objects with a location id', () => {
    expect(zones.map((z) => z.name)).toEqual(['a', 'b']);
  });

  it('triggers only for undiscovered places and the right outfit', () => {
    const none = () => false;
    expect(discoveryAt(zones, { x: 10, y: 10 }, none, 'finn')?.locationId).toBe('villa_borghese');
    expect(discoveryAt(zones, { x: 10, y: 10 }, () => true, 'finn')).toBeNull();
    expect(discoveryAt(zones, { x: 110, y: 10 }, none, 'finn')).toBeNull();
    expect(discoveryAt(zones, { x: 110, y: 10 }, none, 'russian')?.locationId).toBe(
      'vampire_crypt',
    );
    expect(discoveryAt(zones, { x: 60, y: 60 }, none, 'finn')).toBeNull();
  });
});

// --- fog, navigation, safety, travel rules ---------------------------------------------

describe('fog of war grid', () => {
  it('marks what was seen and survives a save round trip', () => {
    const fog = new FogGrid(raw.width * T, raw.height * T, T);
    expect(fog.count()).toBe(0);
    expect(fog.markRect(0, 0, 400, 240)).toBe(true);
    expect(fog.markRect(0, 0, 400, 240)).toBe(false);
    const n = fog.count();
    expect(n).toBe(Math.ceil(400 / 64) * Math.ceil(240 / 64));
    const again = new FogGrid(raw.width * T, raw.height * T, T, fog.encode());
    expect(again.count()).toBe(n);
    expect(again.isExplored(0, 0)).toBe(true);
    expect(again.isExplored(30, 30)).toBe(false);
    expect(new FogGrid(640, 640, 16, 'zz').count()).toBe(0);
  });

  it('finds the cells of a zone', () => {
    const fog = new FogGrid(640, 640, 16);
    const cells = fog.cellsIn({ kind: 'rect', x: 64, y: 64, width: 128, height: 64 });
    expect(cells.length).toBe(2 * 1);
    expect(fog.cellsIn({ kind: 'rect', x: 64, y: 64, width: 64, height: 64 }, 1).length).toBe(9);
  });
});

describe('map navigation', () => {
  const points = [
    { id: 'home', x: 100, y: 100 },
    { id: 'north', x: 110, y: 20 },
    { id: 'east', x: 200, y: 110 },
    { id: 'far_east', x: 400, y: 100 },
    { id: 'south', x: 90, y: 300 },
  ];
  it('moves to the nearest place in the pressed direction', () => {
    expect(pickNeighbour(points, 'home', 'up')).toBe('north');
    expect(pickNeighbour(points, 'home', 'right')).toBe('east');
    expect(pickNeighbour(points, 'east', 'right')).toBe('far_east');
    expect(pickNeighbour(points, 'home', 'down')).toBe('south');
    expect(pickNeighbour(points, 'home', 'left')).toBeNull();
  });
});

describe('safe arrival', () => {
  it('keeps a free tile and moves off walls to the nearest free one', () => {
    const wall = (tx: number) => tx < 5;
    expect(nearestOpenTile(wall, 10, 10, 7, 3)).toEqual({ tx: 7, ty: 3 });
    expect(nearestOpenTile(wall, 10, 10, 2, 3)).toEqual({ tx: 5, ty: 3 });
    expect(nearestOpenTile(() => true, 10, 10, 2, 3)).toBeNull();
  });
});

describe('fast travel rules', () => {
  const villa = getLocation('villa_borghese')!;
  const base = {
    isDiscovered: () => true,
    currentLocationId: 'luis_apartment',
    sceneExists: (k: string) => k === 'overworld',
    busy: false,
  };
  it('is free and allowed to discovered places elsewhere', () => {
    expect(checkTravel(villa, base)).toEqual({ ok: true });
  });
  it('refuses undiscovered places, the current place, missing scenes and transitions', () => {
    expect(checkTravel(villa, { ...base, isDiscovered: () => false })).toMatchObject({
      reason: 'undiscovered',
    });
    expect(checkTravel(villa, { ...base, currentLocationId: 'villa_borghese' })).toMatchObject({
      reason: 'here',
    });
    expect(checkTravel(villa, { ...base, sceneExists: () => false })).toMatchObject({
      reason: 'no_destination',
    });
    expect(checkTravel(villa, { ...base, busy: true })).toMatchObject({ reason: 'busy' });
    expect(checkTravel(undefined, base)).toMatchObject({ reason: 'undiscovered' });
  });
});

// --- discovery service + save ------------------------------------------------------------

describe('discovery service', () => {
  it('discovers each place once, in order, and persists it', () => {
    const { service, storage } = newService();
    expect(service.discover('villa_borghese').kind).toBe('new');
    expect(service.discover('villa_borghese').kind).toBe('known');
    expect(service.discover('not_a_place').kind).toBe('known');
    service.discover('bar_uba');
    expect(service.discovered().map((l) => l.id)).toEqual(['villa_borghese', 'bar_uba']);
    expect(service.progress()).toEqual({ found: 2, total: 6 });

    const reloaded = new DiscoveryService(new SaveStore(storage, 'k'));
    expect(reloaded.isDiscovered('bar_uba')).toBe(true);
    expect(reloaded.pendingReveals().map((l) => l.id)).toEqual(['villa_borghese', 'bar_uba']);
  });

  it('plays each map reveal only once', () => {
    const { service, storage } = newService();
    service.discover('unesp');
    expect(service.hasNews()).toBe(true);
    service.markRevealed('unesp');
    expect(service.pendingReveals()).toEqual([]);
    expect(service.hasNews()).toBe(false);
    expect(new DiscoveryService(new SaveStore(storage, 'k')).isRevealed('unesp')).toBe(true);
  });

  it('keeps secret places hidden and out of the counter', () => {
    registerLocation({
      id: 'test_secret_crypt',
      name: 'Cripta Secreta',
      shortName: 'Cripta',
      secret: true,
      fastTravel: true,
      arrival: { scene: 'overworld', spawn: 'luis_apartment' },
      requiresOutfit: 'russian',
    });
    const { service, save } = newService();
    expect(service.progress().total).toBe(6);
    expect(service.discovered()).toEqual([]);
    expect(service.discover('test_secret_crypt').kind).toBe('new');
    expect(service.progress()).toEqual({ found: 0, total: 6 });
    // The title screen's "Locais descobertos" counts the same way.
    expect(saveSummary(save.data)).toMatchObject({ locationsDiscovered: 0, locationsTotal: 6 });
    expect(service.discovered().map((l) => l.id)).toEqual(['test_secret_crypt']);
    expect(getLocation('test_secret_crypt')).toMatchObject({
      art: 'secret',
      sound: 'secret',
      animation: 'secret',
    });
  });

  it('shows memory stars only for found memories, and twinkles new ones once', () => {
    const { save, service } = newService();
    service.discover('luis_apartment');
    expect(service.memoriesFound('luis_apartment')).toEqual([]);
    expect(service.newMapMemories()).toEqual([]);
    save.discoverMemory('mirror_photo');
    expect(service.memoriesFound('luis_apartment')).toEqual(['mirror_photo']);
    expect(service.newMapMemories()).toEqual(['mirror_photo']);
    service.markMapMemoriesSeen(['mirror_photo']);
    expect(service.newMapMemories()).toEqual([]);
    // Discovering a place never discovers its memories.
    expect(save.isMemoryDiscovered('shower_song')).toBe(false);
  });

  it('saves the fog when flushed', () => {
    const { service, storage } = newService();
    service.fog(raw.width * T, raw.height * T, T);
    service.explore(0, 0, 400, 240);
    service.flushFog();
    const reloaded = new DiscoveryService(new SaveStore(storage, 'k'));
    expect(reloaded.fog(raw.width * T, raw.height * T, T).count()).toBeGreaterThan(0);
  });
});

describe('save: exploration, position and settings', () => {
  it('sanitises broken exploration data', () => {
    const parsed = parseSave({
      exploration: {
        locations: {
          villa_borghese: { at: '2026-01-01', order: 1, revealed: true },
          'bad id!': { at: 'x' },
          unesp: 3,
        },
        explored: 'not-hex',
        mapMemoriesSeen: ['mirror_photo', 7, 'mirror_photo'],
      },
      position: { scene: 'overworld', x: 10, y: 20, facing: 'sideways' },
      settings: { volume: 5, muted: 'no' },
    });
    expect(Object.keys(parsed.exploration.locations)).toEqual(['villa_borghese']);
    expect(parsed.exploration.explored).toBe('');
    expect(parsed.exploration.mapMemoriesSeen).toEqual(['mirror_photo']);
    expect(parsed.position).toEqual({ scene: 'overworld', x: 10, y: 20, facing: 'down' });
    // Settings moved out of the adventure (state/settings.ts).
    expect('settings' in parsed).toBe(false);
    expect(parseSave({ position: { scene: 'x', x: NaN, y: 0 } }).position).toBeNull();
    expect(emptySave().exploration.locations).toEqual({});
  });
});
