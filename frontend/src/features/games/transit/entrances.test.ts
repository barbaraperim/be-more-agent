import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { emptySave, type SaveData } from '../state/save';
import { CITY, STATION_ENTRANCES, STATIONS } from './content';
import { entranceOf, entrancesIn, isOutdoors, stationClosed } from './model';
import { allLocations } from '../worldmap/locations';

/** The metro entrances in the town (content.ts `STATION_ENTRANCES`) against the real map. */

const PUBLIC = '../../../../public/';
const map = JSON.parse(
  readFileSync(new URL(PUBLIC + 'assets/games/tilemaps/overworld.json', import.meta.url), 'utf8'),
) as {
  width: number;
  height: number;
  layers: {
    name: string;
    type: string;
    data?: number[];
    objects?: { name: string; x: number; y: number; width?: number; height?: number }[];
  }[];
};
const layer = (name: string) => map.layers.find((l) => l.name === name);
const tileAt = (name: string, x: number, y: number) => layer(name)?.data?.[y * map.width + x] ?? 0;
const spawns = layer('Spawns')?.objects ?? [];
const at = '2026-12-19T12:00:00.000Z';

function withPlaces(...ids: string[]): SaveData {
  const d = emptySave();
  ids.forEach((id, i) => (d.exploration.locations[id] = { at, order: i + 1, revealed: true }));
  return d;
}

describe('metro entrances', () => {
  it('one per station, each with a real spawn for the checkpoint', () => {
    for (const s of STATIONS) expect(entranceOf(s.id), s.id).not.toBeNull();
    expect(new Set(STATION_ENTRANCES.map((e) => e.station)).size).toBe(STATION_ENTRANCES.length);
    for (const e of STATION_ENTRANCES) {
      expect(
        spawns.some((sp) => sp.name === e.spawn),
        e.spawn,
      ).toBe(true);
    }
  });

  it('sit on free ground (no wall, building or tree) with room in front to stand', () => {
    for (const e of STATION_ENTRANCES) {
      for (let dy = 0; dy < 3; dy++) {
        for (let dx = 0; dx < 3; dx++) {
          const x = e.tile.x + dx;
          const y = e.tile.y + dy;
          for (const name of ['Collisions', 'Buildings', 'Vegetation', 'Decorations']) {
            expect(tileAt(name, x, y), `${e.station} ${name} ${x},${y}`).toBe(0);
          }
        }
      }
    }
  });

  it('never cover a spawn point (Luís could appear inside the stairs)', () => {
    for (const e of STATION_ENTRANCES) {
      for (const sp of spawns) {
        const tx = Math.floor(sp.x / 16);
        const ty = Math.floor(sp.y / 16);
        const inside = tx >= e.tile.x && tx < e.tile.x + 3 && ty >= e.tile.y && ty < e.tile.y + 2;
        expect(inside, `${e.station} covers ${sp.name}`).toBe(false);
      }
    }
  });

  it('are drawn from the start, but only open with BMO Transit and the place known', () => {
    const d = withPlaces('luis_apartment', 'bar_uba');
    const all = STATION_ENTRANCES.filter((e) => e.station !== 'theatre_vampires').map(
      (e) => e.station,
    );
    // Before BMO Transit exists: every entrance but the secret theatre's, all closed.
    expect(entrancesIn(d, 'overworld').map((e) => e.station)).toEqual(all);
    expect(stationClosed(d, 'luis_apartment')).toBe('no_transit');
    expect(entrancesIn(d, 'uba_taverna')).toEqual([]);
    d.transit.unlocked = true;
    expect(stationClosed(d, 'luis_apartment')).toBeNull();
    expect(stationClosed(d, 'bar_uba')).toBeNull();
    // A place not discovered yet: the entrance is there, the station is not.
    expect(stationClosed(d, 'unesp')).toBe('unknown_place');
    // The Villa's discovery opens both its stations, north and south of the park.
    const v = withPlaces('villa_borghese');
    v.transit.unlocked = true;
    expect(stationClosed(v, 'villa_borghese')).toBeNull();
    expect(stationClosed(v, 'villa_borghese_norte')).toBeNull();
    // The secret theatre stays hidden until found.
    expect(entrancesIn(d, 'overworld').some((e) => e.station === 'theatre_vampires')).toBe(false);
    d.exploration.locations.theatre_vampires = { at, order: 9, revealed: true };
    expect(entrancesIn(d, 'overworld').some((e) => e.station === 'theatre_vampires')).toBe(true);
  });

  it('stations sit where their places are on the town map', () => {
    for (const s of STATIONS) {
      expect(s.x).toBeGreaterThanOrEqual(0);
      expect(s.x).toBeLessThan(CITY.width);
      expect(s.y).toBeGreaterThanOrEqual(0);
      expect(s.y).toBeLessThan(CITY.height);
      // The entrance is a short walk from where fast travel lands (the Villa's gate...): beside
      // the place, so a few steps more for the UBA, whose courtyard is all paving.
      const e = entranceOf(s.id);
      const sp = spawns.find((o) => o.name === e?.spawn);
      if (!e || !sp) continue;
      const d = Math.hypot(e.tile.x + 1.5 - sp.x / 16, e.tile.y + 1 - sp.y / 16);
      expect(d, s.id).toBeLessThan(18);
    }
  });

  it('trains run only on the outside map: boarding there, never inside a place', () => {
    for (const s of STATIONS) {
      // every station's entrance (where Luís boards and arrives) is outdoors
      expect(isOutdoors(entranceOf(s.id)!.scene), s.id).toBe(true);
    }
    const interiors = allLocations().flatMap((l) => l.interiors.map((scene) => ({ scene })));
    expect(interiors.length).toBeGreaterThan(5);
    for (const { scene } of interiors) {
      if (scene === 'overworld') continue;
      expect(isOutdoors(scene), scene).toBe(false);
    }
  });
});
