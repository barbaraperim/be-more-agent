import { describe, expect, it } from 'vitest';
import { MAP_TRAIN, mapKey, mapLines, platformPoint } from './mapLines';
import { activate } from '../cartography/model';
import { emptySave, parseSave, SaveStore, type SaveData } from '../state/save';
import { completeEvent } from '../state/actions';
import { anomalyEvent } from '../anomalies/content';
import {
  CARS,
  DECORATIONS,
  EFFECTS,
  HORNS,
  MAX_LINES,
  PALETTES,
  STATIONS,
  TRAIN_MODELS,
  TRANSIT_CHATTER,
  TRANSIT_EVENTS,
  type LineKind,
} from './content';
import {
  allParts,
  assignTrain,
  availableStations,
  cars,
  createLine,
  createTrain,
  defaultSpec,
  deleteLine,
  deleteTrain,
  entranceKind,
  entranceOf,
  duplicateTrain,
  interiorOf,
  introDue,
  lineOfTrain,
  markPartsAnnounced,
  markStationsSeen,
  newParts,
  newStations,
  nextLineNumber,
  operatingLines,
  railwayAnomalyDue,
  placeOf,
  stationName,
  unlockHint,
  unlockTransit,
  updateLine,
  validateLine,
  type LineDraft,
} from './model';
import {
  buildTrack,
  facing,
  findRoute,
  octiPath,
  offsetPath,
  pointAt,
  reachableFrom,
  schedule,
  sharedOffsets,
  stationInDirection,
  trainAt,
  trainProgress,
  transferStations,
} from './network';
import {
  arrivalTime,
  chatterTime,
  eligibleEvents,
  pickChatter,
  planJourney,
  progressAt,
  recordJourney,
  timing,
  type Rng,
} from './journey';
import { JOURNEY as JOURNEY_TIMING, STATIONS as STATION_LIST } from './content';
import { emptyTransit, parseTransit } from './save';

const now = new Date('2026-12-19T15:00:00');
const at = '2026-12-19T12:00:00.000Z';
const store = (initial: SaveData = emptySave()) => new SaveStore(null, 'test', () => now, initial);
const reload = (d: SaveData) => parseSave(JSON.parse(JSON.stringify(d)));
const fixed = (...values: number[]): Rng => {
  let i = 0;
  return () => values[i++ % values.length]!;
};

function withPlaces(...ids: string[]): SaveData {
  const d = emptySave();
  ids.forEach((id, i) => (d.exploration.locations[id] = { at, order: i + 1, revealed: true }));
  return d;
}

const ALL_PUBLIC = [
  'luis_apartment',
  'babi_apartment',
  'villa_borghese',
  'peruvian_restaurant',
  'bar_uba',
  'unesp',
  'unesp_library',
];

const draft = (stations: string[], extra: Partial<LineDraft> = {}): LineDraft => ({
  name: 'Linha Teste',
  color: 'vermelho',
  stations,
  route: 'shuttle',
  trainId: null,
  ...extra,
});

describe('save section', () => {
  it('older saves get an empty BMO Transit (no migration)', () => {
    const old = JSON.parse(JSON.stringify(emptySave())) as Record<string, unknown>;
    delete old.transit;
    const d = parseSave(old);
    expect(d.transit).toEqual(emptyTransit());
  });

  it('round-trips lines, trains and statistics through a reload', () => {
    const d = withPlaces(...ALL_PUBLIC);
    unlockTransit(d);
    const t = createTrain(d, defaultSpec('metro', 'Cometa'))!;
    const l = createLine(d, draft(['luis_apartment', 'bar_uba', 'unesp'], { trainId: t }))!;
    const back = reload(d);
    expect(back.transit.unlocked).toBe(true);
    expect(back.transit.trains[0]!.name).toBe('Cometa');
    expect(back.transit.lines[0]).toMatchObject({ id: l, trainId: t, number: 1, active: true });
  });

  it('repairs broken data: dangling trains, repeated numbers, a train on two lines', () => {
    const parsed = parseTransit({
      unlocked: true,
      trains: [{ id: 't1', name: 'A', model: 'nope', cars: ['passenger', 'nope'] }],
      lines: [
        { id: 'l1', number: 1, name: 'X', color: 'azul', stations: ['a_b', 'c_d'], trainId: 't1' },
        { id: 'l2', number: 1, name: 'Y', color: '???', stations: ['a_b', 'c_d'], trainId: 't1' },
        {
          id: 'l3',
          number: 3,
          name: 'Z',
          color: 'azul',
          stations: ['a_b'],
          trainId: 'ghost',
          route: 'loop',
        },
      ],
      eventsSeen: { chuva: 2, 'NOT AN ID': 1 },
    });
    expect(parsed.trains[0]!.model).toBe('classic');
    expect(parsed.trains[0]!.cars).toEqual(['passenger']);
    expect(parsed.lines.map((l) => l.number)).toEqual([1, 2, 3]);
    expect(parsed.lines.map((l) => l.trainId)).toEqual(['t1', null, null]);
    expect(parsed.lines[1]!.color).toBe('vermelho');
    expect(parsed.lines[2]!.route).toBe('shuttle');
    expect(parsed.eventsSeen).toEqual({ chuva: 2 });
  });

  it('survives a SaveStore update (the store re-parses every change)', () => {
    const s = store(withPlaces(...ALL_PUBLIC));
    s.update((d) => {
      unlockTransit(d);
      createLine(d, draft(['luis_apartment', 'babi_apartment']));
    });
    expect(s.data.transit.lines).toHaveLength(1);
  });
});

