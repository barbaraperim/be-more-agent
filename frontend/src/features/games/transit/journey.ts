import { endingStage } from '../ending/ending';
import type { SaveData } from '../state/save';
import {
  JOURNEY,
  KM_PER_TILE,
  TRANSIT_CHATTER,
  TRANSIT_EVENTS,
  type InteriorId,
  type LineKind,
  type SceneryId,
  type TransitChatter,
  type TransitEventDefinition,
} from './content';
import {
  interiorOf,
  lineColorHex,
  operatingLines,
  reserveSpec,
  specOf,
  stationById,
  stationName,
  trainById,
  type TrainSpec,
} from './model';
import { daylightAt, isNightAt, type Daylight } from '../core/daylight';
import { platformPoint, wayBetween } from './mapLines';
import { at, findRoute, octiPath, type Route } from './network';
import { streetGrid } from './streets';

/** A point in overworld tiles. */
export interface TilePt {
  x: number;
  y: number;
}

/**
 * A journey, planned before it starts (pure; the scene only plays it): the legs with their
 * line and train, the stops to announce, how long it lasts, what the window shows and,
 * sometimes, one little event. Recording it afterwards updates the statistics once.
 */

export interface JourneyLeg {
  lineId: string;
  lineNumber: number;
  lineName: string;
  color: number;
  /** The player's train id, or null for the reserve train. */
  trainId: string | null;
  train: TrainSpec;
  stations: string[];
  km: number;
  /** Under the town (metro) or over it (trem): how the view from outside draws it. */
  kind: LineKind;
  /** The leg's path over the overworld, in tiles (the same octilinear shape as Minha Rede). */
  path: TilePt[];
}

export interface JourneyStop {
  station: string;
  name: string;
  /** Changing to this leg here (index into legs), or null. */
  transferTo: number | null;
}

export interface JourneyPlan {
  from: string;
  to: string;
  legs: JourneyLeg[];
  /** Every station after the first, in order, with the transfers marked. */
  stops: JourneyStop[];
  durationMs: number;
  /**
   * When the train reaches each stop (ms from the start, same order as `stops`): longer
   * stretches take longer. Both views (inside and outside) follow it.
   */
  stopTimes: number[];
  /** Length of each stretch in tiles (same order as `stops`). */
  stretches: number[];
  km: number;
  scenery: SceneryId;
  night: boolean;
  /** Daylight outside the window (the device's clock): day, sunset or night. */
  light: 'day' | 'sunset' | 'night';
  rain: boolean;
  interior: InteriorId;
  event: TransitEventDefinition | null;
  /** A short remark on a journey without an event (most journeys have neither). */
  chatter: TransitChatter | null;
}

export type Rng = () => number;

const cellOf = (id: string) => {
  const s = stationById(id);
  return { x: s?.x ?? 0, y: s?.y ?? 0 };
};

export function routeBetween(d: Readonly<SaveData>, from: string, to: string): Route | null {
  return findRoute(operatingLines(d), from, to);
}

export interface EventContext {
  /** Babi is travelling with Luís right now (she sits across from him instead). */
  babiWithLuis: boolean;
}

/** Events allowed on this journey (once-only ones never repeat). */
export function eligibleEvents(d: Readonly<SaveData>, ctx: EventContext): TransitEventDefinition[] {
  return TRANSIT_EVENTS.filter((e) => {
    if (e.once && (d.transit.eventsSeen[e.id] ?? 0) > 0) return false;
    switch (e.when) {
      case 'babi_free':
        // Babi as a passenger: only after the story's end, and not while she is with Luís.
        return !ctx.babiWithLuis && endingStage(d) === 'postgame';
      case 'postgame':
        return endingStage(d) === 'postgame';
      case 'theatre_known':
        return d.exploration.locations.theatre_vampires !== undefined;
      default:
        return true;
    }
  });
}

export function pickEvent(
  d: Readonly<SaveData>,
  ctx: EventContext,
  rng: Rng,
): TransitEventDefinition | null {
  if (rng() >= JOURNEY.eventChance) return null;
  const list = eligibleEvents(d, ctx);
  const total = list.reduce((n, e) => n + e.weight, 0);
  if (total <= 0) return null;
  let r = rng() * total;
  for (const e of list) {
    r -= e.weight;
    if (r < 0) return e;
  }
  return list[list.length - 1] ?? null;
}

/** The last remark heard in this session (not saved: a cooldown, not a record). */
export interface ChatterMemory {
  lastId: string | null;
  lastTrip: number;
}
const sessionChatter: ChatterMemory = { lastId: null, lastTrip: -Infinity };

const chatterKey = (id: string) => `fala_${id}`;

/**
 * Maybe one short remark, for a journey that has no event: a low chance, never on the
 * journey right after another remark (`chatterCooldownTrips`), never the same one twice in a
 * row, once-only ones never again. It depends on the legs (metro or trem), Babi travelling
 * along, the stations passed and whether this is the first journey ever.
 */
