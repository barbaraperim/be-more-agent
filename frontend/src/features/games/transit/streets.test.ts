import { readFileSync } from 'node:fs';
import { afterEach, describe, expect, it } from 'vitest';
import { STATIONS } from './content';
import { mapLines, platformPoint, wayBetween } from './mapLines';
import { octiPath, type Pt } from './network';
import type { LineSave } from './save';
import { setStreetGrid, streetGridFromTiled, streetPath, type StreetGrid } from './streets';
import { stretchTiles } from './journey';

/** BMO Transit's ways along the real town's streets (streets.ts) against the overworld map. */

const PUBLIC = '../../../../public/';
const json: unknown = JSON.parse(
  readFileSync(new URL(PUBLIC + 'assets/games/tilemaps/overworld.json', import.meta.url), 'utf8'),
);
const grid = streetGridFromTiled(json) as StreetGrid;
const TILE = 16;
const cell = (x: number, y: number) =>
  grid.cells[Math.floor(y / TILE) * grid.width + Math.floor(x / TILE)];

/** Every tile a straight horizontal/vertical piece a→b crosses (pixel points). */
function tilesAlong(a: Pt, b: Pt): number[] {
  const out: number[] = [];
  const n = Math.max(1, Math.ceil(Math.hypot(b.x - a.x, b.y - a.y) / 4));
  for (let i = 0; i <= n; i++)
    out.push(cell(a.x + ((b.x - a.x) * i) / n, a.y + ((b.y - a.y) * i) / n) ?? 0);
  return out;
}

const line = (stations: string[]): LineSave =>
  ({
    id: 'l1',
    number: 1,
    name: 'A',
    color: 'coral',
    stations,
    route: 'shuttle',
    trainId: null,
    active: true,
    kind: 'trem',
  }) as unknown as LineSave;

afterEach(() => setStreetGrid(null));

describe('streets', () => {
  it('reads the town from the overworld map', () => {
    expect(grid).not.toBeNull();
    expect(grid.width * grid.height).toBe(grid.cells.length);
    expect(streetGridFromTiled({ width: 2, height: 2, layers: [] })).toBeNull();
  });

  it('joins every pair of stations along the streets, never through a building', () => {
    for (const a of STATIONS) {
      for (const b of STATIONS) {
        if (a.id >= b.id) continue;
        const path = streetPath(platformPoint(a.id), platformPoint(b.id), grid);
        expect(path, `${a.id} → ${b.id}`).not.toBeNull();
        const p = path as Pt[];
        // the ends are the stations' platforms
        expect(p[0]).toEqual(platformPoint(a.id));
        expect(p[p.length - 1]).toEqual(platformPoint(b.id));
        // between them, only straight pieces over open tiles; off the street only on the
        // way out of a station and in to the next (stations sit beside the streets)
        const kinds: number[] = [];
        for (let i = 1; i + 2 < p.length; i++) {
          const s = p[i] as Pt;
          const t = p[i + 1] as Pt;
          expect(s.x === t.x || s.y === t.y, `${a.id} → ${b.id} ${JSON.stringify(p)}`).toBe(true);
          for (const c of tilesAlong(s, t)) {
            expect(c, `${a.id} → ${b.id} crosses a wall`).not.toBe(0);
            kinds.push(c ?? 0);
          }
        }
        const first = kinds.indexOf(1);
        const last = kinds.lastIndexOf(1);
        expect(first, `${a.id} → ${b.id} never on a street`).toBeGreaterThanOrEqual(0);
        const gaps = kinds.slice(first, last + 1).filter((c) => c !== 1).length;
        expect(gaps, `${a.id} → ${b.id} leaves the streets midway`).toBeLessThanOrEqual(8);
      }
    }
    // every pair of stations, searched on the whole town: slow when the suite runs in parallel
  }, 30_000);

  it('falls back to the octilinear path until the town is known', () => {
    const p = platformPoint('luis_apartment');
    const q = platformPoint('villa_borghese');
    expect(wayBetween(p, q)).toEqual(octiPath(p, q));
    setStreetGrid(grid);
    expect(wayBetween(p, q).length).toBeGreaterThan(3);
  });

  it('the trem lines on the map and the journey follow the streets', () => {
    const before = mapLines([line(['luis_apartment', 'villa_borghese'])])[0]?.stretches[0];
    const octi = stretchTiles('luis_apartment', 'villa_borghese');
    setStreetGrid(grid);
    const after = mapLines([line(['luis_apartment', 'villa_borghese'])])[0]?.stretches[0];
    expect(before?.length).toBeLessThanOrEqual(3);
    expect(after?.length).toBeGreaterThan(3);
    // the streets are a longer way round than the straight line
    expect(stretchTiles('luis_apartment', 'villa_borghese')).toBeGreaterThan(octi);
  });
});
