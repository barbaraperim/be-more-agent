import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { parseOverworld, type RawTiledObject } from '../overworld/world';
import {
  catMemoryFor,
  MEMORIES,
  memoriesAt,
  memoryProgress,
  memoryProgressLabel,
  photoMemoryFor,
  revisitableMemories,
} from './memories';
import { MEMORY_IDS } from './save';

const overworld = JSON.parse(
  readFileSync('public/assets/games/tilemaps/overworld.json', 'utf8'),
) as { layers: { name: string; objects?: RawTiledObject[] }[] };
const layers = Object.fromEntries(overworld.layers.map((l) => [l.name, l.objects]));

describe('photo memories', () => {
  it('every memory id has a definition and local, owner-supplied media', () => {
    for (const id of MEMORY_IDS) {
      expect(MEMORIES[id]).toBeDefined();
      for (const url of MEMORIES[id].media?.urls ?? []) expect(url).toMatch(/^personal\//);
    }
  });

  it('the title and the line under a photo each fit on one line of the viewer (400 px)', () => {
    const xml = readFileSync('public/assets/games/fonts/bmo-pixel.xml', 'utf8');
    const advance = new Map(
      [...xml.matchAll(/char id="(\d+)"[^>]*xadvance="(-?\d+)"/g)].map((m) => [
        Number(m[1]),
        Number(m[2]),
      ]),
    );
    const width = (s: string) =>
      [...s].reduce((w, ch) => w + (advance.get(ch.codePointAt(0) ?? 0) ?? 6), 0);
    for (const id of revisitableMemories()) {
      const m = MEMORIES[id];
      expect(width(m.title), m.title).toBeLessThanOrEqual(380);
      const line = m.media?.pointOfView ?? m.description;
      expect(width(line), line).toBeLessThanOrEqual(380);
    }
  });

  it("Sirius's memory: the owner's words, in his Catedex profile, opened by playing with him", () => {
    const m = MEMORIES.sirius_para_sempre;
    expect(m.description).toBe(
      'Em memória do gordinho, meu menino, meu sonho, Siricotico, Sirilo, Sirius, te amo para sempre',
    );
    expect(`${m.title}, ${m.media?.pointOfView}`).toBe(m.description);
    expect(m.cats).toEqual(['sirius']);
    const where = { scene: 'babi_apartment_interior', near: null };
    expect(catMemoryFor('sirius', 'play', where, () => false)).toBe('sirius_para_sempre');
    expect(catMemoryFor('sirius', 'play', where, () => true)).toBeNull(); // once
    expect(catMemoryFor('sirius', 'pet', where, () => false)).toBeNull();
    expect(revisitableMemories()).toContain('sirius_para_sempre');
  });

  it('Goethe, the Uba night and the Villa Borghese map can be revisited', () => {
    expect(revisitableMemories()).toEqual(
      expect.arrayContaining(['goethe_monument', 'uba_night', 'villa_borghese_map']),
    );
    expect(memoriesAt('villa_borghese')).toEqual(['goethe_monument', 'villa_borghese_map']);
    expect(memoriesAt('bar_uba')).toEqual(['uba_night']);
  });

  it('each overworld photo memory has its interaction on the map', () => {
    const world = parseOverworld(layers);
    for (const id of ['goethe_statue', 'villa_borghese_map_sign']) {
      const i = world.interactions.find((x) => x.id === id);
      expect(i?.locationId).toBe('villa_borghese');
      expect(photoMemoryFor(id)).not.toBeNull();
      // No leftover "memory will unlock later" placeholder.
      expect(i?.pages.join(' ')).not.toMatch(/later/);
    }
    expect(photoMemoryFor('fontana_cavalli_marini')).toBeNull();
  });
});

describe('memory progress', () => {
  it('counts the found memories over every defined one, ignoring unknown ids', () => {
    const ids = Object.keys(MEMORIES);
    const total = ids.length;
    expect(memoryProgress({})).toEqual({ found: 0, total });
    const found = { [ids[0] ?? '']: {}, [ids[1] ?? '']: {}, gone_memory: {} };
    expect(memoryProgress(found)).toEqual({ found: 2, total });
    expect(memoryProgressLabel(found)).toBe(`2/${total} memórias descobertas`);
  });

  it("Virgílio's memory: petting him (once won over), wherever he is", () => {
    const m = MEMORIES.virgilio_carinho;
    expect(m.media?.pointOfView ?? m.description).toBe(
      'Era tudo que ele queria... e ele saber pedir!',
    );
    expect(m.cats).toEqual(['virgilio']);
    const bed = { scene: 'luis_apartment_interior', near: 'bed' };
    expect(catMemoryFor('virgilio', 'pet', bed, () => false)).toBe('virgilio_carinho');
    expect(catMemoryFor('virgilio', 'pet', { ...bed, near: 'sofa' }, () => false)).toBe(
      'virgilio_carinho',
    );
    expect(catMemoryFor('virgilio', 'pet', { ...bed, near: null }, () => false)).toBe(
      'virgilio_carinho',
    );
    expect(catMemoryFor('virgilio', 'play', bed, () => false)).toBeNull();
    expect(catMemoryFor('virgilio', 'pet', bed, () => true)).toBeNull();
  });

  it("Tocheco's memory: watching him sleep on Luís's bed", () => {
    const m = MEMORIES.tocheco_travesseiros;
    expect(m.media?.pointOfView ?? m.description).toBe('Tochequinhooo, que lindoooo!');
    expect(m.cats).toEqual(['tocheco']);
    const asleep = { scene: 'luis_apartment_interior', near: 'bed', state: 'sleeping' };
    expect(catMemoryFor('tocheco', 'observe', asleep, () => false)).toBe('tocheco_travesseiros');
    expect(
      catMemoryFor('tocheco', 'observe', { ...asleep, state: 'grooming' }, () => false),
    ).toBeNull();
    expect(catMemoryFor('tocheco', 'observe', { ...asleep, near: 'sofa' }, () => false)).toBeNull();
    expect(catMemoryFor('tocheco', 'pet', asleep, () => false)).toBeNull();
  });
});