export function pickChatter(
  d: Readonly<SaveData>,
  ctx: { kinds: ReadonlySet<LineKind>; babiWithLuis: boolean; stopsPassed: number },
  rng: Rng,
  memory: ChatterMemory = sessionChatter,
): TransitChatter | null {
  const t = d.transit;
  if (t.trips - memory.lastTrip <= JOURNEY.chatterCooldownTrips) return null;
  if (rng() >= JOURNEY.chatterChance) return null;
  const list = TRANSIT_CHATTER.filter(
    (c) =>
      c.id !== memory.lastId &&
      !(c.once && (t.eventsSeen[chatterKey(c.id)] ?? 0) > 0) &&
      (!c.kind || ctx.kinds.has(c.kind)) &&
      (!c.withBabi || ctx.babiWithLuis) &&
      (!c.passesStations || ctx.stopsPassed > 0) &&
      (!c.firstTrip || t.trips === 0),
  );
  if (list.length === 0) return null;
  return list[Math.min(list.length - 1, Math.floor(rng() * list.length))] ?? null;
}

/** When a remark is said: halfway between the two stops around the middle of the journey,
 * so a station announcement does not cover it. */
export function chatterTime(plan: Pick<JourneyPlan, 'durationMs' | 'stopTimes'>): number {
  const mid = plan.durationMs * 0.5;
  let prev = 0;
  for (const t of plan.stopTimes) {
    if (t >= mid) return Math.round((prev + t) / 2);
    prev = t;
  }
  return Math.round(mid);
}

export function isNight(now: Date): boolean {
  return isNightAt(now);
}

export function lightAt(now: Date): JourneyPlan['light'] {
  return daylightAt(now);
}

/** The octilinear path through some stations, in tiles (consecutive pieces joined once). */
export function pathThrough(stations: readonly string[]): TilePt[] {
  const out: TilePt[] = [];
  for (let i = 0; i + 1 < stations.length; i++) {
    const piece = octiPath(cellOf(at(stations, i)), cellOf(at(stations, i + 1)));
    out.push(...(out.length ? piece.slice(1) : piece));
  }
  if (out.length === 0 && stations[0]) out.push(cellOf(stations[0]));
  return out;
}

/**
 * Length of the stretch a→b in tiles: along the streets when the town is known (the way the
 * view from outside shows), else the octilinear shape of Minha Rede.
 */
export function stretchTiles(a: string, b: string): number {
  if (!streetGrid()) return pathLength(octiPath(cellOf(a), cellOf(b)));
  return pathLength(wayBetween(platformPoint(a), platformPoint(b))) / 16;
}

function legTiles(stations: readonly string[]): number {
  let n = 0;
  for (let i = 0; i + 1 < stations.length; i++)
    n += stretchTiles(at(stations, i), at(stations, i + 1));
  return n;
}

export function pathLength(points: readonly TilePt[]): number {
  let n = 0;
  for (let i = 1; i < points.length; i++) {
    const a = at(points, i - 1);
    const b = at(points, i);
    n += Math.hypot(b.x - a.x, b.y - a.y);
  }
  return n;
}

/**
 * The journey's clock: each stretch lasts `msPerStop` or `msPerTile` per tile, whichever is
 * longer, plus a little per transfer; the whole is kept within min/max by scaling.
 */
export function timing(
  stretches: readonly number[],
  legs: number,
): { durationMs: number; stopTimes: number[] } {
  const transfer = 600;
  const raw = stretches.map((len) => Math.max(JOURNEY.msPerStop, len * JOURNEY.msPerTile));
  const total = raw.reduce((n, v) => n + v, 0) + Math.max(0, legs - 1) * transfer;
  const durationMs = Math.round(Math.min(JOURNEY.maxMs, Math.max(JOURNEY.minMs, total)));
  const k = total > 0 ? durationMs / total : 1;
  const stopTimes: number[] = [];
  let t = 0;
  raw.forEach((v, i) => {
    t += v * k;
    stopTimes.push(Math.round(i === raw.length - 1 ? durationMs : t));
  });
  return { durationMs, stopTimes };
}

/**
 * Where the train is along its way at `elapsed` ms: the stretch index (into `stops`) and how
 * far along that stretch (0 at the station before, 1 at the station). It eases out of each
 * station, eases into the next and waits there for the stretch's last `JOURNEY.dwell`.
 */
