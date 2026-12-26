import { at } from './network';
import {
  CARS,
  DECORATIONS,
  EFFECTS,
  HORNS,
  LINE_COLORS,
  LINE_KINDS,
  MAX_CARS,
  MAX_LINES,
  MAX_NAME,
  MAX_STATIONS_PER_LINE,
  MAX_TRAINS,
  PAINTS,
  ROUTE_KINDS,
  TRAIN_MODELS,
  type LineKind,
  type ModelId,
  type RouteKind,
} from './content';

/**
 * BMO Transit's save section (`SaveData.transit`) and its normaliser. Only what the player
 * made and what cannot be derived: lines, trains, statistics, collectibles found on journeys,
 * what was already announced. Stations are derived from the discovered places, and most
 * collectibles from ordinary progress (model.ts), so nothing is stored twice.
 *
 * No imports from the save module (it imports this one): kept cycle-free on purpose.
 */

export interface TrainColors {
  primary: string;
  secondary: string;
  detail: string;
}

/** A train the player built in the Oficina. */
export interface TrainSave {
  id: string;
  name: string;
  model: ModelId;
  colors: TrainColors;
  /** Carriage ids, in order (0..MAX_CARS). */
  cars: string[];
  decoration: string;
  effect: string;
  horn: string;
  /** Journeys it made, and the distance (km, one decimal). */
  trips: number;
  distance: number;
}

/** A line drawn in Minha Rede. */
export interface LineSave {
  id: string;
  /** The number shown on the map ("1", "2"...): unique, kept when others are removed. */
  number: number;
  name: string;
  color: string;
  /** Station ids, in order, no repeats (a loop closes from the last back to the first). */
  stations: string[];
  route: RouteKind;
  /** Under the town or over it (older saves: metro, what every line was). */
  kind: LineKind;
  /** The player's train on this line; null = BMO's reserve train. */
  trainId: string | null;
  active: boolean;
}

export interface TransitSave {
  /** BMO introduced the app (it appears in BMO's menu from then on). */
  unlocked: boolean;
  lines: LineSave[];
  trains: TrainSave[];
  /** Collectibles given by journey events (PartUnlock 'found'). */
  found: string[];
  /** Part ids already announced ("Nova peça na Oficina"), so never twice. */
  announced: string[];
  /** Stations already shown in Minha Rede (new ones get a little "novo"). */
  stationsSeen: string[];
  /** Journey event id → how many times it happened. */
  eventsSeen: Record<string, number>;
  trips: number;
  distance: number;
  /** The railway anomaly was shown (it never plays twice). */
  anomalySeen: boolean;
  /** The journey's view last chosen: inside the carriage, or the street (heads on wheels). */
  journeyView: JourneyView;
}

export type JourneyView = 'inside' | 'street';
export const JOURNEY_VIEWS: readonly JourneyView[] = ['inside', 'street'];

export function emptyTransit(): TransitSave {
  return {
    unlocked: false,
    lines: [],
    trains: [],
    found: [],
    announced: [],
    stationsSeen: [],
    eventsSeen: {},
    trips: 0,
    distance: 0,
    anomalySeen: false,
    journeyView: 'inside',
  };
}

// --- normalisation ------------------------------------------------------------------------------

const ID = /^[a-z0-9_]{1,64}$/;
type Obj = Record<string, unknown>;
const obj = (v: unknown): Obj =>
  v && typeof v === 'object' && !Array.isArray(v) ? (v as Obj) : {};
const ids = (v: unknown): string[] =>
  Array.isArray(v)
    ? [...new Set(v.filter((x): x is string => typeof x === 'string' && ID.test(x)))]
    : [];
const nat = (v: unknown, max = 1e9): number =>
  typeof v === 'number' && Number.isFinite(v) && v > 0 ? Math.min(max, Math.floor(v)) : 0;
const km = (v: unknown): number =>
  typeof v === 'number' && Number.isFinite(v) && v > 0 ? Math.round(Math.min(v, 1e7) * 10) / 10 : 0;
const oneOf = <T extends string>(v: unknown, allowed: readonly T[], fallback: T): T =>
  typeof v === 'string' && (allowed as readonly string[]).includes(v) ? (v as T) : fallback;

/** A player-given name: printable, trimmed, at most MAX_NAME characters. */
export function cleanName(v: unknown, fallback: string): string {
  if (typeof v !== 'string') return fallback;
  const s = [
    ...v
      // eslint-disable-next-line no-control-regex
      .replace(/[\u0000-\u001f\u007f]/g, '')
      .replace(/\s+/g, ' ')
      .trim(),
  ]
    .slice(0, MAX_NAME)
    .join('')
    .trim();
  return s || fallback;
}

const MODEL_IDS = TRAIN_MODELS.map((m) => m.id);
const CAR_IDS = CARS.map((c) => c.id);
const PAINT_IDS = PAINTS.map((p) => p.id);
const COLOR_IDS = LINE_COLORS.map((c) => c.id);
const ROUTE_IDS = ROUTE_KINDS.map((r) => r.id);
const KIND_IDS = LINE_KINDS.map((k) => k.id);

