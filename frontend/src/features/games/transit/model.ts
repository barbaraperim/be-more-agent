import { at } from './network';
import { isActive, unlocked as nodeUnlocked } from '../cartography/model';
import type { NodeUnlock } from '../cartography/content';
import { endingStage } from '../ending/ending';
import { isLichDefeated } from '../lich/encounter';
import { presentedIds, lastPresentedMs } from '../anomalies/model';
import { SPACING_MS } from '../anomalies/content';
import type { SaveData } from '../state/save';
import { getLocation } from '../worldmap/locations';
import {
  CARS,
  DECORATIONS,
  EFFECTS,
  HORNS,
  INTRO_MIN_STATIONS,
  LINE_COLORS,
  MAX_CARS,
  MAX_LINES,
  MAX_STATIONS_PER_LINE,
  MAX_TRAINS,
  PAINTS,
  PALETTES,
  STATIONS,
  STATION_ENTRANCES,
  TRAIN_MODELS,
  type CarDefinition,
  type ModelId,
  type PartUnlock,
  type LineKind,
  type RouteKind,
  type StationDefinition,
  type TrainModelDefinition,
  type StationEntrance,
} from './content';
import { cleanName, type LineSave, type TrainColors, type TrainSave } from './save';

/**
 * BMO Transit, pure domain logic (no Phaser): which stations exist, which parts are
 * unlocked, and every change the player can make to lines and trains. Each action mutates a
 * draft save (SaveStore.update) and returns what happened; invalid requests change nothing.
 * Unit-tested in transit.test.ts.
 */

// --- stations -----------------------------------------------------------------------------------

const stationIndex = new Map<string, StationDefinition>(STATIONS.map((s) => [s.id, s]));

export function stationById(id: string): StationDefinition | undefined {
  return stationIndex.get(id);
}

/** The place (Mapa de Aventuras id) a station belongs to: its own id, or `place`. */
export function placeOf(id: string): string {
  return stationById(id)?.place ?? id;
}

/** Its own name when its place has several stations, else the place's (Mapa de Aventuras). */
export function stationName(id: string): string {
  const s = stationById(id);
  return s?.name ?? getLocation(placeOf(id))?.shortName ?? s?.label ?? id;
}

/**
 * Stations the player can use now: a station definition whose place is discovered and is a
 * fast-travel destination. Undiscovered (and secret) places are never listed.
 */
export function availableStations(d: Readonly<SaveData>): StationDefinition[] {
  return STATIONS.filter((s) => {
    const place = placeOf(s.id);
    const loc = getLocation(place);
    return Boolean(loc?.fastTravel && loc.arrival && d.exploration.locations[place]);
  });
}

/** The metro entrances to draw in a scene: BMO Transit exists and the place is a station. */
export function entrancesIn(d: Readonly<SaveData>, scene: string): StationEntrance[] {
  if (!d.transit.unlocked) return [];
  return STATION_ENTRANCES.filter((e) => e.scene === scene && isStationAvailable(d, e.station));
}

/**
 * Which entrance a station shows: stairs down to the metro, stairs up to a trem's platform, or
 * the trem's with both marks on the sign when both kinds stop there. By the active lines
 * through it; with none (or only metro lines) it is the metro's, as it always was.
 */
export type EntranceKind = 'metro' | 'trem' | 'both';

export function entranceKind(d: Readonly<SaveData>, station: string): EntranceKind {
  const kinds = new Set(
    d.transit.lines.filter((l) => l.active && l.stations.includes(station)).map((l) => l.kind),
  );
  if (kinds.has('trem')) return kinds.has('metro') ? 'both' : 'trem';
  return 'metro';
}

export function entranceOf(station: string): StationEntrance | null {
  return STATION_ENTRANCES.find((e) => e.station === station) ?? null;
}

export function isStationAvailable(d: Readonly<SaveData>, id: string): boolean {
  return availableStations(d).some((s) => s.id === id);
}

/** Stations not shown in Minha Rede yet. */
export function newStations(d: Readonly<SaveData>): string[] {
  const seen = new Set(d.transit.stationsSeen);
  return availableStations(d)
    .map((s) => s.id)
    .filter((id) => !seen.has(id));
}

export function markStationsSeen(d: SaveData): boolean {
  const fresh = newStations(d);
  if (!fresh.length) return false;
  d.transit.stationsSeen.push(...fresh);
  return true;
}

function first<T>(list: readonly T[]): T {
  return at(list, 0);
}

/**
 * The station a world-map location belongs to (a place, or the place an interior is in). A
 * place with several stations gives the one whose entrance is closest to `at` (map pixels),
 * or its main one (the station with the place's id) without it.
 */