describe('stations', () => {
  it('only discovered fast-travel places become stations; the dungeon never does', () => {
    const d = withPlaces('luis_apartment', 'unesp', 'unesp_library_dungeon');
    expect(availableStations(d).map((s) => s.id)).toEqual(['luis_apartment', 'unesp']);
    expect(STATIONS.some((s) => s.id === 'unesp_library_dungeon')).toBe(false);
  });

  it('the secret theatre appears only once found', () => {
    expect(
      availableStations(withPlaces(...ALL_PUBLIC)).some((s) => s.id === 'theatre_vampires'),
    ).toBe(false);
    const d = withPlaces(...ALL_PUBLIC, 'theatre_vampires');
    expect(availableStations(d).some((s) => s.id === 'theatre_vampires')).toBe(true);
  });

  it('every station is a real place, with a unique cell on the grid', () => {
    const cells = new Set(STATIONS.map((s) => `${s.x},${s.y}`));
    expect(cells.size).toBe(STATIONS.length);
    // the Villa has two, each with its own name
    expect(placeOf('villa_borghese_norte')).toBe('villa_borghese');
    expect(stationName('villa_borghese_norte')).toBe('Villa Borghese Norte');
    expect(stationName('villa_borghese')).toBe('Villa Borghese Sul');
    expect(stationName('bar_uba')).not.toBe('bar_uba');
  });

  it('new stations are flagged until shown', () => {
    const d = withPlaces('luis_apartment', 'bar_uba');
    unlockTransit(d);
    expect(newStations(d)).toEqual([]);
    d.exploration.locations.unesp = { at, order: 3, revealed: true };
    expect(newStations(d)).toEqual(['unesp']);
    expect(markStationsSeen(d)).toBe(true);
    expect(newStations(d)).toEqual([]);
  });
});

describe('unlocking', () => {
  it('BMO introduces it once the Cartografia exists and three stations are known', () => {
    const d = withPlaces('luis_apartment');
    expect(introDue(d)).toBe(false);
    activate(d);
    expect(introDue(d)).toBe(false);
    d.exploration.locations.babi_apartment = { at, order: 2, revealed: true };
    expect(introDue(d)).toBe(false);
    d.exploration.locations.villa_borghese = { at, order: 3, revealed: true };
    expect(introDue(d)).toBe(true);
    unlockTransit(d);
    expect(introDue(d)).toBe(false);
  });
});

