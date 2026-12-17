import { readFileSync } from 'node:fs';
import type { OutfitId } from './types';
import { describe, expect, it } from 'vitest';
import { OVERWORLD_MAP, TILE_LAYERS } from '../overworld/config';
import { parseOverworld, reachableTiles, type RawTiledObject } from '../overworld/world';
import { DEFAULT_NPCS, parseNpcObjects, placeAnchoredNpcs } from './npcs';
import { formatMenuItem, moveCursor, outfitMenuItems } from './outfitMenu';
import {
  CHARACTERS,
  CHARACTER_IDS,
  CORE_CHARACTER_IDS,
  getOutfit,
  isCharacterId,
  sheetsOf,
} from './registry';
import { FRAMES_PER_ROW, SHEET_ROWS, animationKey, frameIndex } from './spritesheet';

const publicFile = (url: string): Buffer =>
  readFileSync(new URL('../../../../public/' + url, import.meta.url));

/** Width/height from a PNG's IHDR chunk. */
function pngSize(url: string): { width: number; height: number } {
  const png = publicFile(url);
  expect(png.subarray(1, 4).toString('ascii')).toBe('PNG');
  return { width: png.readUInt32BE(16), height: png.readUInt32BE(20) };
}

describe('spritesheet layout', () => {
  it('maps rows down/left/right/up and four columns', () => {
    expect(SHEET_ROWS).toEqual(['down', 'left', 'right', 'up']);
    expect(frameIndex('down', 0)).toBe(0);
    expect(frameIndex('left', 1)).toBe(5);
    expect(frameIndex('up', 3)).toBe(15);
    expect(() => frameIndex('down', FRAMES_PER_ROW)).toThrow(RangeError);
    expect(animationKey('char-babi', 'walk', 'up')).toBe('char-babi:walk:up');
  });
});

describe('character registry', () => {
  it('has the whole cast', () => {
    expect([...CORE_CHARACTER_IDS].sort()).toEqual([
      'babi',
      'belly',
      'gi',
      'luis',
      'siena',
      'sirius',
      'sorveteiro',
      'tocheco',
      'vic',
      'vinheiro',
      'virgilio',
    ]);
    // The tavern's patrons (and Annie, a friend there), the restaurant's and the library's
    // casts load only in their scenes.
    const lazy = CHARACTER_IDS.filter((id) => !CORE_CHARACTER_IDS.includes(id));
    expect(
      lazy.every(
        (id) => (/^(uba|peru|lib|theatre)_/.test(id) || id === 'annie') && CHARACTERS[id].lazy,
      ),
    ).toBe(true);
    expect(lazy).toContain('annie');
    expect(lazy.filter((id) => id.startsWith('uba_'))).toHaveLength(10); // eight students, the bartender, Lestat
    expect(lazy.filter((id) => id.startsWith('peru_'))).toHaveLength(6);
    expect(lazy.filter((id) => id.startsWith('lib_'))).toHaveLength(5);
    // The Théâtre des Vampires: Claudia, Madeleine, Santiago, Armand (Lestat is the UBA's).
    expect(lazy.filter((id) => id.startsWith('theatre_'))).toHaveLength(4);
    expect(isCharacterId('luis')).toBe(true);
    expect(isCharacterId('finn')).toBe(false);
  });

  it.each(CHARACTER_IDS)(
    '%s: every sheet exists with a 4x4 grid of the declared frame size',
    (id) => {
      const c = CHARACTERS[id];
      for (const sheet of sheetsOf(c)) {
        expect(pngSize(sheet.url), sheet.url).toEqual({
          width: c.frameWidth * FRAMES_PER_ROW,
          height: c.frameHeight * SHEET_ROWS.length,
        });
      }
    },
  );

  it.each(CHARACTER_IDS)('%s: the body sits inside the frame, at the feet', (id) => {
    const { body, frameWidth, frameHeight, footY } = CHARACTERS[id];
    expect(body.offsetX + body.width).toBeLessThanOrEqual(frameWidth);
    expect(body.offsetY + body.height).toBe(footY);
    expect(footY).toBeLessThanOrEqual(frameHeight);
  });

  it.each(CHARACTER_IDS)('%s: animations only use existing columns', (id) => {
    for (const timing of Object.values(CHARACTERS[id].animations)) {
      expect(timing.frameRate).toBeGreaterThan(0);
      for (const col of timing.frames) expect(col).toBeLessThan(FRAMES_PER_ROW);
    }
  });

  it('gives Luis his outfits; the russian one is the vampire with cap and sunglasses', () => {
    const luis = CHARACTERS.luis;
    expect(luis.outfits.filter((o) => !o.hidden).map((o) => o.id)).toEqual([
      'finn',
      'russian',
      'louis',
    ]);
    // Louis de Pointe du Lac (the theatre's reward): a vampire look, no accessories, no bonuses.
    const louis = getOutfit(luis, 'louis');
    expect(louis.traits.vampire).toBe(true);
    expect(louis.accessories).toEqual([]);
    expect(getOutfit(luis, 'shower').hidden).toBe(true);
    const russian = getOutfit(luis, 'russian');
    expect(russian.traits.vampire).toBe(true);
    expect(russian.accessories.map((a) => a.id)).toEqual(['cap', 'sunglasses']);
    expect(getOutfit(CHARACTERS.babi, 'default').accessories.map((a) => a.id)).toEqual(['crown']);
  });
});

