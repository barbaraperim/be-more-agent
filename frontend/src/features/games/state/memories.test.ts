import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { parseOverworld, type RawTiledObject } from '../overworld/world';
import {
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

  it('the line under a photo fits on one line of the viewer', () => {
    for (const id of revisitableMemories()) {
      const m = MEMORIES[id];
      expect((m.media?.pointOfView ?? m.description).length).toBeLessThanOrEqual(52);
    }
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
});