describe('lines', () => {
  const base = () => {
    const d = withPlaces(...ALL_PUBLIC);
    unlockTransit(d);
    return d;
  };

  it('validates the route', () => {
    const d = base();
    expect(validateLine(d, draft(['luis_apartment']))).toBe('too_few');
    expect(validateLine(d, draft(['luis_apartment', 'luis_apartment']))).toBe('repeated');
    expect(validateLine(d, draft(['luis_apartment', 'theatre_vampires']))).toBe('unknown_station');
    expect(validateLine(d, draft(['luis_apartment', 'unesp'], { route: 'loop' }))).toBe(
      'loop_too_small',
    );
    expect(validateLine(d, draft(['luis_apartment', 'unesp', 'bar_uba'], { route: 'loop' }))).toBe(
      null,
    );
  });

  it('creates, edits, deactivates and removes lines; numbers are reused', () => {
    const d = base();
    const a = createLine(d, draft(['luis_apartment', 'bar_uba']))!;
    const b = createLine(d, draft(['bar_uba', 'unesp']))!;
    expect(d.transit.lines.map((l) => l.number)).toEqual([1, 2]);
    expect(updateLine(d, a, { name: 'Linha Aurora', color: 'rosa' })).toBe(true);
    expect(updateLine(d, a, { stations: ['luis_apartment'] })).toBe(false); // refused, unchanged
    expect(d.transit.lines[0]!.stations).toEqual(['luis_apartment', 'bar_uba']);
    expect(
      updateLine(d, a, {
        stations: ['bar_uba', 'luis_apartment', 'babi_apartment'],
        route: 'loop_both',
      }),
    ).toBe(true);
    expect(updateLine(d, b, { active: false })).toBe(true);
    expect(operatingLines(d).map((l) => l.id)).toEqual([a]);
    expect(deleteLine(d, a)).toBe(true);
    expect(nextLineNumber(d)).toBe(1);
  });

  it('never more than the limit', () => {
    const d = base();
    for (let i = 0; i < MAX_LINES + 2; i++) createLine(d, draft(['luis_apartment', 'bar_uba']));
    expect(d.transit.lines).toHaveLength(MAX_LINES);
  });

  it('a line whose place disappears keeps its data but runs on what is left', () => {
    const d = base();
    createLine(d, draft(['luis_apartment', 'bar_uba', 'unesp']));
    delete d.exploration.locations.unesp;
    expect(operatingLines(d)[0]!.stations).toEqual(['luis_apartment', 'bar_uba']);
    expect(d.transit.lines[0]!.stations).toHaveLength(3);
  });
});

describe('trains', () => {
  it('builds, duplicates, assigns (one line per train) and deletes', () => {
    const d = withPlaces(...ALL_PUBLIC);
    unlockTransit(d);
    const t = createTrain(d, { ...defaultSpec('bullet'), name: '  Cometa   Azul  ' })!;
    expect(d.transit.trains[0]!.name).toBe('Cometa Azul');
    const copy = duplicateTrain(d, t)!;
    expect(d.transit.trains.find((x) => x.id === copy)!.trips).toBe(0);
    const l1 = createLine(d, draft(['luis_apartment', 'bar_uba'], { trainId: t }))!;
    const l2 = createLine(d, draft(['bar_uba', 'unesp']))!;
    assignTrain(d, l2, t);
    expect(lineOfTrain(d, t)!.id).toBe(l2);
    expect(d.transit.lines.find((l) => l.id === l1)!.trainId).toBe(null);
    deleteTrain(d, t);
    expect(d.transit.lines.every((l) => l.trainId === null)).toBe(true);
  });

  it('a special carriage becomes the journey interior', () => {
    expect(interiorOf(defaultSpec('classic'))).toBe('wood');
    expect(interiorOf({ ...defaultSpec('metro'), cars: ['metro_car', 'library'] })).toBe('library');
  });

  it('unknown parts are dropped', () => {
    const d = emptySave();
    const id = createTrain(d, {
      ...defaultSpec(),
      cars: ['passenger', 'x', 'cats'],
      horn: 'nope',
    })!;
    const t = d.transit.trains.find((x) => x.id === id)!;
    expect(t.cars).toEqual(['passenger', 'cats']);
    expect(t.horn).toBe('piui');
  });
});

describe('collectibles', () => {
  it('ids are unique per kind and every reward of an event exists', () => {
    for (const list of [TRAIN_MODELS, CARS, PALETTES, DECORATIONS, EFFECTS, HORNS]) {
      const ids = list.map((x) => x.id);
      expect(new Set(ids).size).toBe(ids.length);
    }
    for (const e of TRANSIT_EVENTS.filter((x) => x.reward)) {
      const found = allParts().find((p) => p.id === e.reward && p.unlock.kind === 'found');
      expect(found, e.id).toBeDefined();
    }
  });

  it('unlock from ordinary progress and are announced once', () => {
    const d = withPlaces('luis_apartment', 'bar_uba');
    unlockTransit(d);
    expect(cars(d).some((c) => c.id === 'library')).toBe(false);
    d.exploration.locations.unesp_library = { at, order: 3, revealed: true };
    expect(cars(d).some((c) => c.id === 'library')).toBe(true);
    const fresh = newParts(d);
    expect(fresh.some((p) => p.id === 'library')).toBe(true);
    markPartsAnnounced(d, fresh);
    expect(newParts(d)).toEqual([]);
  });

  it('hints never name a secret place', () => {
    const d = emptySave();
    expect(unlockHint(d, { kind: 'location', id: 'theatre_vampires' })).not.toContain('Théâtre');
    expect(unlockHint(d, { kind: 'trips', n: 3 })).toContain('3 viagens');
  });
});

