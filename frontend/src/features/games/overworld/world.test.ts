import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { DEFAULT_SPAWN_ID, OVERWORLD_MAP, TILE_LAYERS } from './config';
import { DirectionTracker } from './directions';
import {
  LOCATION_IDS,
  containsPoint,
  interactionAt,
  locationAt,
  paginate,
  parseOverworld,
  pickSpawn,
  reachableTiles,
  readLaunchOptions,
  splitDialogue,
  type RawTiledObject,
  type Shape,
} from './world';

// --- the real exported map ------------------------------------------------------------

interface TiledJson {
  width: number;
  height: number;
  tilewidth: number;
  layers: {
    name: string;
    type: string;
    data?: number[];
    objects?: RawTiledObject[];
    properties?: { name: string; value: unknown }[];
  }[];
  tilesets: { name: string; image: string; tilecount: number }[];
}

const mapJson = JSON.parse(
  readFileSync(new URL('../../../../public/' + OVERWORLD_MAP.url, import.meta.url), 'utf8'),
) as TiledJson;
const objectLayers = Object.fromEntries(
  mapJson.layers.filter((l) => l.type === 'objectgroup').map((l) => [l.name, l.objects ?? []]),
);
const world = parseOverworld(objectLayers);
const T = mapJson.tilewidth;

function tilesOf(shape: Shape): number[] {
  if (shape.kind !== 'rect') throw new Error('expected a rect');
  const out: number[] = [];
  for (let y = Math.floor(shape.y / T); y < Math.ceil((shape.y + shape.height) / T); y++) {
    for (let x = Math.floor(shape.x / T); x < Math.ceil((shape.x + shape.width) / T); x++) {
      out.push(y * mapJson.width + x);
    }
  }
  return out;
}