describe('outfit menu', () => {
  const luis = CHARACTERS.luis;

  it('lists outfits, the accessories of the current outfit, then Fechar', () => {
    const items = outfitMenuItems(luis, {
      outfit: 'russian',
      isAccessoryVisible: (id) => id === 'cap',
      unlocked: ['finn', 'russian'],
    });
    expect(items.map((i) => formatMenuItem(i, false).trim())).toEqual([
      'Aventureiro',
      'Vampiro russo ♥',
      'Boné: sim',
      'Óculos escuros: não',
      'Fechar',
    ]);
    expect(formatMenuItem(items[0]!, true)).toBe('> Aventureiro');
  });

  it('hides accessories that the current outfit does not have', () => {
    const items = outfitMenuItems(luis, {
      outfit: 'finn',
      isAccessoryVisible: () => true,
      unlocked: ['finn', 'russian'],
    });
    expect(items.map((i) => i.kind)).toEqual(['outfit', 'outfit', 'close']);
  });

  it('lists only the unlocked outfits (and always the one he wears)', () => {
    const labels = (outfit: OutfitId, unlocked: string[]) =>
      outfitMenuItems(luis, { outfit, isAccessoryVisible: () => false, unlocked })
        .filter((i) => i.kind === 'outfit')
        .map((i) => formatMenuItem(i, false).replace(' ♥', '').trim());
    expect(labels('finn', ['finn', 'russian'])).toEqual(['Aventureiro', 'Vampiro russo']);
    expect(labels('finn', ['finn', 'russian', 'louis'])).toEqual([
      'Aventureiro',
      'Vampiro russo',
      'Louis de Pointe du Lac',
    ]);
    expect(labels('louis', ['finn'])).toEqual(['Aventureiro', 'Louis de Pointe du Lac']);
  });

  it('wraps the cursor', () => {
    expect(moveCursor(0, -1, 3)).toBe(2);
    expect(moveCursor(2, 1, 3)).toBe(0);
    expect(moveCursor(0, 1, 0)).toBe(0);
  });
});

describe('npc placement', () => {
  it('reads npc objects from Tiled and skips invalid ones', () => {
    const objects: RawTiledObject[] = [
      {
        type: 'npc',
        x: 10,
        y: 20,
        properties: [
          { name: 'characterId', type: 'string', value: 'sirius' },
          { name: 'facing', type: 'string', value: 'left' },
          { name: 'behavior', type: 'string', value: 'wander' },
          { name: 'wanderRadius', type: 'int', value: 24 },
        ],
      },
      {
        type: 'npc',
        x: 0,
        y: 0,
        properties: [{ name: 'characterId', type: 'string', value: 'nobody' }],
      },
      {
        type: 'sign',
        x: 0,
        y: 0,
        properties: [{ name: 'characterId', type: 'string', value: 'babi' }],
      },
    ] as RawTiledObject[];
    expect(parseNpcObjects(objects)).toEqual([
      {
        characterId: 'sirius',
        x: 10,
        y: 20,
        facing: 'left',
        behavior: 'wander',
        wanderRadius: 24,
        visitOnly: false,
      },
    ]);
  });

  it('moves an NPC off a blocked tile and never onto the spawn tile', () => {
    const spawns = [{ id: 'home', x: 40, y: 40, facing: 'down' as const, isDefault: true }];
    const npc = { ...DEFAULT_NPCS[0]!, nearSpawn: 'home', dx: 16, dy: 0 };
    const [placed] = placeAnchoredNpcs([npc], spawns, (tx, ty) => tx === 3 && ty === 2);
    expect(placed).toBeDefined();
    const tile = { tx: Math.floor(placed!.x / 16), ty: Math.floor(placed!.y / 16) };
    expect(tile).not.toEqual({ tx: 3, ty: 2 });
    expect(tile).not.toEqual({ tx: 2, ty: 2 });
  });

  it('puts every default NPC on a walkable tile of the real map, reachable from its spawn', () => {
    const map = JSON.parse(publicFile(OVERWORLD_MAP.url).toString('utf8')) as {
      width: number;
      height: number;
      tilewidth: number;
      layers: { name: string; type: string; data?: number[]; objects?: RawTiledObject[] }[];
    };
    const collisions = map.layers.find((l) => l.name === TILE_LAYERS.collisions)?.data ?? [];
    const solid = collisions.map((gid) => gid !== 0);
    const isSolid = (tx: number, ty: number): boolean =>
      tx < 0 || ty < 0 || tx >= map.width || ty >= map.height || solid[ty * map.width + tx]!;
    const world = parseOverworld(
      Object.fromEntries(
        map.layers.filter((l) => l.type === 'objectgroup').map((l) => [l.name, l.objects ?? []]),
      ),
    );

    const placed = placeAnchoredNpcs(DEFAULT_NPCS, world.spawns, isSolid, map.tilewidth);
    expect(placed.map((p) => p.characterId)).toEqual(DEFAULT_NPCS.map((n) => n.characterId));
    const tiles = new Set<string>();
    placed.forEach((p, i) => {
      const tx = Math.floor(p.x / map.tilewidth);
      const ty = Math.floor(p.y / map.tilewidth);
      expect(isSolid(tx, ty), p.characterId).toBe(false);
      tiles.add(`${tx},${ty}`);
      const spawn = world.spawns.find((s) => s.id === DEFAULT_NPCS[i]!.nearSpawn)!;
      const reachable = reachableTiles(solid, map.width, map.height, {
        tx: Math.floor(spawn.x / map.tilewidth),
        ty: Math.floor(spawn.y / map.tilewidth),
      });
      expect(reachable.has(ty * map.width + tx), p.characterId).toBe(true);
    });
    expect(tiles.size).toBe(placed.length);
  });
});