export function stationForLocation(
  locationId: string | null,
  pos?: { x: number; y: number },
): string | null {
  if (!locationId) return null;
  const parent = getLocation(locationId)?.parent;
  for (const place of [locationId, parent]) {
    if (!place) continue;
    const here = STATIONS.filter((s) => placeOf(s.id) === place);
    if (!here.length) continue;
    const main = here.find((s) => s.id === place) ?? first(here);
    if (!pos || here.length === 1) return main.id;
    let best = main.id;
    let bestD = Infinity;
    for (const s of here) {
      const e = entranceOf(s.id);
      if (!e) continue;
      const d = Math.hypot(e.tile.x * 16 + 24 - pos.x, e.tile.y * 16 + 16 - pos.y);
      if (d < bestD) {
        bestD = d;
        best = s.id;
      }
    }
    return best;
  }
  return null;
}

/**
 * Trains run only on the outside map (the maps with metro entrances): inside a place (the
 * apartments, the restaurant, the theatre, the UBA, the library) there is no station to board.
 */
export function isOutdoors(sceneKey: string): boolean {
  return STATION_ENTRANCES.some((e) => e.scene === sceneKey);
}

/**
 * The station Luís can board from here: only outdoors, in a place of the network (the closest
 * of its stations to `pos`, map pixels, when it has several).
 */
export function boardingStation(
  sceneKey: string,
  locationId: string | null,
  pos?: { x: number; y: number },
): string | null {
  return isOutdoors(sceneKey) ? stationForLocation(locationId, pos) : null;
}

// --- unlocking the app ----------------------------------------------------------------------------

/** BMO introduces the app: the Cartografia exists and enough places are stations. */
export function introDue(d: Readonly<SaveData>): boolean {
  if (d.transit.unlocked || !isActive(d)) return false;
  if (endingStage(d) === 'message') return false;
  return availableStations(d).length >= INTRO_MIN_STATIONS;
}

export function unlockTransit(d: SaveData): boolean {
  if (d.transit.unlocked) return false;
  d.transit.unlocked = true;
  // Places known and parts earned before this moment are not "new" (no flood of news).
  d.transit.stationsSeen = availableStations(d).map((s) => s.id);
  markPartsAnnounced(d, newParts(d));
  return true;
}

// --- collectibles ---------------------------------------------------------------------------------

export function isUnlocked(d: Readonly<SaveData>, u: PartUnlock, partId?: string): boolean {
  switch (u.kind) {
    case 'start':
      return true;
    case 'trips':
      return d.transit.trips >= u.n;
    case 'lines':
      return d.transit.lines.length >= u.n;
    case 'cats':
      return Object.keys(d.catedex.cats).length >= u.n;
    case 'found':
      return partId !== undefined && d.transit.found.includes(partId);
    default:
      return nodeUnlocked(d, u as NodeUnlock);
  }
}

export type PartKind = 'model' | 'car' | 'palette' | 'decoration' | 'effect' | 'horn';

export interface PartEntry {
  kind: PartKind;
  id: string;
  name: string;
  unlock: PartUnlock;
}

/** Every collectible, in a stable order (config only: adding one needs no logic change). */
export function allParts(): PartEntry[] {
  const of = (kind: PartKind, list: readonly { id: string; name: string; unlock: PartUnlock }[]) =>
    list.map((p) => ({ kind, id: p.id, name: p.name, unlock: p.unlock }));
  return [
    ...of('model', TRAIN_MODELS),
    ...of('car', CARS),
    ...of('palette', PALETTES),
    ...of('decoration', DECORATIONS),
    ...of('effect', EFFECTS),
    ...of('horn', HORNS),
  ];
}

export const PART_KIND_NAMES: Record<PartKind, string> = {
  model: 'Locomotivas',
  car: 'Vagões',
  palette: 'Paletas',
  decoration: 'Decorações',
  effect: 'Efeitos',
  horn: 'Buzinas',
};

const partKey = (p: PartEntry) => `${p.kind}_${p.id}`;

export function partUnlocked(d: Readonly<SaveData>, p: PartEntry): boolean {
  return isUnlocked(d, p.unlock, p.id);
}

/** Parts unlocked since the last announcement (never the starting ones). */
export function newParts(d: Readonly<SaveData>): PartEntry[] {
  if (!d.transit.unlocked) return [];
  const seen = new Set(d.transit.announced);
  return allParts().filter(
    (p) => p.unlock.kind !== 'start' && partUnlocked(d, p) && !seen.has(partKey(p)),
  );
}