describe('routing', () => {
  const lines = [
    { id: 'a', stations: ['s1', 's2', 's3'], route: 'shuttle' as const },
    { id: 'b', stations: ['s3', 's4', 's5'], route: 'shuttle' as const },
    { id: 'c', stations: ['s5', 's6'], route: 'shuttle' as const },
  ];

  it('finds a route with transfers and lists its legs', () => {
    const r = findRoute(lines, 's1', 's6')!;
    expect(r.legs.map((l) => l.lineId)).toEqual(['a', 'b', 'c']);
    expect(r.legs[1]!.stations).toEqual(['s3', 's4', 's5']);
    expect(r.transfers).toBe(2);
    expect(r.stops).toBe(5);
  });

  it('prefers fewer transfers over fewer stops', () => {
    const r = findRoute(
      [
        ...lines,
        {
          id: 'long',
          stations: ['s1', 'x1', 'x2', 'x3', 'x4', 'x5', 's6'],
          route: 'shuttle' as const,
        },
      ],
      's1',
      's6',
    )!;
    expect(r.legs.map((l) => l.lineId)).toEqual(['long']);
  });

  it('rides both ways, except a one-way loop', () => {
    expect(findRoute(lines, 's3', 's1')!.stops).toBe(2);
    const loop = [{ id: 'o', stations: ['a', 'b', 'c', 'd'], route: 'loop' as const }];
    expect(findRoute(loop, 'b', 'a')!.legs[0]!.stations).toEqual(['b', 'c', 'd', 'a']);
    const both = [{ id: 'o', stations: ['a', 'b', 'c', 'd'], route: 'loop_both' as const }];
    expect(findRoute(both, 'b', 'a')!.legs[0]!.stations).toEqual(['b', 'a']);
    expect(findRoute(both, 'a', 'd')!.legs[0]!.stations).toEqual(['a', 'd']);
  });

  it('no route when disconnected, or to the same station', () => {
    expect(findRoute(lines, 's1', 'nowhere')).toBe(null);
    expect(findRoute(lines, 's1', 's1')).toBe(null);
    expect(findRoute([], 's1', 's2')).toBe(null);
    expect([...reachableFrom(lines.slice(0, 1), 's1')].sort()).toEqual(['s2', 's3']);
  });

  it('marks transfer stations', () => {
    expect([...transferStations(lines)].sort()).toEqual(['s3', 's5']);
  });
});

describe('geometry and simulation', () => {
  it('metro paths use straight and 45° pieces only', () => {
    const path = octiPath({ x: 0, y: 0 }, { x: 5, y: 2 });
    expect(path).toEqual([
      { x: 0, y: 0 },
      { x: 3, y: 0 },
      { x: 5, y: 2 },
    ]);
    expect(octiPath({ x: 0, y: 0 }, { x: 3, y: 3 })).toHaveLength(2);
  });

  it('shared stretches get distinct offsets, in a stable direction', () => {
    const offs = sharedOffsets(
      [
        { id: 'a', stations: ['p', 'q'], route: 'shuttle' },
        { id: 'b', stations: ['q', 'p'], route: 'shuttle' },
      ],
      4,
    );
    expect(offs.get('a|p|q')).toBe(-2);
    expect(offs.get('b|p|q')).toBe(2);
    const off = offsetPath(
      [
        { x: 0, y: 0 },
        { x: 10, y: 0 },
      ],
      2,
    );
    expect(off[0]!.y).toBeCloseTo(2);
  });

  it('a shuttle train pauses at stations and comes back', () => {
    const track = buildTrack([
      [
        { x: 0, y: 0 },
        { x: 100, y: 0 },
      ],
    ]);
    const moves = schedule(track, 'shuttle', 0.1, 500);
    expect(moves).toHaveLength(2);
    expect(trainAt(track, moves, 100, 500)).toMatchObject({ x: 0, stopped: true });
    expect(trainAt(track, moves, 1000, 500).x).toBeCloseTo(50);
    expect(trainAt(track, moves, 1600, 500)).toMatchObject({ x: 100, stopped: true });
    expect(trainAt(track, moves, 1500 + 1000, 500).x).toBeCloseTo(50);
    expect(pointAt(track, 9999).x).toBe(100);
  });

  it('a loop keeps going in one direction', () => {
    const track = buildTrack([
      [
        { x: 0, y: 0 },
        { x: 10, y: 0 },
      ],
      [
        { x: 10, y: 0 },
        { x: 10, y: 10 },
      ],
      [
        { x: 10, y: 10 },
        { x: 0, y: 0 },
      ],
    ]);
    expect(track.stops).toHaveLength(4);
    expect(schedule(track, 'loop', 1, 0)).toHaveLength(3);
    expect(schedule(track, 'loop_both', 1, 0)).toHaveLength(6);
  });

  it('the D-pad reaches every station', () => {
    const pts = STATIONS.map((s) => ({ id: s.id, x: s.x, y: s.y }));
    for (const from of pts) {
      const reached = new Set<string>([from.id]);
      const queue = [from.id];
      while (queue.length) {
        const id = queue.shift()!;
        for (const dir of ['up', 'down', 'left', 'right'] as const) {
          const n = stationInDirection(pts, id, dir);
          if (n && !reached.has(n.id)) {
            reached.add(n.id);
            queue.push(n.id);
          }
        }
      }
      expect(reached.size, from.id).toBe(pts.length);
    }
  });
});