describe('overworld map', () => {
  it('has the expected layers, in order, with an embedded tileset', () => {
    expect(mapJson.layers.map((l) => l.name)).toEqual([
      'Ground',
      'Terrain',
      'Roads',
      'Vegetation',
      'Buildings',
      'Decorations',
      'AbovePlayer',
      'Collisions',
      'Locations',
      'Interactive',
      'Entrances',
      'Transitions',
      'Spawns',
      'Discovery',
    ]);
    expect(mapJson.tilesets.map((t) => t.name)).toEqual(OVERWORLD_MAP.tilesets.map((t) => t.name));
    const collisions = mapJson.layers.find((l) => l.name === TILE_LAYERS.collisions);
    expect(collisions?.properties).toContainEqual(
      expect.objectContaining({ name: 'collides', value: true }),
    );
  });

  it('defines a location zone and an entrance for each of the six places', () => {
    for (const id of LOCATION_IDS) {
      expect(
        world.locations.map((l) => l.id),
        id,
      ).toContain(id);
      expect(
        world.interactions.filter((i) => i.kind === 'entrance').map((i) => i.locationId),
        id,
      ).toContain(id);
    }
  });

  it('gives every entrance dialogue and a target scene with a matching transition', () => {
    for (const e of world.interactions.filter((i) => i.kind === 'entrance')) {
      expect(e.pages.length, e.id).toBeGreaterThan(0);
      expect(
        world.transitions.some((t) => t.targetScene === e.targetScene),
        e.id,
      ).toBe(true);
    }
  });

  it('opens only the doors whose interiors exist', () => {
    const open = world.transitions.filter((t) => t.enabled).map((t) => t.targetScene);
    expect(open).toEqual([
      'peruvian_restaurant',
      'luis_apartment_interior',
      'babi_apartment_interior',
      'uba_taverna',
      'unesp_library',
    ]);
    const library = world.interactions.find((i) => i.id === 'unesp_library_door');
    expect(library).toMatchObject({ targetScene: 'unesp_library', targetSpawn: 'entrance' });
    const restaurant = world.interactions.find((i) => i.id === 'peruvian_restaurant_door');
    expect(restaurant).toMatchObject({
      targetScene: 'peruvian_restaurant',
      targetSpawn: 'entrance',
    });
    const tavern = world.interactions.find((i) => i.id === 'bar_uba_door');
    expect(tavern).toMatchObject({ targetScene: 'uba_taverna', targetSpawn: 'entrance' });
    const door = world.interactions.find((i) => i.id === 'luis_apartment_door');
    expect(door).toMatchObject({ targetScene: 'luis_apartment_interior', targetSpawn: 'entrance' });
    const babiDoor = world.interactions.find((i) => i.id === 'babi_apartment_door');
    expect(babiDoor).toMatchObject({
      targetScene: 'babi_apartment_interior',
      targetSpawn: 'entrance',
    });
    for (const t of world.transitions.filter((t) => !t.enabled)) {
      expect(t.targetScene, t.name).toMatch(/^interior:/);
    }
  });

  it('has a Goethe statue landmark inside Villa Borghese', () => {
    const goethe = world.interactions.find((i) => i.id === 'goethe_statue');
    expect(goethe?.landmark).toBe(true);
    const park = world.locations.find((l) => l.id === 'villa_borghese')!;
    expect(park.shape.kind).toBe('polygon'); // heart-shaped outline
    const s = goethe!.shape as Extract<Shape, { kind: 'rect' }>;
    expect(containsPoint(park.shape, s.x + s.width / 2, s.y + s.height / 2)).toBe(true);
  });

  it('starts the player near Luís’s apartment, on walkable ground', () => {
    const spawn = pickSpawn(world.spawns, null, DEFAULT_SPAWN_ID)!;
    expect(spawn.id).toBe('luis_apartment');
    expect(locationAt(world.locations, spawn.x, spawn.y)?.id).toBe('luis_apartment');
    const solid = mapJson.layers.find((l) => l.name === TILE_LAYERS.collisions)!.data!;
    expect(solid[Math.floor(spawn.y / T) * mapJson.width + Math.floor(spawn.x / T)]).toBe(0);
  });

  it('can reach every entrance, interactable and spawn on foot from the start', () => {
    const data = mapJson.layers.find((l) => l.name === TILE_LAYERS.collisions)!.data!;
    const solid = data.map((gid) => gid !== 0);
    const spawn = pickSpawn(world.spawns, null, DEFAULT_SPAWN_ID)!;
    const reachable = reachableTiles(solid, mapJson.width, mapJson.height, {
      tx: Math.floor(spawn.x / T),
      ty: Math.floor(spawn.y / T),
    });
    for (const i of world.interactions) {
      expect(
        tilesOf(i.shape).some((t) => reachable.has(t)),
        `${i.kind} ${i.id}`,
      ).toBe(true);
    }
    for (const s of world.spawns) {
      expect(reachable.has(Math.floor(s.y / T) * mapJson.width + Math.floor(s.x / T)), s.id).toBe(
        true,
      );
    }
  });

  it('keeps the relative placement of the hand-drawn layout', () => {
    const c = (id: string) => {
      const loc = world.locations.find((l) => l.id === id)!;
      const pts =
        loc.shape.kind === 'polygon'
          ? loc.shape.points
          : loc.shape.kind === 'point'
            ? [loc.shape]
            : [
                { x: loc.shape.x, y: loc.shape.y },
                { x: loc.shape.x + loc.shape.width, y: loc.shape.y + loc.shape.height },
              ];
      const xs = pts.map((p) => p.x);
      const ys = pts.map((p) => p.y);
      return {
        x: (Math.min(...xs) + Math.max(...xs)) / 2,
        y: (Math.min(...ys) + Math.max(...ys)) / 2,
      };
    };
    const peru = c('peruvian_restaurant');
    const luis = c('luis_apartment');
    const park = c('villa_borghese');
    const babi = c('babi_apartment');
    const bar = c('bar_uba');
    const unesp = c('unesp');
    expect(peru.y).toBeLessThan(luis.y); // restaurant north of Up Club
    expect(luis.x).toBeLessThan(park.x); // Up Club west of the park
    expect(babi.x).toBeGreaterThan(park.x); // Golden Park east
    expect(bar.y).toBeGreaterThan(park.y); // bar south of the park
    expect(unesp.y).toBeGreaterThan(bar.y); // campus south-east
    expect(unesp.x).toBeGreaterThan(bar.x);
  });
});

// --- pure helpers ------------------------------------------------------------------------

describe('zones', () => {
  it('handles rectangles, ellipses and polygons', () => {
    expect(containsPoint({ kind: 'rect', x: 0, y: 0, width: 10, height: 10 }, 9, 9)).toBe(true);
    expect(containsPoint({ kind: 'rect', x: 0, y: 0, width: 10, height: 10 }, 10, 5)).toBe(false);
    const ellipse: Shape = { kind: 'ellipse', x: 0, y: 0, width: 20, height: 10 };
    expect(containsPoint(ellipse, 10, 5)).toBe(true);
    expect(containsPoint(ellipse, 1, 1)).toBe(false);
    const tri: Shape = {
      kind: 'polygon',
      points: [
        { x: 0, y: 0 },
        { x: 10, y: 0 },
        { x: 0, y: 10 },
      ],
    };
    expect(containsPoint(tri, 2, 2)).toBe(true);
    expect(containsPoint(tri, 8, 8)).toBe(false);
  });

  it('finds the interaction in front of the player first', () => {
    const door = {
      id: 'door',
      kind: 'entrance' as const,
      name: 'Door',
      pages: ['hi'],
      landmark: false,
      shape: { kind: 'rect' as const, x: 0, y: 0, width: 16, height: 16 },
    };
    expect(interactionAt([door], { x: 8, y: 26 }, 'up', 12)?.id).toBe('door');
    expect(interactionAt([door], { x: 8, y: 26 }, 'down', 12)).toBeNull();
    expect(interactionAt([door], { x: 8, y: 8 }, 'down', 12)?.id).toBe('door'); // standing on it
  });
});