export function markPartsAnnounced(d: SaveData, parts: readonly PartEntry[]): boolean {
  const add = parts.map(partKey).filter((k) => !d.transit.announced.includes(k));
  d.transit.announced.push(...add);
  return add.length > 0;
}

/** A hint for a locked part, never naming a secret place before it is found. */
export function unlockHint(d: Readonly<SaveData>, u: PartUnlock): string {
  switch (u.kind) {
    case 'start':
      return '';
    case 'trips':
      return `Faça ${u.n} ${u.n === 1 ? 'viagem' : 'viagens'} pelo BMO Transit.`;
    case 'lines':
      return `Construa ${u.n} linhas na sua rede.`;
    case 'cats':
      return `Conheça ${u.n} ${u.n === 1 ? 'gato' : 'gatos'} para o Catedex.`;
    case 'found':
      return 'Dizem que aparece durante as viagens...';
    case 'location': {
      const loc = getLocation(u.id);
      if (!loc || loc.secret) return 'Existe um lugar secreto que ainda não foi encontrado.';
      return `Descubra: ${loc.shortName}.`;
    }
    case 'memory':
      return 'Uma memória ainda não encontrada guarda esta peça.';
    default:
      return d.transit.unlocked ? 'Continue explorando o mundo.' : '';
  }
}

export function models(d: Readonly<SaveData>): TrainModelDefinition[] {
  return TRAIN_MODELS.filter((m) => isUnlocked(d, m.unlock, m.id));
}
export function cars(d: Readonly<SaveData>): CarDefinition[] {
  return CARS.filter((c) => isUnlocked(d, c.unlock, c.id));
}
export function paints(d: Readonly<SaveData>) {
  const open = new Set(PALETTES.filter((p) => isUnlocked(d, p.unlock, p.id)).map((p) => p.id));
  return PAINTS.filter((p) => open.has(p.palette));
}
export function decorations(d: Readonly<SaveData>) {
  return DECORATIONS.filter((x) => isUnlocked(d, x.unlock, x.id));
}
export function effects(d: Readonly<SaveData>) {
  return EFFECTS.filter((x) => isUnlocked(d, x.unlock, x.id));
}
export function horns(d: Readonly<SaveData>) {
  return HORNS.filter((x) => isUnlocked(d, x.unlock, x.id));
}

// --- trains ----------------------------------------------------------------------------------------

/** What the Oficina edits: a train without its statistics. */
export type TrainSpec = Omit<TrainSave, 'id' | 'trips' | 'distance'>;

/** A train's look, without its id and statistics (a deep copy). */
export function specOf(t: TrainSave): TrainSpec {
  return {
    name: t.name,
    model: t.model,
    colors: { ...t.colors },
    cars: [...t.cars],
    decoration: t.decoration,
    effect: t.effect,
    horn: t.horn,
  };
}

export function modelById(id: ModelId | string): TrainModelDefinition {
  return TRAIN_MODELS.find((m) => m.id === id) ?? at(TRAIN_MODELS, 0);
}

export function defaultSpec(model: ModelId = 'classic', name = 'Novo trem'): TrainSpec {
  const def = modelById(model);
  return {
    name,
    model: def.id,
    colors: { ...def.colors },
    cars: [def.car, def.car],
    decoration: 'stripe',
    effect: def.id === 'classic' ? 'smoke' : 'none',
    horn: def.horn,
  };
}

/** The reserve train a line without one of the player's trains uses (never saved). */
export function reserveSpec(): TrainSpec {
  return { ...defaultSpec('metro', 'Trem reserva'), decoration: 'none', cars: ['metro_car'] };
}

function nextId(prefix: string, taken: readonly { id: string }[]): string {
  let n = taken.length + 1;
  while (taken.some((x) => x.id === `${prefix}${n}`)) n++;
  return `${prefix}${n}`;
}

/** Keeps only parts that exist; the save normaliser does the same on load. */
function sanitizeSpec(spec: TrainSpec): TrainSpec {
  const def = modelById(spec.model);
  const paint = (v: string, fallback: string) => (PAINTS.some((p) => p.id === v) ? v : fallback);
  const colors: TrainColors = {
    primary: paint(spec.colors.primary, def.colors.primary),
    secondary: paint(spec.colors.secondary, def.colors.secondary),
    detail: paint(spec.colors.detail, def.colors.detail),
  };
  return {
    name: cleanName(spec.name, 'Trem'),
    model: def.id,
    colors,
    cars: spec.cars.filter((c) => CARS.some((x) => x.id === c)).slice(0, MAX_CARS),
    decoration: DECORATIONS.some((x) => x.id === spec.decoration) ? spec.decoration : 'none',
    effect: EFFECTS.some((x) => x.id === spec.effect) ? spec.effect : 'none',
    horn: HORNS.some((x) => x.id === spec.horn) ? spec.horn : def.horn,
  };
}

