import { endingStage } from '../ending/ending';
import type { SaveData } from '../state/save';
import {
  JOURNEY,
  KM_PER_TILE,
  TRANSIT_EVENTS,
  type InteriorId,
  type SceneryId,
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
import { findRoute, legLength, type Route } from './network';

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
  km: number;
  scenery: SceneryId;
  night: boolean;
  /** Daylight outside the window (the device's clock): day, sunset or night. */
  light: 'day' | 'sunset' | 'night';
  rain: boolean;
  interior: InteriorId;
  event: TransitEventDefinition | null;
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

export function isNight(now: Date): boolean {
  const h = now.getHours();
  return h >= JOURNEY.nightFrom || h < JOURNEY.nightUntil;
}

export function lightAt(now: Date): JourneyPlan['light'] {
  if (isNight(now)) return 'night';
  return now.getHours() >= JOURNEY.nightFrom - 2 ? 'sunset' : 'day';
}

export function planJourney(
  d: Readonly<SaveData>,
  from: string,
  to: string,
  options: { now: Date; rng: Rng; babiWithLuis?: boolean },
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
      km: Math.round(legLength(leg.stations, cellOf) * KM_PER_TILE * 10) / 10,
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
  const durationMs = Math.min(
    JOURNEY.maxMs,
    Math.max(JOURNEY.minMs, stops.length * JOURNEY.msPerStop + legs.length * 600),
  );
  const event = pickEvent(d, { babiWithLuis: options.babiWithLuis ?? false }, options.rng);
  const rain = event?.visual === 'rain' || options.rng() < JOURNEY.rainChance;
  return {
    from,
    to,
    legs,
    stops,
    durationMs,
    km: Math.round(legs.reduce((n, l) => n + l.km, 0) * 10) / 10,
    scenery: stationById(to)?.scenery ?? 'city',
    night: isNight(options.now),
    light: lightAt(options.now),
    rain,
    interior: interiorOf(first.train),
    event,
  };
}

/**
 * The journey happened (arrived, or skipped: it still counts): statistics, the event seen,
 * and the collectible it left, if any. Called once per journey.
 */
export function recordJourney(d: SaveData, plan: JourneyPlan): void {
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
}