describe('dialogue', () => {
  it('splits pages on | and drops blanks', () => {
    expect(splitDialogue('Hello| world |')).toEqual(['Hello', 'world']);
    expect(splitDialogue(undefined)).toEqual([]);
  });

  it('groups wrapped lines into pages', () => {
    expect(paginate(['a', 'b', 'c', 'd'], 3)).toEqual(['a\nb\nc', 'd']);
  });
});

describe('spawn & launch options', () => {
  const spawns = [
    { id: 'a', x: 0, y: 0, facing: 'down' as const, isDefault: false },
    { id: 'b', x: 0, y: 0, facing: 'down' as const, isDefault: true },
  ];

  it('prefers the requested spawn, then the configured default, then the flagged one', () => {
    expect(pickSpawn(spawns, 'a', 'b')?.id).toBe('a');
    expect(pickSpawn(spawns, 'nope', 'a')?.id).toBe('a');
    expect(pickSpawn(spawns, null, 'nope')?.id).toBe('b');
  });

  it('reads ?spawn= and ?debug from the URL', () => {
    expect(readLaunchOptions('?spawn=bar_uba&debug=1')).toMatchObject({
      spawn: 'bar_uba',
      debug: true,
    });
    expect(readLaunchOptions('?debug=0')).toMatchObject({ spawn: null, debug: false });
    expect(readLaunchOptions('?debug')).toMatchObject({ spawn: null, debug: true });
    expect(readLaunchOptions('?map=luis_apartment_interior&visit=babi')).toMatchObject({
      map: 'luis_apartment_interior',
      visit: 'babi',
    });
    expect(readLaunchOptions('?map=uba_taverna').impostor).toBeNull();
    expect(readLaunchOptions('?impostor=1&seed=42&role=impostor').impostor).toEqual({
      seed: 42,
      role: 'impostor',
      guests: null,
    });
    expect(readLaunchOptions('?impostor=1&guests=annie,vic,lestat').impostor?.guests).toBe(
      'annie,vic,lestat',
    );
    expect(readLaunchOptions('?impostor=1&seed=x&role=rei').impostor).toEqual({
      seed: null,
      role: null,
      guests: null,
    });
  });
});

describe('DirectionTracker', () => {
  it('moves in the most recently pressed direction (no diagonals)', () => {
    const t = new DirectionTracker();
    t.press('up');
    t.press('right');
    expect(t.current).toBe('right');
    t.release('right');
    expect(t.current).toBe('up');
    t.release('up');
    expect(t.current).toBeNull();
  });

  it('syncs with buttons that were already held', () => {
    const t = new DirectionTracker();
    t.press('left');
    t.sync((d) => d === 'down');
    expect(t.current).toBe('down');
  });
});

describe('reachableTiles', () => {
  it('flood-fills around walls', () => {
    // 3x3 with a wall in the middle column except the bottom
    const solid = [false, true, false, false, true, false, false, false, false];
    const r = reachableTiles(solid, 3, 3, { tx: 0, ty: 0 });
    expect(r.has(2)).toBe(true);
    const sealed = [false, true, false, false, true, false, false, true, false];
    expect(reachableTiles(sealed, 3, 3, { tx: 0, ty: 0 }).has(2)).toBe(false);
  });
});

describe("BMO's menu", () => {
  it('has 12 × 12 icons with known colours, and moves around its grid', async () => {
    const { BMO_ICONS, moveInGrid } = await import('./bmoMenuData');
    for (const rows of Object.values(BMO_ICONS)) {
      expect(rows).toHaveLength(12);
      for (const row of rows) expect(row).toMatch(/^[.OWwyvGgBbRYPCK]{12}$/);
    }
    // 5 items: row 0 = 0 1 2, row 1 = 3 4.
    expect(moveInGrid(0, 'right', 5)).toBe(1);
    expect(moveInGrid(4, 'right', 5)).toBe(0);
    expect(moveInGrid(0, 'left', 5)).toBe(4);
    expect(moveInGrid(2, 'down', 5)).toBe(4);
    expect(moveInGrid(4, 'down', 5)).toBe(1);
    expect(moveInGrid(1, 'up', 5)).toBe(4);
    // 7 or 8 items: four columns, still two rows (three would leave the screen).
    expect(moveInGrid(3, 'down', 8, 4)).toBe(7);
    expect(moveInGrid(2, 'down', 7, 4)).toBe(6);
    expect(moveInGrid(4, 'up', 7, 4)).toBe(0);
  });
});