describe('journeys', () => {
  const network = () => {
    const d = withPlaces(...ALL_PUBLIC);
    activate(d);
    unlockTransit(d);
    const t = createTrain(d, {
      ...defaultSpec('classic', 'Piuí'),
      cars: ['passenger', 'restaurant'],
    })!;
    createLine(d, draft(['luis_apartment', 'bar_uba', 'babi_apartment'], { trainId: t }));
    createLine(d, draft(['babi_apartment', 'villa_borghese']));
    return { d, t };
  };

  it('plans legs, transfers, duration, scenery and the interior', () => {
    const { d } = network();
    const plan = planJourney(d, 'luis_apartment', 'villa_borghese', { now, rng: fixed(0.99) })!;
    expect(plan.legs).toHaveLength(2);
    expect(plan.legs[1]!.trainId).toBe(null); // reserve train
    expect(plan.stops.map((s) => s.station)).toEqual([
      'bar_uba',
      'babi_apartment',
      'villa_borghese',
    ]);
    expect(plan.stops[1]!.transferTo).toBe(1);
    expect(plan.scenery).toBe('europe');
    expect(plan.interior).toBe('restaurant');
    expect(plan.event).toBe(null);
    expect(plan.night).toBe(false);
    expect(plan.light).toBe('day');
    // the light chosen in BMO's menu wins over the clock
    const chosen = planJourney(d, 'luis_apartment', 'villa_borghese', {
      now,
      rng: fixed(0.99),
      light: 'night',
    })!;
    expect([chosen.light, chosen.night]).toEqual(['night', true]);
    // two stretches and a transfer, at a calm pace (slower than it used to be)
    expect(plan.durationMs).toBeGreaterThanOrEqual(JOURNEY_TIMING.minMs);
    expect(plan.durationMs).toBeGreaterThan(2 * JOURNEY_TIMING.msPerStop);
    expect(plan.durationMs).toBeLessThanOrEqual(JOURNEY_TIMING.maxMs);
  });

  it('no plan without a connection (or over an inactive line)', () => {
    const { d } = network();
    expect(planJourney(d, 'luis_apartment', 'unesp', { now, rng: fixed(0.9) })).toBe(null);
    updateLine(d, d.transit.lines[1]!.id, { active: false });
    expect(planJourney(d, 'luis_apartment', 'villa_borghese', { now, rng: fixed(0.9) })).toBe(null);
  });

  it('recording updates statistics once and keeps a found collectible', () => {
    const { d, t } = network();
    const plan = planJourney(d, 'luis_apartment', 'babi_apartment', { now, rng: fixed(0.99) })!;
    plan.event = TRANSIT_EVENTS.find((e) => e.id === 'passageiro_misterioso')!;
    recordJourney(d, plan);
    const train = d.transit.trains.find((x) => x.id === t)!;
    expect(d.transit.trips).toBe(1);
    expect(train.trips).toBe(1);
    expect(train.distance).toBeGreaterThan(0);
    expect(d.transit.found).toContain('sparkles');
    expect(
      eligibleEvents(d, { babiWithLuis: false }).some((e) => e.id === 'passageiro_misterioso'),
    ).toBe(false);
  });

  it('a remark is rare, follows the context, cools down and never repeats in a row', () => {
    const { d } = network();
    const memory = { lastId: null as string | null, lastTrip: -Infinity };
    const metro = { kinds: new Set<LineKind>(['metro']), babiWithLuis: false, stopsPassed: 0 };
    // most journeys stay quiet
    expect(pickChatter(d, metro, fixed(0.5), memory)).toBe(null);
    // the first journey ever: the line the player drew, or the metro under Bauru
    const first = pickChatter(d, metro, fixed(0), memory)!;
    expect(['linha_desenhada', 'metro_bauru']).toContain(first.id);
    // Babi's lines only with her; the trem line only on a trem
    d.transit.trips = 5;
    const ids = (ctx: typeof metro) =>
      new Set(
        [0, 0.2, 0.4, 0.6, 0.8, 0.99].map((r) => {
          let n = 0;
          return pickChatter(d, ctx, () => (n++ === 0 ? 0 : r), {
            lastId: null,
            lastTrip: -Infinity,
          })?.id;
        }),
      );
    expect(ids(metro)).toEqual(new Set(['metro_bauru']));
    expect(ids({ kinds: new Set(['trem']), babiWithLuis: true, stopsPassed: 2 })).toEqual(
      new Set(['trem_pernas', 'babi_nada', 'babi_mesmo_lugar']),
    );
    // cooldown: not on the next journeys; then never the same one twice in a row
    memory.lastId = 'metro_bauru';
    memory.lastTrip = 4;
    expect(pickChatter(d, metro, fixed(0), memory)).toBe(null); // trip 5: too soon
    d.transit.trips = 7;
    expect(pickChatter(d, metro, fixed(0), memory)).toBe(null); // only option = the last one
  });

  it('a once-only remark is recorded and never comes back; skipped journeys too', () => {
    const { d } = network();
    const memory = { lastId: null as string | null, lastTrip: -Infinity };
    const plan = planJourney(d, 'luis_apartment', 'babi_apartment', {
      now,
      rng: fixed(0.99),
      chatterMemory: memory,
    })!;
    plan.chatter = TRANSIT_CHATTER.find((c) => c.id === 'linha_desenhada')!;
    recordJourney(d, plan, memory); // skipped or not, recorded once
    expect(memory).toEqual({ lastId: 'linha_desenhada', lastTrip: 1 });
    expect(d.transit.eventsSeen.fala_linha_desenhada).toBe(1);
    d.transit.trips = 0; // even if it looked like a first journey again
    expect(
      pickChatter(d, { kinds: new Set(), babiWithLuis: false, stopsPassed: 0 }, fixed(0), {
        lastId: null,
        lastTrip: -Infinity,
      }),
    ).toBe(null);
  });

  it('a journey with an event has no remark, and the remark avoids announcements', () => {
    const { d } = network();
    const plan = planJourney(d, 'luis_apartment', 'villa_borghese', {
      now,
      rng: fixed(0),
      chatterMemory: { lastId: null, lastTrip: -Infinity },
    })!;
    expect(plan.event).not.toBe(null);
    expect(plan.chatter).toBe(null);
    expect(chatterTime({ durationMs: 30_000, stopTimes: [10_000, 20_000, 30_000] })).toBe(15_000);
    expect(chatterTime({ durationMs: 10_000, stopTimes: [10_000] })).toBe(5000);
  });

  it('Babi is a passenger only after the story, and never while she is with Luís', () => {
    const { d } = network();
    expect(eligibleEvents(d, { babiWithLuis: false }).some((e) => e.id === 'babi_passageira')).toBe(
      false,
    );
  });
});