function parseTrain(v: unknown): TrainSave | null {
  const e = obj(v);
  if (typeof e.id !== 'string' || !ID.test(e.id)) return null;
  const model = oneOf(e.model, MODEL_IDS, 'classic');
  const def = TRAIN_MODELS.find((m) => m.id === model) ?? at(TRAIN_MODELS, 0);
  const c = obj(e.colors);
  const cars = Array.isArray(e.cars)
    ? e.cars
        .filter((x): x is string => typeof x === 'string' && CAR_IDS.includes(x))
        .slice(0, MAX_CARS)
    : [def.car];
  return {
    id: e.id,
    name: cleanName(e.name, 'Trem'),
    model,
    colors: {
      primary: oneOf(c.primary, PAINT_IDS, def.colors.primary),
      secondary: oneOf(c.secondary, PAINT_IDS, def.colors.secondary),
      detail: oneOf(c.detail, PAINT_IDS, def.colors.detail),
    },
    cars,
    decoration: oneOf(
      e.decoration,
      DECORATIONS.map((x) => x.id),
      'none',
    ),
    effect: oneOf(
      e.effect,
      EFFECTS.map((x) => x.id),
      model === 'classic' ? 'smoke' : 'none',
    ),
    horn: oneOf(
      e.horn,
      HORNS.map((x) => x.id),
      def.horn,
    ),
    trips: nat(e.trips),
    distance: km(e.distance),
  };
}

function parseLine(v: unknown, trainIds: Set<string>): LineSave | null {
  const e = obj(v);
  if (typeof e.id !== 'string' || !ID.test(e.id)) return null;
  const stations = ids(e.stations).slice(0, MAX_STATIONS_PER_LINE);
  let route = oneOf(e.route, ROUTE_IDS, 'shuttle');
  if (route !== 'shuttle' && stations.length < 3) route = 'shuttle';
  const trainId = typeof e.trainId === 'string' && trainIds.has(e.trainId) ? e.trainId : null;
  return {
    id: e.id,
    number: nat(e.number, 99),
    name: cleanName(e.name, 'Linha'),
    color: oneOf(e.color, COLOR_IDS, at(COLOR_IDS, 0)),
    stations,
    route,
    kind: oneOf(e.kind, KIND_IDS, 'metro'),
    trainId,
    active: e.active !== false,
  };
}

/**
 * Normalises whatever was saved (or nothing: older saves get an empty section, no migration).
 * Invariants it restores: unique ids, unique line numbers, a train on at most one line, no
 * dangling train references, limits respected. Unknown station ids are kept (a place may be
 * registered later); the network simply ignores stations it does not know.
 */
export function parseTransit(raw: unknown): TransitSave {
  const e = obj(raw);
  const trains: TrainSave[] = [];
  for (const t of Array.isArray(e.trains) ? e.trains : []) {
    const parsed = parseTrain(t);
    if (parsed && !trains.some((x) => x.id === parsed.id)) trains.push(parsed);
    if (trains.length >= MAX_TRAINS) break;
  }
  const trainIds = new Set(trains.map((t) => t.id));
  const lines: LineSave[] = [];
  const usedTrains = new Set<string>();
  const usedNumbers = new Set<number>();
  for (const l of Array.isArray(e.lines) ? e.lines : []) {
    const parsed = parseLine(l, trainIds);
    if (!parsed || lines.some((x) => x.id === parsed.id)) continue;
    if (parsed.trainId && usedTrains.has(parsed.trainId)) parsed.trainId = null;
    if (parsed.trainId) usedTrains.add(parsed.trainId);
    if (parsed.number === 0 || usedNumbers.has(parsed.number)) parsed.number = 0;
    else usedNumbers.add(parsed.number);
    lines.push(parsed);
    if (lines.length >= MAX_LINES) break;
  }
  // Missing or repeated numbers get the smallest free one.
  for (const l of lines) {
    if (l.number !== 0) continue;
    let n = 1;
    while (usedNumbers.has(n)) n++;
    l.number = n;
    usedNumbers.add(n);
  }
  const eventsSeen: Record<string, number> = {};
  for (const [k, v] of Object.entries(obj(e.eventsSeen))) {
    const n = nat(v);
    if (ID.test(k) && n > 0) eventsSeen[k] = n;
  }
  return {
    unlocked: e.unlocked === true,
    lines,
    trains,
    found: ids(e.found),
    announced: ids(e.announced),
    stationsSeen: ids(e.stationsSeen),
    eventsSeen,
    trips: nat(e.trips),
    distance: km(e.distance),
    anomalySeen: e.anomalySeen === true,
    // 'outside' (the view from above, removed) opens on the street, the nearest thing to it
    journeyView:
      e.journeyView === 'outside'
        ? 'street'
        : (JOURNEY_VIEWS.find((v) => v === e.journeyView) ?? 'inside'),
  };
}