export function canBuildTrain(d: Readonly<SaveData>): boolean {
  return d.transit.trains.length < MAX_TRAINS;
}

export function createTrain(d: SaveData, spec: TrainSpec): string | null {
  if (!canBuildTrain(d)) return null;
  const id = nextId('t', d.transit.trains);
  d.transit.trains.push({ id, ...sanitizeSpec(spec), trips: 0, distance: 0 });
  return id;
}

export function updateTrain(d: SaveData, id: string, spec: TrainSpec): boolean {
  const t = d.transit.trains.find((x) => x.id === id);
  if (!t) return false;
  Object.assign(t, sanitizeSpec(spec));
  return true;
}

/** A copy with "(cópia)" in its name, fresh statistics, on no line. */
export function duplicateTrain(d: SaveData, id: string): string | null {
  const t = d.transit.trains.find((x) => x.id === id);
  if (!t || !canBuildTrain(d)) return null;
  return createTrain(d, { ...specOf(t), name: cleanName(`${t.name} 2`, 'Trem') });
}

/** Removes a train; its line keeps running with the reserve train. */
export function deleteTrain(d: SaveData, id: string): boolean {
  const before = d.transit.trains.length;
  d.transit.trains = d.transit.trains.filter((x) => x.id !== id);
  for (const l of d.transit.lines) if (l.trainId === id) l.trainId = null;
  return d.transit.trains.length !== before;
}

export function trainById(d: Readonly<SaveData>, id: string | null): TrainSave | undefined {
  return id ? d.transit.trains.find((t) => t.id === id) : undefined;
}

export function lineOfTrain(d: Readonly<SaveData>, trainId: string): LineSave | undefined {
  return d.transit.lines.find((l) => l.trainId === trainId);
}

/** The carriage Luís sits in on a journey: the first special one, else the model's. */
export function interiorOf(spec: TrainSpec) {
  for (const id of spec.cars) {
    const car = CARS.find((c) => c.id === id);
    if (car?.interior) return car.interior;
  }
  return modelById(spec.model).interior;
}

/** BMO's comment on a train in Minha Frota (stable for a train, varies between trains). */
export function fleetComment(trainId: string, comments: readonly string[]): string {
  let h = 0;
  for (const ch of trainId) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return comments[h % comments.length] ?? '';
}

// --- lines -----------------------------------------------------------------------------------------

export interface LineDraft {
  name: string;
  color: string;
  stations: string[];
  route: RouteKind;
  trainId: string | null;
  /** Metro (default) or elevated trem. */
  kind?: LineKind;
}

export type LineError = 'too_few' | 'too_many' | 'repeated' | 'unknown_station' | 'loop_too_small';

export const LINE_ERRORS: Record<LineError, string> = {
  too_few: 'Uma linha precisa de pelo menos duas estações.',
  too_many: `Uma linha pode ter até ${MAX_STATIONS_PER_LINE} estações.`,
  repeated: 'Uma estação aparece duas vezes no percurso.',
  unknown_station: 'Uma das estações não está disponível.',
  loop_too_small: 'Uma linha circular precisa de pelo menos três estações.',
};

export function validateLine(d: Readonly<SaveData>, draft: LineDraft): LineError | null {
  const s = draft.stations;
  if (s.length < 2) return 'too_few';
  if (s.length > MAX_STATIONS_PER_LINE) return 'too_many';
  if (new Set(s).size !== s.length) return 'repeated';
  const open = new Set(availableStations(d).map((x) => x.id));
  if (s.some((id) => !open.has(id))) return 'unknown_station';
  if (draft.route !== 'shuttle' && s.length < 3) return 'loop_too_small';
  return null;
}

export function canBuildLine(d: Readonly<SaveData>): boolean {
  return d.transit.lines.length < MAX_LINES;
}

/** The smallest line number not in use (numbers are kept when other lines go). */
export function nextLineNumber(d: Readonly<SaveData>): number {
  const used = new Set(d.transit.lines.map((l) => l.number));
  let n = 1;
  while (used.has(n)) n++;
  return n;
}

/** A colour no line uses yet (or the first one, when all are taken). */
export function suggestedColor(d: Readonly<SaveData>): string {
  const used = new Set(d.transit.lines.map((l) => l.color));
  return (LINE_COLORS.find((c) => !used.has(c.id)) ?? at(LINE_COLORS, 0)).id;
}

