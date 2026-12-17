import { existsSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { CHARACTERS, getOutfit, sheetsOf } from '../characters/registry';
import {
  parseOverworld,
  reachableTiles,
  shapeBounds,
  type Interaction,
  type RawTiledObject,
} from '../overworld/world';
import { BMO_ICONS } from '../overworld/bmoMenuData';
import { BABI_COMPANION } from '../companions/definitions';
import {
  ITEM_ICONS,
  LIGHT_KINDS,
  THEATRE_AUDIO,
  THEATRE_CAST_IDS,
  THEATRE_IMAGES,
  THEATRE_LAYERS,
  THEATRE_MAP,
  THEATRE_SHEETS,
  AUDIENCE_CLAP,
} from './assets';
import {
  EVIDENCE,
  EVIDENCE_ORDER,
  PROPS,
  THEATRE_DOOR,
  THEATRE_SCENE,
  THEATRE_SITE,
  TICKET,
} from './content';
import { OVERWORLD_MAP } from '../overworld/config';
import { LANDMARK_ART } from '../worldmap/assets';
import { getLocation, publicLocations } from '../worldmap/locations';
import { ITEM_CATALOG, knownItems } from './items';

const PUBLIC = '../../../../public/';

interface TiledJson {
  width: number;
  height: number;
  tilewidth: number;
  layers: { name: string; type: string; data?: number[]; objects?: RawTiledObject[] }[];
}

const mapJson = JSON.parse(
  readFileSync(new URL(PUBLIC + THEATRE_MAP.url, import.meta.url), 'utf8'),
) as TiledJson;
const objectLayers = Object.fromEntries(
  mapJson.layers.filter((l) => l.type === 'objectgroup').map((l) => [l.name, l.objects ?? []]),
);
const objects = (name: string) => objectLayers[name] ?? [];
const prop = (o: RawTiledObject, name: string) =>
  (o.properties as { name: string; value: unknown }[] | undefined)?.find((p) => p.name === name)
    ?.value;
const world = parseOverworld({
  Locations: objects('Areas'),
  Interactive: objects('Interactive'),
  Transitions: objects('Transitions'),
  Spawns: objects('Spawns'),
});
const T = mapJson.tilewidth;
const W = mapJson.width;
const solid = mapJson.layers.find((l) => l.name === 'Collisions')!.data!.map((g) => g !== 0);
const spawn = world.spawns.find((s) => s.id === 'entrance')!;
const reach = reachableTiles(solid, W, mapJson.height, {
  tx: Math.floor(spawn.x / T),
  ty: Math.floor((spawn.y - 2) / T),
});
/** An interaction can be used if a walkable tile touches its zone. */
const usable = (i: Interaction) => {
  const z = shapeBounds(i.shape);
  for (let ty = Math.floor(z.y / T) - 1; ty <= Math.floor((z.y + z.height - 1) / T) + 1; ty++)
    for (let tx = Math.floor(z.x / T) - 1; tx <= Math.floor((z.x + z.width - 1) / T) + 1; tx++)
      if (reach.has(ty * W + tx)) return true;
  return false;
};
const pointReachable = (p: { x: number; y: number }) =>
  reach.has(Math.floor((p.y - 2) / T) * W + Math.floor(p.x / T));

describe('the theatre map', () => {
  it('has its tile and object layers, and both spawns', () => {
    const names = mapJson.layers.map((l) => l.name);
    for (const layer of ['Floor', 'Walls', 'Furniture', 'Decorations', 'AbovePlayer', 'Collisions'])
      expect(names).toContain(layer);
    for (const layer of ['Areas', 'Interactive', 'Spawns', ...Object.values(THEATRE_LAYERS)])
      expect(names).toContain(layer);
    expect(world.spawns.map((s) => s.id).sort()).toEqual(['entrance', 'stage']);
  });

  it('has the five areas', () => {
    expect(objects('Areas').length).toBeGreaterThanOrEqual(5);
  });

  it('places every piece of evidence where Luís can reach it', () => {
    const spots = world.interactions.filter((i) => i.id === 'theatre_evidence');
    // The letter is Madeleine's to give; everything else is somewhere in the theatre.
    expect(spots.map((s) => s.variant).sort()).toEqual(
      EVIDENCE_ORDER.filter((id) => id !== 'carta_madeleine').sort(),
    );
    for (const s of spots) expect(usable(s), s.variant).toBe(true);
    expect(Object.keys(EVIDENCE).sort()).toEqual([...EVIDENCE_ORDER].sort());
  });

  it('has the mirror, the stage, the doors, and props with lines', () => {
    for (const id of [
      'theatre_mirror',
      'theatre_stage',
      'theatre_emergency',
      'theatre_main_doors',
    ]) {
      const i = world.interactions.find((x) => x.id === id);
      expect(i, id).toBeDefined();
      expect(usable(i!), id).toBe(true);
    }
    for (const p of world.interactions.filter((x) => x.id === 'theatre_prop')) {
      expect(PROPS[p.variant ?? ''], p.variant).toBeDefined();
      expect(usable(p), p.variant).toBe(true);
    }
  });

  it('has the cast on reachable tiles', () => {
    const npcs = objects(THEATRE_LAYERS.npcs);
    expect(npcs.map((o) => o.name).sort()).toEqual([
      'armand',
      'claudia',
      'lestat',
      'madeleine',
      'santiago',
    ]);
    for (const o of npcs) {
      expect(THEATRE_CAST_IDS).toContain(prop(o, 'characterId'));
    }
  });

  it('has every stage mark the trial and the endings use, on the walkable floor', () => {
    const names = objects(THEATRE_LAYERS.stage).map((o) => o.name);
    for (const mark of [
      'trial_luis',
      'trial_claudia',
      'trial_madeleine',
      'trial_santiago',
      'trial_lestat',
      'trial_armand',
      'lestat_close',
      'curtain_centre',
      'escape_door',
      'escape_claudia',
      'escape_madeleine',
      'escape_lestat',
      'exit_doors',
      'exit_lestat',
      'tragedy_lestat',
    ])
      expect(names, mark).toContain(mark);
    for (const name of ['trial_luis', 'escape_door', 'exit_doors']) {
      const o = objects(THEATRE_LAYERS.stage).find((x) => x.name === name)!;
      expect(pointReachable({ x: o.x ?? 0, y: o.y ?? 0 }), name).toBe(true);
    }
  });

  it('has seats for the audience and lights of known kinds', () => {
    expect(objects(THEATRE_LAYERS.audience).length).toBeGreaterThan(20);
    for (const o of objects(THEATRE_LAYERS.lighting))
      expect(LIGHT_KINDS[String(prop(o, 'kind'))], String(prop(o, 'kind'))).toBeDefined();
  });
});

describe('the theatre assets', () => {
  const size = (url: string) => {
    const png = readFileSync(new URL(PUBLIC + url, import.meta.url));
    return { w: png.readUInt32BE(16), h: png.readUInt32BE(20) };
  };

  it('has the cast sheets and Louis', () => {
    for (const id of THEATRE_CAST_IDS) {
      expect(CHARACTERS[id].lazy).toBe(true);
      for (const sheet of sheetsOf(CHARACTERS[id]))
        expect(size(sheet.url)).toEqual({ w: 64, h: 96 });
    }
    const louis = getOutfit(CHARACTERS.luis, 'louis');
    expect(size(louis.sheet.url)).toEqual({ w: 64, h: 96 });
  });

  it('has the icons, images and sounds', () => {
    const icons = size(ITEM_ICONS.url);
    const frames = (icons.w / ITEM_ICONS.frameWidth) * (icons.h / ITEM_ICONS.frameHeight);
    for (const e of Object.values(EVIDENCE)) expect(e.icon).toBeLessThan(frames);
    for (const item of ITEM_CATALOG) expect(item.icon).toBeLessThan(frames);
    const audience = size(THEATRE_SHEETS.audience.url);
    expect(audience.w / THEATRE_SHEETS.audience.frameWidth).toBeGreaterThan(
      Math.max(...AUDIENCE_CLAP),
    );
    for (const image of Object.values(THEATRE_IMAGES)) expect(size(image.url).w).toBeGreaterThan(0);
    for (const sound of Object.values(THEATRE_AUDIO)) {
      const wav = readFileSync(new URL(PUBLIC + sound.url, import.meta.url));
      expect(wav.subarray(0, 4).toString()).toBe('RIFF');
      expect(wav.length, sound.url).toBeLessThan(700_000);
    }
  });
});

describe('around the theatre', () => {
  it("lists the ticket in BMO's Itens, after the Carta", () => {
    expect(knownItems([])).toEqual([]);
    expect(knownItems([TICKET.id, 'carta_desconfianca', 'livro_x']).map((i) => i.id)).toEqual([
      'carta_desconfianca',
      TICKET.id,
    ]);
    expect(BMO_ICONS.items).toHaveLength(12);
  });

  it("lists the library dungeon's items too, each with its own icon", () => {
    const dungeon = [
      'espadinha_folha',
      'livro_verde',
      'livro_vermelho',
      'livro_azul',
      'chave_bronze',
      'chave_arquivo',
      'chave_camara',
    ];
    expect(knownItems(dungeon).map((i) => i.id)).toEqual(dungeon);
    const icons = ITEM_CATALOG.map((i) => i.icon);
    expect(new Set(icons).size).toBe(icons.length);
    for (const item of ITEM_CATALOG) {
      expect(item.name, item.id).not.toBe('');
      expect(item.description, item.id).not.toBe('');
    }
  });

  it('keeps Babi outside the show', () => {
    expect(BABI_COMPANION.policies[THEATRE_SCENE]).toBe('waits_outside');
  });
});

describe('the theatre in the bosque', () => {
  const town = JSON.parse(
    readFileSync(new URL(PUBLIC + OVERWORLD_MAP.url, import.meta.url), 'utf8'),
  ) as TiledJson;
  const W = town.width;
  const T = town.tilewidth;
  const layer = (name: string) => town.layers.find((l) => l.name === name)!;
  const solid = layer('Collisions').data!.map((g) => g !== 0);
  const townWorld = parseOverworld(
    Object.fromEntries(
      town.layers.filter((l) => l.type === 'objectgroup').map((l) => [l.name, l.objects ?? []]),
    ),
  );
  const { tile, width, height } = THEATRE_SITE;
  const tileOf = (x: number, y: number) => Math.floor(y / T) * W + Math.floor(x / T);

  it('stands on a solid site cleared of trees (place_theatre.py)', () => {
    const vegetation = layer('Vegetation').data!;
    for (let y = tile.y; y < tile.y + height; y++) {
      for (let x = tile.x; x < tile.x + width; x++) {
        expect(solid[y * W + x], `${x},${y}`).toBe(true);
        expect(vegetation[y * W + x], `${x},${y}`).toBe(0);
      }
    }
    expect(existsSync(new URL(PUBLIC + THEATRE_SITE.facade.url, import.meta.url))).toBe(true);
  });

  it('has its door, arrival and discovery in front of it, reachable from home', () => {
    const start = townWorld.spawns.find((s) => s.isDefault)!;
    const reach = reachableTiles(solid, W, town.height, {
      tx: Math.floor(start.x / T),
      ty: Math.floor(start.y / T),
    });
    const door = townWorld.interactions.find((i) => i.id === THEATRE_SITE.door)!;
    expect(door).toMatchObject({ kind: 'interactable', locationId: THEATRE_SITE.locationId });
    const b = shapeBounds(door.shape);
    expect(b.y + b.height).toBe((tile.y + height + 1) * T);
    expect(reach.has(tileOf(b.x + b.width / 2, b.y + b.height - 1))).toBe(true);
    const arrival = townWorld.spawns.find((s) => s.id === THEATRE_SITE.locationId)!;
    expect(reach.has(tileOf(arrival.x, arrival.y))).toBe(true);
    const discovery = layer('Discovery').objects!.filter(
      (o) => prop(o, 'locationId') === THEATRE_SITE.locationId,
    );
    expect(discovery).toHaveLength(1);
    expect(THEATRE_DOOR.locked.join(' ')).toContain('Somente com ingresso');
  });

  it('is a secret place of the Mapa de Aventuras, with its own art', () => {
    const place = getLocation(THEATRE_SITE.locationId)!;
    expect(place).toMatchObject({
      secret: true,
      fastTravel: true,
      arrival: { scene: 'overworld', spawn: THEATRE_SITE.locationId },
      interiors: [THEATRE_SCENE],
    });
    expect(LANDMARK_ART).toContain(place.art);
    expect(publicLocations()).not.toContain(place);
  });
});