describe('railway anomaly', () => {
  it('only during the Anomalias Cartográficas, with a line, once', () => {
    const d = withPlaces(...ALL_PUBLIC);
    activate(d);
    unlockTransit(d);
    createLine(d, draft(['luis_apartment', 'bar_uba']));
    expect(railwayAnomalyDue(d, now.getTime())).toBe(false);
    completeEvent(d, anomalyEvent('descricao'), '2026-12-01T00:00:00.000Z');
    expect(railwayAnomalyDue(d, now.getTime())).toBe(true);
    d.transit.anomalySeen = true;
    expect(railwayAnomalyDue(d, now.getTime())).toBe(false);
  });
});

describe('metro or trem, and the view from outside', () => {
  const base = () => {
    const d = withPlaces(...ALL_PUBLIC);
    activate(d);
    unlockTransit(d);
    return d;
  };

  it('every line is a metro unless built as a trem, and the kind can change later', () => {
    const d = base();
    const metro = createLine(d, draft(['luis_apartment', 'bar_uba']))!;
    const trem = createLine(d, { ...draft(['babi_apartment', 'villa_borghese']), kind: 'trem' })!;
    const kinds = () => d.transit.lines.map((l) => l.kind);
    expect(kinds()).toEqual(['metro', 'trem']);
    expect(updateLine(d, metro, { kind: 'trem' })).toBe(true);
    expect(updateLine(d, trem, { kind: 'metro' })).toBe(true);
    expect(kinds()).toEqual(['trem', 'metro']);
    expect(reload(d).transit.lines.map((l) => l.kind)).toEqual(['trem', 'metro']);
  });

  it('older saves load their lines as metro, and the journey view as inside', () => {
    const t = parseTransit({
      lines: [{ id: 'l1', number: 1, name: 'A', stations: ['a', 'b'] }],
      journeyView: 'nonsense',
    });
    expect(t.lines[0]?.kind).toBe('metro');
    expect(t.journeyView).toBe('inside');
    expect(emptyTransit().journeyView).toBe('inside');
    // the view from above is gone: it opens on the street, the nearest thing to it
    expect(parseTransit({ journeyView: 'outside' }).journeyView).toBe('street');
    expect(parseTransit({ journeyView: 'street' }).journeyView).toBe('street');
    expect(
      parseTransit({ lines: [{ id: 'l1', stations: ['a', 'b'], kind: 'trem' }] }).lines[0]?.kind,
    ).toBe('trem');
  });

  it('each leg carries its kind and its path over the map, from station to station', () => {
    const d = base();
    createLine(d, draft(['luis_apartment', 'bar_uba', 'babi_apartment']));
    createLine(d, { ...draft(['babi_apartment', 'villa_borghese']), kind: 'trem' });
    const plan = planJourney(d, 'luis_apartment', 'villa_borghese', { now, rng: fixed(0.99) })!;
    expect(plan.legs.map((l) => l.kind)).toEqual(['metro', 'trem']);
    const pos = (id: string) => {
      const s = STATION_LIST.find((x) => x.id === id)!;
      return { x: s.x, y: s.y };
    };
    for (const leg of plan.legs) {
      expect(leg.path[0]).toEqual(pos(leg.stations[0]!));
      expect(leg.path[leg.path.length - 1]).toEqual(pos(leg.stations[leg.stations.length - 1]!));
      // octilinear: every piece is straight or at 45°
      for (let i = 1; i < leg.path.length; i++) {
        const dx = Math.abs(leg.path[i]!.x - leg.path[i - 1]!.x);
        const dy = Math.abs(leg.path[i]!.y - leg.path[i - 1]!.y);
        expect(dx === 0 || dy === 0 || Math.abs(dx - dy) < 1e-9).toBe(true);
      }
    }
    expect(plan.stretches).toHaveLength(plan.stops.length);
  });

  it('times each stop by its stretch: longer ones take longer, all within the limits', () => {
    const d = base();
    createLine(d, draft(['luis_apartment', 'peruvian_restaurant', 'unesp']));
    const plan = planJourney(d, 'luis_apartment', 'unesp', { now, rng: fixed(0.99) })!;
    expect(plan.stopTimes).toHaveLength(2);
    expect(plan.stopTimes[1]).toBe(plan.durationMs);
    expect(plan.durationMs).toBeGreaterThanOrEqual(JOURNEY_TIMING.minMs);
    expect(plan.durationMs).toBeLessThanOrEqual(JOURNEY_TIMING.maxMs);
    const first = plan.stopTimes[0]!;
    const second = plan.stopTimes[1]! - first;
    // Up Club → Peruano is short; Peruano → UNESP crosses the whole town.
    expect(plan.stretches[1]!).toBeGreaterThan(plan.stretches[0]!);
    expect(second).toBeGreaterThan(first);
  });

  it('keeps the clock within its limits by scaling, and never goes backwards', () => {
    const short = timing([1], 1);
    expect(short.durationMs).toBe(JOURNEY_TIMING.minMs);
    const long = timing([400, 400, 400], 3);
    expect(long.durationMs).toBe(JOURNEY_TIMING.maxMs);
    expect(long.stopTimes[2]).toBe(JOURNEY_TIMING.maxMs);
    for (const t of [short, long])
      t.stopTimes.forEach((v, i) => expect(v).toBeGreaterThanOrEqual(t.stopTimes[i - 1] ?? 0));
  });

  it('eases out of a station, arrives before the stop time and waits there', () => {
    const plan = { stopTimes: [4000, 10000] };
    expect(progressAt(plan, 0)).toMatchObject({ stretch: 0, t: 0 });
    const arrive = arrivalTime(plan, 0);
    expect(arrive).toBeLessThan(4000);
    expect(progressAt(plan, arrive).t).toBeCloseTo(1);
    expect(progressAt(plan, 3900)).toMatchObject({ stretch: 0, t: 1, speed: 0 });
    expect(progressAt(plan, 4000).stretch).toBe(1);
    expect(progressAt(plan, 7000).speed).toBeGreaterThan(0);
    expect(progressAt(plan, 99999)).toMatchObject({ stretch: 1, t: 1 });
    // the middle of a stretch moves faster than its start
    expect(progressAt(plan, 1800).speed).toBeGreaterThan(progressAt(plan, 100).speed);
  });
});