/** Gives the train to this line, taking it off any other (a train runs on one line). */
function attachTrain(d: SaveData, lineId: string, trainId: string | null): void {
  const valid = trainId && d.transit.trains.some((t) => t.id === trainId) ? trainId : null;
  for (const l of d.transit.lines) {
    if (l.id === lineId) l.trainId = valid;
    else if (valid && l.trainId === valid) l.trainId = null;
  }
}

export function createLine(d: SaveData, draft: LineDraft): string | null {
  if (!canBuildLine(d) || validateLine(d, draft)) return null;
  const id = nextId('l', d.transit.lines);
  d.transit.lines.push({
    id,
    number: nextLineNumber(d),
    name: cleanName(draft.name, 'Linha'),
    color: LINE_COLORS.some((c) => c.id === draft.color) ? draft.color : suggestedColor(d),
    stations: [...draft.stations],
    route: draft.route,
    kind: draft.kind === 'trem' ? 'trem' : 'metro',
    trainId: null,
    active: true,
  });
  attachTrain(d, id, draft.trainId);
  return id;
}

export type LinePatch = Partial<LineDraft> & { active?: boolean };

/** Changes a line; a route or station change that would make it invalid is refused. */
export function updateLine(d: SaveData, id: string, patch: LinePatch): boolean {
  const l = d.transit.lines.find((x) => x.id === id);
  if (!l) return false;
  const draft: LineDraft = {
    name: patch.name ?? l.name,
    color: patch.color ?? l.color,
    stations: patch.stations ?? l.stations,
    route: patch.route ?? l.route,
    trainId: patch.trainId !== undefined ? patch.trainId : l.trainId,
  };
  if ((patch.stations || patch.route) && validateLine(d, draft)) return false;
  l.name = cleanName(draft.name, l.name);
  if (LINE_COLORS.some((c) => c.id === draft.color)) l.color = draft.color;
  l.stations = [...draft.stations];
  l.route = draft.route;
  if (patch.kind === 'metro' || patch.kind === 'trem') l.kind = patch.kind;
  if (patch.active !== undefined) l.active = patch.active;
  if (patch.trainId !== undefined) attachTrain(d, id, patch.trainId);
  return true;
}

export function deleteLine(d: SaveData, id: string): boolean {
  const before = d.transit.lines.length;
  d.transit.lines = d.transit.lines.filter((l) => l.id !== id);
  return d.transit.lines.length !== before;
}

export function assignTrain(d: SaveData, lineId: string, trainId: string | null): boolean {
  if (!d.transit.lines.some((l) => l.id === lineId)) return false;
  attachTrain(d, lineId, trainId);
  return true;
}

export function lineColorHex(colorId: string): number {
  return (LINE_COLORS.find((c) => c.id === colorId) ?? at(LINE_COLORS, 0)).hex;
}

export function lineColorName(colorId: string): string {
  return (LINE_COLORS.find((c) => c.id === colorId) ?? at(LINE_COLORS, 0)).name;
}

export function paintHex(id: string): number {
  return (PAINTS.find((p) => p.id === id) ?? at(PAINTS, 0)).hex;
}

/** Lines the network uses: active, with at least two stations that exist right now. */
export function operatingLines(d: Readonly<SaveData>): LineSave[] {
  const open = new Set(availableStations(d).map((s) => s.id));
  return d.transit.lines
    .filter((l) => l.active)
    .map((l) => ({ ...l, stations: l.stations.filter((s) => open.has(s)) }))
    .filter((l) => l.stations.length >= 2)
    .map((l) => (l.route !== 'shuttle' && l.stations.length < 3 ? { ...l, route: 'shuttle' } : l));
}

// --- the railway anomaly (optional, before the final encounter) ---------------------------------

/**
 * Once, while the Anomalias Cartográficas are happening (at least one was seen) and before
 * the Lich falls, with a line to disturb and not right after another anomaly. Presentation
 * only: the network is never changed (TransitApp draws it for a few seconds).
 */
export function railwayAnomalyDue(d: Readonly<SaveData>, nowMs: number): boolean {
  if (d.transit.anomalySeen || isLichDefeated(d)) return false;
  if (presentedIds(d).length === 0) return false;
  if (operatingLines(d).length === 0) return false;
  const last = lastPresentedMs(d);
  return last === null || nowMs - last >= SPACING_MS;
}

export function markRailwayAnomaly(d: SaveData): boolean {
  if (d.transit.anomalySeen) return false;
  d.transit.anomalySeen = true;
  return true;
}