export function progressAt(
  plan: Pick<JourneyPlan, 'stopTimes'>,
  elapsed: number,
): { stretch: number; t: number; speed: number } {
  const times = plan.stopTimes;
  if (times.length === 0) return { stretch: 0, t: 1, speed: 0 };
  let i = 0;
  while (i < times.length - 1 && elapsed >= at(times, i)) i++;
  const start = i === 0 ? 0 : at(times, i - 1);
  const end = at(times, i);
  const u = Math.min(1, Math.max(0, (elapsed - start) / Math.max(1, end - start)));
  const move = Math.min(1, u / (1 - JOURNEY.dwell));
  const t = move * move * (3 - 2 * move);
  const speed = move >= 1 ? 0 : 6 * move * (1 - move);
  return { stretch: i, t, speed: Math.min(1, speed / 1.5) };
}

/** When the train pulls into stop `i` (before waiting there): the moment to announce it. */
export function arrivalTime(plan: Pick<JourneyPlan, 'stopTimes'>, i: number): number {
  const end = plan.stopTimes[i] ?? 0;
  const start = i === 0 ? 0 : (plan.stopTimes[i - 1] ?? 0);
  return start + (end - start) * (1 - JOURNEY.dwell);
}

export function planJourney(
  d: Readonly<SaveData>,
  from: string,
  to: string,
  options: {
    now: Date;
    rng: Rng;
    babiWithLuis?: boolean;
    chatterMemory?: ChatterMemory;
    /** The light chosen in BMO's menu (default: the clock's). */
    light?: Daylight;
  },
): JourneyPlan | null {
  const route = routeBetween(d, from, to);
  if (!route || route.legs.length === 0) return null;
  const lines = operatingLines(d);
  const legs: JourneyLeg[] = route.legs.flatMap((leg) => {
    const line = lines.find((l) => l.id === leg.lineId);
    if (!line) return [];
    const own = trainById(d, line.trainId);
    const train: TrainSpec = own ? specOf(own) : reserveSpec();
    return {
      lineId: line.id,
      lineNumber: line.number,
      lineName: line.name,
      color: lineColorHex(line.color),
      trainId: own?.id ?? null,
      train,
      stations: [...leg.stations],
      km: Math.round(legTiles(leg.stations) * KM_PER_TILE * 10) / 10,
      kind: line.kind,
      path: pathThrough(leg.stations),
    };
  });
  const first = legs[0];
  if (!first) return null;
  const stops: JourneyStop[] = [];
  legs.forEach((leg, i) => {
    leg.stations.slice(1).forEach((station, j) => {
      const isLast = j === leg.stations.length - 2;
      stops.push({
        station,
        name: stationName(station),
        transferTo: isLast && i + 1 < legs.length ? i + 1 : null,
      });
    });
  });
  const stretches = legs.flatMap((leg) =>
    leg.stations.slice(1).map((s, i) => stretchTiles(at(leg.stations, i), s)),
  );
  const { durationMs, stopTimes } = timing(stretches, legs.length);
  const event = pickEvent(d, { babiWithLuis: options.babiWithLuis ?? false }, options.rng);
  const chatter = event
    ? null
    : pickChatter(
        d,
        {
          kinds: new Set(legs.map((l) => l.kind)),
          babiWithLuis: options.babiWithLuis ?? false,
          stopsPassed: Math.max(0, stops.length - 1),
        },
        options.rng,
        options.chatterMemory,
      );
  const rain = event?.visual === 'rain' || options.rng() < JOURNEY.rainChance;
  return {
    from,
    to,
    legs,
    stops,
    durationMs,
    stopTimes,
    stretches,
    km: Math.round(legs.reduce((n, l) => n + l.km, 0) * 10) / 10,
    scenery: stationById(to)?.scenery ?? 'city',
    night: (options.light ?? lightAt(options.now)) === 'night',
    light: options.light ?? lightAt(options.now),
    rain,
    interior: interiorOf(first.train),
    event,
    chatter,
  };
}

/**
 * The journey happened (arrived, or skipped: it still counts): statistics, the event seen,
 * and the collectible it left, if any. Called once per journey.
 */
export function recordJourney(
  d: SaveData,
  plan: JourneyPlan,
  memory: ChatterMemory = sessionChatter,
): void {
  const t = d.transit;
  t.trips += 1;
  t.distance = Math.round((t.distance + plan.km) * 10) / 10;
  for (const leg of plan.legs) {
    const train = leg.trainId ? t.trains.find((x) => x.id === leg.trainId) : undefined;
    if (!train) continue;
    train.trips += 1;
    train.distance = Math.round((train.distance + leg.km) * 10) / 10;
  }
  if (plan.event) {
    t.eventsSeen[plan.event.id] = (t.eventsSeen[plan.event.id] ?? 0) + 1;
    const reward = plan.event.reward;
    if (reward && !t.found.includes(reward)) t.found.push(reward);
  }
  if (plan.chatter) {
    memory.lastId = plan.chatter.id;
    memory.lastTrip = t.trips;
    if (plan.chatter.once) {
      const key = chatterKey(plan.chatter.id);
      t.eventsSeen[key] = (t.eventsSeen[key] ?? 0) + 1;
    }
  }
}