describe('trem lines on the outside map', () => {
  const base = () => {
    const d = withPlaces(...ALL_PUBLIC);
    activate(d);
    unlockTransit(d);
    return d;
  };

  it('only active trem lines show; metro lines run under the town', () => {
    const d = base();
    createLine(d, draft(['luis_apartment', 'bar_uba']));
    const trem = createLine(d, { ...draft(['babi_apartment', 'villa_borghese']), kind: 'trem' })!;
    expect(mapLines(d.transit.lines).map((m) => m.line.id)).toEqual([trem]);
    updateLine(d, trem, { active: false });
    expect(mapLines(d.transit.lines)).toEqual([]);
  });

  it('each stretch starts and ends at its stations, right above their entrances', () => {
    const d = base();
    createLine(d, { ...draft(['babi_apartment', 'villa_borghese', 'bar_uba']), kind: 'trem' });
    const [m] = mapLines(d.transit.lines);
    expect(m?.stretches).toHaveLength(2);
    expect(m?.stretches[0]?.[0]).toEqual(platformPoint('babi_apartment'));
    expect(m?.stretches[1]?.at(-1)).toEqual(platformPoint('bar_uba'));
    expect(m?.track.stops).toHaveLength(3);
    // the platform is over the top of the stairs: centred on them, just above the 3×2 block
    for (const s of STATIONS) {
      const e = entranceOf(s.id)!;
      const p = platformPoint(s.id);
      expect(p.x, s.id).toBe(e.tile.x * 16 + 32);
      expect(p.y, s.id).toBeLessThan(e.tile.y * 16 + 8);
      expect(p.y, s.id).toBeGreaterThan(e.tile.y * 16 - 16);
    }
  });

  it('the entrance follows the lines: stairs down (metro), up (trem), or both marks', () => {
    const d = base();
    expect(entranceKind(d, 'villa_borghese')).toBe('metro');
    const trem = createLine(d, { ...draft(['babi_apartment', 'villa_borghese']), kind: 'trem' })!;
    expect(entranceKind(d, 'villa_borghese')).toBe('trem');
    expect(entranceKind(d, 'bar_uba')).toBe('metro');
    createLine(d, draft(['villa_borghese', 'bar_uba']));
    expect(entranceKind(d, 'villa_borghese')).toBe('both');
    expect(entranceKind(d, 'babi_apartment')).toBe('trem');
    updateLine(d, trem, { active: false });
    expect(entranceKind(d, 'villa_borghese')).toBe('metro');
    expect(entranceKind(d, 'babi_apartment')).toBe('metro');
  });

  it('two trem lines on the same stretch run side by side', () => {
    const d = base();
    createLine(d, { ...draft(['babi_apartment', 'villa_borghese']), kind: 'trem' });
    createLine(d, { ...draft(['villa_borghese', 'babi_apartment']), kind: 'trem', color: 'azul' });
    const [a, b] = mapLines(d.transit.lines);
    const pa = a!.stretches[0]![0]!;
    const pb = b!.stretches[0]!.at(-1)!;
    expect(Math.hypot(pa.x - pb.x, pa.y - pb.y)).toBeGreaterThan(5);
  });

  it('the key changes only when what the map shows changes', () => {
    const d = base();
    const k0 = mapKey(d);
    const metro = createLine(d, draft(['luis_apartment', 'bar_uba']))!;
    expect(mapKey(d)).toBe(k0);
    updateLine(d, metro, { kind: 'trem' });
    expect(mapKey(d)).not.toBe(k0);
  });

  it('a train on the map waits at a station, then goes on; a shuttle comes back', () => {
    const track = buildTrack([
      [
        { x: 0, y: 0 },
        { x: 900, y: 0 },
      ],
    ]);
    const moves = schedule(track, 'shuttle', MAP_TRAIN.speed, MAP_TRAIN.dwell);
    expect(trainProgress(moves, 10, MAP_TRAIN.dwell)).toMatchObject({ dist: 0, stopped: true });
    const there = moves[0]!.ms;
    const half = trainProgress(
      moves,
      MAP_TRAIN.dwell + (there - MAP_TRAIN.dwell) / 2,
      MAP_TRAIN.dwell,
    );
    expect(half.dist).toBeCloseTo(450, 0);
    expect(half.dir).toBe(1);
    const back = trainProgress(moves, there + MAP_TRAIN.dwell + 1, MAP_TRAIN.dwell);
    expect(back.dir).toBe(-1);
    expect(facing(track, 450, -1).angle).toBeCloseTo(Math.PI);
  });
});
