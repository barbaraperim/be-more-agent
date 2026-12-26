import type { NodeUnlock } from '../cartography/content';

/**
 * BMO Transit (docs/transit.md): everything that is *content* lives here, as plain data.
 * Stations, line colours, train models, carriages, paints, decorations, horns, collectibles,
 * journey sceneries, journey events and BMO's lines. Adding an item (a carriage, a paint,
 * a station, an event) is a new entry in one of these lists: the logic (model.ts,
 * network.ts, journey.ts) and the screens never need to change.
 */

// --- stations ---------------------------------------------------------------------------------

/** Landscapes the journey window can show (TransitJourneyScene draws each one). */
export type SceneryId = 'city' | 'fields' | 'forest' | 'europe' | 'campus' | 'gothic';

/** Little pixel icon drawn inside a station's label (map + lists). */
export type StationIcon = 'home' | 'heart' | 'tree' | 'pot' | 'mug' | 'cap' | 'book' | 'mask';

/**
 * A station is a place of the Mapa de Aventuras (`worldmap/locations.ts`, same id): it never
 * duplicates a map, its arrival point or its name; it only adds where it sits on the
 * schematic map. A station appears once its place is discovered and is a fast-travel
 * destination (so secret places stay hidden until found, and the dungeon never appears).
 *
 * `x`, `y` are where the place really is on the overworld, in tiles (its landmark building),
 * so Minha Rede looks like the Mapa de Aventuras. The map draws them through `CITY` (below).
 */
export interface StationDefinition {
  id: string;
  /**
   * The place it belongs to, when it is not its own id: a big place can have more than one
   * station (the Villa Borghese, north and south of the park). Its discovery shows them all.
   */
  place?: string;
  /** Its own full name, when the place has several stations (else the place's name). */
  name?: string;
  /** Short label for the map (≤ 12 characters). */
  label: string;
  icon: StationIcon;
  x: number;
  y: number;
  /** What the window shows when arriving here. */
  scenery: SceneryId;
}

export const STATIONS: readonly StationDefinition[] = [
  { id: 'luis_apartment', label: 'Up Club', icon: 'home', x: 20, y: 52, scenery: 'city' },
  { id: 'babi_apartment', label: 'Golden Park', icon: 'heart', x: 131, y: 92, scenery: 'city' },
  // The Villa has two: the south gate (the fast-travel arrival) and the north, by the Rua do Norte.
  {
    id: 'villa_borghese_norte',
    place: 'villa_borghese',
    name: 'Villa Borghese Norte',
    label: 'Villa Norte',
    icon: 'tree',
    x: 76,
    y: 42,
    scenery: 'europe',
  },
  {
    id: 'villa_borghese',
    name: 'Villa Borghese Sul',
    label: 'Villa Sul',
    icon: 'tree',
    // a little above the gate on the schematic map, so its name clears the UBA's
    x: 80,
    y: 138,
    scenery: 'europe',
  },
  { id: 'peruvian_restaurant', label: 'Peruano', icon: 'pot', x: 17, y: 16, scenery: 'fields' },
  { id: 'bar_uba', label: 'UBA', icon: 'mug', x: 78, y: 174, scenery: 'city' },
  { id: 'unesp', label: 'UNESP', icon: 'cap', x: 96, y: 210, scenery: 'campus' },
  { id: 'unesp_library', label: 'Biblioteca', icon: 'book', x: 129, y: 221, scenery: 'campus' },
  { id: 'theatre_vampires', label: 'Théâtre', icon: 'mask', x: 30, y: 230, scenery: 'gothic' },
];

/**
 * The town under Minha Rede, in overworld tiles (read off the Mapa de Aventuras' minimap),
 * drawn faintly like the streets on a real metro map. `squashY` flattens the tall town so it
 * fits BMO's wide screen; the map keeps the same proportions in every view.
 */
export const CITY = {
  width: 160,
  height: 256,
  squashY: 0.5,
  /** Avenues and streets: [x1, y1, x2, y2]. */
  roads: [
    [0, 36, 160, 36],
    [0, 92, 42, 92],
    [116, 130, 160, 130],
    [0, 164, 160, 164],
    [0, 200, 160, 200],
    [93, 228, 156, 228],
    [42, 36, 42, 200],
    [116, 36, 116, 197],
    [92, 200, 92, 227],
  ],
  /** Villa Borghese, the heart-shaped park: [x, y] points. */
  park: [
    [46, 50],
    [52, 40],
    [64, 37],
    [74, 41],
    [78, 48],
    [83, 41],
    [94, 37],
    [106, 40],
    [113, 50],
    [112, 75],
    [104, 100],
    [92, 125],
    [78, 150],
    [64, 125],
    [52, 100],
    [45, 75],
  ],
  /** The bosque (where the theatre hides), the campus and its football field: [x, y, w, h]. */
  woods: [2, 203, 72, 51],
  campus: [95, 203, 63, 51],
  field: [120, 232, 30, 18],
  /** The Villa's lake and Golden Park's pool: [cx, cy, rx, ry]. */
  water: [
    [64, 82, 9, 6],
    [143, 105, 4, 4],
  ],
} as const;

/**
 * The metro entrances in the town (one per station, drawn from the start of the game; a
 * secret place's only once it is found; boarding needs BMO Transit and the place known): `tile` is the top-left of a 3×2 block (sign post + stairs), with a free row in
 * front where Luís stands; `spawn` is the scene's spawn that becomes the checkpoint when he
 * comes up the stairs. On the grass beside each place (never inside its patio, courtyard or
 * campus), never on a path.
 */
export interface StationEntrance {
  station: string;
  scene: string;
  tile: { x: number; y: number };
  spawn: string;
}

export const STATION_ENTRANCES: readonly StationEntrance[] = [
  {
    station: 'luis_apartment',
    scene: 'overworld',
    tile: { x: 16, y: 59 },
    spawn: 'luis_apartment',
  },
  {
    station: 'babi_apartment',
    scene: 'overworld',
    // Outside the condominium (no room beside its wall): across the Rua Golden Park, facing
    // its gate, the rails arriving behind it from the street.
    tile: { x: 131, y: 133 },
    spawn: 'golden_park_gate',
  },
  {
    station: 'villa_borghese',
    scene: 'overworld',
    tile: { x: 74, y: 156 },
    spawn: 'villa_borghese_gate',
  },
  // On the grass just inside the park's north edge, west of the path in from the Rua do Norte.
  {
    station: 'villa_borghese_norte',
    scene: 'overworld',
    tile: { x: 73, y: 40 },
    spawn: 'villa_borghese_north',
  },
  {
    station: 'peruvian_restaurant',
    scene: 'overworld',
    // On the grass beside the restaurant (east), outside the hedged patio.
    tile: { x: 24, y: 13 },
    spawn: 'peruvian_restaurant',
  },
  // On the grass west of the bar, by the sidewalk (not on its paved courtyard).
  { station: 'bar_uba', scene: 'overworld', tile: { x: 63, y: 168 }, spawn: 'bar_uba' },
  // On the grass just outside the campus fence, west of the gate.
  { station: 'unesp', scene: 'overworld', tile: { x: 77, y: 208 }, spawn: 'unesp' },
  // Across the street from the library (its side of the road has no room).
  {
    station: 'unesp_library',
    scene: 'overworld',
    tile: { x: 126, y: 233 },
    spawn: 'unesp_library',
  },
  {
    station: 'theatre_vampires',
    scene: 'overworld',
    tile: { x: 26, y: 233 },
    spawn: 'theatre_vampires',
  },
];

// --- lines ------------------------------------------------------------------------------------

export interface LineColor {
  id: string;
  name: string;
  hex: number;
}

/** Line colours (always distinguishable by the line's number too). */
export const LINE_COLORS: readonly LineColor[] = [
  { id: 'vermelho', name: 'Vermelho', hex: 0xe8452c },
  { id: 'verde', name: 'Verde', hex: 0x229e52 },
  { id: 'rosa', name: 'Rosa', hex: 0xf07fb8 },
  { id: 'azul', name: 'Azul', hex: 0x2f6fe0 },
  { id: 'laranja', name: 'Laranja', hex: 0xf6a019 },
  { id: 'roxo', name: 'Roxo', hex: 0x8a4fc8 },
  { id: 'turquesa', name: 'Turquesa', hex: 0x22b5c4 },
  { id: 'marrom', name: 'Marrom', hex: 0x9a5a2c },
  { id: 'lima', name: 'Lima', hex: 0x9bc23a },
  { id: 'grafite', name: 'Grafite', hex: 0x55525e },
];

/**
 * How a line runs. Every line can be ridden both ways except the one-way loop.
 * - shuttle: ida e volta (the train turns back at each end);
 * - loop: circular, one direction (needs 3+ stations);
 * - loop_both: circular, both directions.
 */
export type RouteKind = 'shuttle' | 'loop' | 'loop_both';

/**
 * How a line runs: under the town (metro, seen from outside as BMO's X-ray of the route) or on
 * an elevated track over it (trem, seen from outside as the real train crossing the map).
 */
export type LineKind = 'metro' | 'trem';

export const LINE_KINDS: readonly { id: LineKind; name: string; hint: string }[] = [
  {
    id: 'metro',
    name: 'Metrô',
    hint: 'Corre por baixo da cidade. De fora, BMO mostra o caminho em raio-X.',
  },
  { id: 'trem', name: 'Trem', hint: 'Corre em trilhos elevados, por cima da cidade.' },
];

export const ROUTE_KINDS: readonly { id: RouteKind; name: string; hint: string }[] = [
  { id: 'shuttle', name: 'Ida e volta', hint: 'O trem vai até o fim e volta.' },
  { id: 'loop', name: 'Circular', hint: 'Dá a volta, sempre no mesmo sentido.' },
  { id: 'loop_both', name: 'Circular dupla', hint: 'Dá a volta nos dois sentidos.' },
];

/** Names BMO suggests (A on "Sugerir" in the name editor). */
export const LINE_NAME_SUGGESTIONS = [
  'Expresso Gato',
  'Linha Lilás',
  'Circular do Chá',
  'Linha Aurora',
  'Expresso Pão',
  'Linha Saudade',
  'Ramal da Lua',
  'Linha Cereja',
  'Expresso BMO',
];

export const TRAIN_NAME_SUGGESTIONS = [
  'Piuí',
  'Estrela da Manhã',
  'Biscoito',
  'Relâmpago Gentil',
  'Dona Locomotiva',
  'Café com Leite',
  'Bigode',
  'Cometa',
  'Pequeno Grande Trem',
  'Sereno',
  'Toyota Yaris',
];

export const MAX_LINES = 12;
export const MAX_TRAINS = 16;
export const MAX_STATIONS_PER_LINE = 12;
export const MAX_CARS = 5;
export const MAX_NAME = 18;

/** Kilometres per overworld tile along the drawn lines (journey stats only; invented). */
export const KM_PER_TILE = 0.06;

// --- trains -----------------------------------------------------------------------------------

/** Collectibles are unlocked by ordinary progress (reuses the Cartografia's conditions). */
export type PartUnlock =
  | { kind: 'start' }
  | NodeUnlock
  /** This many journeys made with BMO Transit. */
  | { kind: 'trips'; n: number }
  /** This many lines built. */
  | { kind: 'lines'; n: number }
  /** This many cats in the Catedex. */
  | { kind: 'cats'; n: number }
  /** Given by a journey event (a mysterious passenger...), saved in `transit.found`. */
  | { kind: 'found' };

export type ModelId = 'classic' | 'metro' | 'bullet' | 'bmo';

export interface TrainModelDefinition {
  id: ModelId;
  name: string;
  description: string;
  /** Default paints (ids from PAINTS) for a new train of this model. */
  colors: { primary: string; secondary: string; detail: string };
  /** The carriage a new train of this model starts with. */
  car: string;
  /** The interior the journey shows when no special carriage is attached. */
  interior: InteriorId;
  /** Default horn. */
  horn: string;
  unlock: PartUnlock;
}

export const TRAIN_MODELS: readonly TrainModelDefinition[] = [
  {
    id: 'classic',
    name: 'Trem clássico',
    description: 'Locomotiva a vapor, chaminé e muita personalidade.',
    colors: { primary: 'verde_musgo', secondary: 'creme', detail: 'dourado' },
    car: 'passenger',
    interior: 'wood',
    horn: 'piui',
    unlock: { kind: 'start' },
  },
  {
    id: 'metro',
    name: 'Metrô urbano',
    description: 'Portas largas, janelas amplas, vagões modulares.',
    colors: { primary: 'azul_noite', secondary: 'celeste', detail: 'branco' },
    car: 'metro_car',
    interior: 'metro',
    horn: 'metro',
    unlock: { kind: 'start' },
  },
  {
    id: 'bullet',
    name: 'Alta velocidade',
    description: 'Frente alongada e aerodinâmica. Silencioso e futurista.',
    colors: { primary: 'laranja', secondary: 'branco', detail: 'vermelho' },
    car: 'bullet_car',
    interior: 'sleek',
    horn: 'metro',
    unlock: { kind: 'start' },
  },
  {
    id: 'bmo',
    name: 'Locomotiva BMO',
    description: 'Uma locomotiva com a cara do BMO. BMO não tem nenhuma relação com isso.',
    colors: { primary: 'bmo', secondary: 'bmo_tela', detail: 'vermelho' },
    car: 'passenger',
    interior: 'bmo',
    horn: 'bmo',
    unlock: { kind: 'trips', n: 3 },
  },
];

/** Journey interiors (the carriage Luís sits in). */
export type InteriorId =
  | 'wood'
  | 'metro'
  | 'sleek'
  | 'bmo'
  | 'library'
  | 'restaurant'
  | 'panoramic'
  | 'gothic'
  | 'music'
  | 'cats';

export interface CarDefinition {
  id: string;
  name: string;
  description: string;
  /** How it is drawn (trainArt.ts): the body shape and the inner detail. */
  style:
    | 'passenger'
    | 'metro'
    | 'bullet'
    | 'library'
    | 'restaurant'
    | 'panoramic'
    | 'gothic'
    | 'music'
    | 'cats';
  /** A special carriage becomes the journey's interior. */
  interior: InteriorId | null;
  unlock: PartUnlock;
}

export const CARS: readonly CarDefinition[] = [
  {
    id: 'passenger',
    name: 'Passageiros',
    description: 'Bancos de madeira e cortinas.',
    style: 'passenger',
    interior: null,
    unlock: { kind: 'start' },
  },
  {
    id: 'metro_car',
    name: 'Vagão de metrô',
    description: 'Portas automáticas e barras de apoio.',
    style: 'metro',
    interior: null,
    unlock: { kind: 'start' },
  },
  {
    id: 'bullet_car',
    name: 'Vagão expresso',
    description: 'Poltronas reclináveis.',
    style: 'bullet',
    interior: null,
    unlock: { kind: 'start' },
  },
  {
    id: 'panoramic',
    name: 'Observação panorâmica',
    description: 'Teto de vidro para ver o céu passar.',
    style: 'panoramic',
    interior: 'panoramic',
    unlock: { kind: 'lines', n: 2 },
  },
  {
    id: 'library',
    name: 'Vagão-biblioteca',
    description: 'Estantes, poltronas e silêncio sobre trilhos.',
    style: 'library',
    interior: 'library',
    unlock: { kind: 'location', id: 'unesp_library' },
  },
  {
    id: 'restaurant',
    name: 'Vagão-restaurante',
    description: 'Mesinhas, toalhas xadrez e cheiro de comida peruana.',
    style: 'restaurant',
    interior: 'restaurant',
    unlock: { kind: 'location', id: 'peruvian_restaurant' },
  },
  {
    id: 'gothic',
    name: 'Vagão gótico',
    description: 'Veludo, castiçais e um leve aroma de mistério teatral.',
    style: 'gothic',
    interior: 'gothic',
    unlock: { kind: 'location', id: 'theatre_vampires' },
  },
  {
    id: 'music',
    name: 'Vagão musical',
    description: 'Tem uma vitrola. Os discos balançam junto com o trem.',
    style: 'music',
    interior: 'music',
    unlock: { kind: 'memory', id: 'cabaret_vinyl' },
  },
  {
    id: 'cats',
    name: 'Vagão dos gatos',
    description: 'Arranhadores, almofadas e janelas na altura certa.',
    style: 'cats',
    interior: 'cats',
    unlock: { kind: 'cats', n: 2 },
  },
];

/** A paint: one colour, grouped in palettes that unlock together. */
export interface PaintDefinition {
  id: string;
  name: string;
  hex: number;
  palette: string;
}

export interface PaletteDefinition {
  id: string;
  name: string;
  unlock: PartUnlock;
}

export const PALETTES: readonly PaletteDefinition[] = [
  { id: 'basica', name: 'Paleta básica', unlock: { kind: 'start' } },
  { id: 'bmo', name: 'Paleta BMO', unlock: { kind: 'trips', n: 3 } },
  {
    id: 'vampirica',
    name: 'Paleta vampírica',
    unlock: { kind: 'location', id: 'theatre_vampires' },
  },
  { id: 'andina', name: 'Paleta andina', unlock: { kind: 'location', id: 'peruvian_restaurant' } },
  { id: 'neon', name: 'Paleta neon da UBA', unlock: { kind: 'location', id: 'bar_uba' } },
  { id: 'jardim', name: 'Paleta do jardim', unlock: { kind: 'location', id: 'villa_borghese' } },
];

export const PAINTS: readonly PaintDefinition[] = [
  { id: 'vermelho', name: 'Vermelho', hex: 0xd6453a, palette: 'basica' },
  { id: 'laranja', name: 'Laranja', hex: 0xf07a3a, palette: 'basica' },
  { id: 'amarelo', name: 'Amarelo', hex: 0xf2c14e, palette: 'basica' },
  { id: 'verde_musgo', name: 'Verde-musgo', hex: 0x6f9a48, palette: 'basica' },
  { id: 'azul_noite', name: 'Azul-noite', hex: 0x3f4f9a, palette: 'basica' },
  { id: 'celeste', name: 'Celeste', hex: 0x8fc8f0, palette: 'basica' },
  { id: 'creme', name: 'Creme', hex: 0xe9dcb8, palette: 'basica' },
  { id: 'branco', name: 'Branco', hex: 0xf4f1ea, palette: 'basica' },
  { id: 'grafite', name: 'Grafite', hex: 0x3a3842, palette: 'basica' },
  { id: 'dourado', name: 'Dourado', hex: 0xe0b040, palette: 'basica' },
  { id: 'bmo', name: 'Verde BMO', hex: 0x63c5b5, palette: 'bmo' },
  { id: 'bmo_tela', name: 'Tela do BMO', hex: 0xd2f5dc, palette: 'bmo' },
  { id: 'vinho', name: 'Vinho', hex: 0x6a1f33, palette: 'vampirica' },
  { id: 'veludo', name: 'Veludo', hex: 0x3b1a3f, palette: 'vampirica' },
  { id: 'terracota', name: 'Terracota', hex: 0xc0603a, palette: 'andina' },
  { id: 'milho', name: 'Milho roxo', hex: 0x6b3a7a, palette: 'andina' },
  { id: 'neon_rosa', name: 'Rosa neon', hex: 0xff5fb0, palette: 'neon' },
  { id: 'neon_ciano', name: 'Ciano neon', hex: 0x3ff0f0, palette: 'neon' },
  { id: 'cipreste', name: 'Cipreste', hex: 0x2f5a3a, palette: 'jardim' },
  { id: 'travertino', name: 'Travertino', hex: 0xd8c8a0, palette: 'jardim' },
];

export interface DecorationDefinition {
  id: string;
  name: string;
  /** How it is drawn on the carriages (trainArt.ts). */
  look: 'none' | 'stripe' | 'stars' | 'hearts' | 'cats' | 'notes' | 'leaves' | 'bmo';
  unlock: PartUnlock;
}

export const DECORATIONS: readonly DecorationDefinition[] = [
  { id: 'none', name: 'Sem decoração', look: 'none', unlock: { kind: 'start' } },
  { id: 'stripe', name: 'Faixa lateral', look: 'stripe', unlock: { kind: 'start' } },
  { id: 'stars', name: 'Adesivos de estrela', look: 'stars', unlock: { kind: 'trips', n: 1 } },
  {
    id: 'hearts',
    name: 'Adesivos de coração',
    look: 'hearts',
    unlock: { kind: 'location', id: 'babi_apartment' },
  },
  { id: 'cats', name: 'Adesivos de gato', look: 'cats', unlock: { kind: 'cats', n: 1 } },
  {
    id: 'notes',
    name: 'Notas musicais',
    look: 'notes',
    unlock: { kind: 'location', id: 'bar_uba' },
  },
  {
    id: 'leaves',
    name: 'Folhas',
    look: 'leaves',
    unlock: { kind: 'location', id: 'villa_borghese' },
  },
  { id: 'bmo', name: 'Carinha do BMO', look: 'bmo', unlock: { kind: 'found' } },
];

export interface HornDefinition {
  id: string;
  name: string;
  /** Sound key (assets/games/audio/transit/<file>.wav). */
  sound: string;
  unlock: PartUnlock;
}

export const HORNS: readonly HornDefinition[] = [
  { id: 'piui', name: 'Piuí clássico', sound: 'horn_piui', unlock: { kind: 'start' } },
  { id: 'metro', name: 'Sinal de metrô', sound: 'horn_metro', unlock: { kind: 'start' } },
  { id: 'bmo', name: 'Acorde do BMO', sound: 'horn_bmo', unlock: { kind: 'trips', n: 3 } },
  { id: 'miau', name: 'Miau ferroviário', sound: 'horn_miau', unlock: { kind: 'cats', n: 2 } },
];

export interface EffectDefinition {
  id: string;
  name: string;
  look: 'none' | 'smoke' | 'sparkles' | 'bubbles';
  unlock: PartUnlock;
}

export const EFFECTS: readonly EffectDefinition[] = [
  { id: 'none', name: 'Nenhum', look: 'none', unlock: { kind: 'start' } },
  { id: 'smoke', name: 'Fumaça', look: 'smoke', unlock: { kind: 'start' } },
  { id: 'sparkles', name: 'Brilhos', look: 'sparkles', unlock: { kind: 'found' } },
  { id: 'bubbles', name: 'Bolhas', look: 'bubbles', unlock: { kind: 'trips', n: 5 } },
];

/** The train a line without one of the player's trains uses (never saved, never edited). */
export const RESERVE_TRAIN_NAME = 'Trem reserva do BMO';

// --- journey ----------------------------------------------------------------------------------

/** Seconds per stop, and the journey's limits (it is short on purpose, and skippable). */
export const JOURNEY = {
  /** The shortest stretch between two stations. */
  msPerStop: 3600,
  /**
   * Per overworld tile of track: long stretches take longer, so the view from outside (the
   * train crossing the map) never rushes. Both views share the same timing.
   */
  msPerTile: 70,
  minMs: 9000,
  maxMs: 45000,
  /** Of each stretch, the part spent arriving and waiting at the station (the rest moves). */
  dwell: 0.12,
  /** Chance of one little event on a journey. */
  eventChance: 0.4,
  /** On a journey without an event, the chance of one short remark (`TRANSIT_CHATTER`). */
  chatterChance: 0.3,
  /** Journeys after a remark before another one may come (most trips stay quiet). */
  chatterCooldownTrips: 2,
  /** Night outside the window between these hours (the device's clock). */
  nightFrom: 19,
  nightUntil: 6,
  rainChance: 0.15,
} as const;

/** One line said during a journey: by BMO (on the speaker) or someone in the carriage. */
export interface JourneyLine {
  speaker: string;
  text: string;
}

/** What an event shows in the carriage (TransitJourneyScene). */
export type EventVisual =
  'none' | 'cat' | 'rain' | 'note' | 'passenger' | 'music' | 'babi' | 'tunnel';

export interface TransitEventDefinition {
  id: string;
  /** Relative chance among the events allowed right now. */
  weight: number;
  /** Happens only once per adventure. */
  once: boolean;
  visual: EventVisual;
  lines: readonly JourneyLine[];
  /** Condition beyond `once` (checked by journey.ts). */
  when?: 'babi_free' | 'postgame' | 'anytime' | 'theatre_known';
  /** A collectible it leaves (PartUnlock 'found'): an id from DECORATIONS / EFFECTS. */
  reward?: string;
}

const BMO_SPEAKER = 'BMO (alto-falante)';

/**
 * A short remark on a quiet journey (no event): BMO or the companion, one line, a subtitle
 * that never stops the train (journey.ts `pickChatter`). Only things that belong to the game
 * itself: never a made-up event from Luís's or Babi's real life.
 */
export interface TransitChatter {
  id: string;
  speaker: 'BMO' | 'Babi';
  text: string;
  /** Needs a leg of this kind (metro runs under the town, trem over it). */
  kind?: LineKind;
  /** Needs Babi travelling with Luís. */
  withBabi?: boolean;
  /** Needs at least one station passed on the way. */
  passesStations?: boolean;
  /** Only on the very first journey of the adventure. */
  firstTrip?: boolean;
  /** Happens only once per adventure. */
  once?: boolean;
}

export const TRANSIT_CHATTER: readonly TransitChatter[] = [
  {
    id: 'metro_bauru',
    speaker: 'BMO',
    kind: 'metro',
    text: 'BMO está impressionado. Estamos embaixo de Bauru e ninguém pediu autorização para cavar.',
  },
  {
    id: 'trem_pernas',
    speaker: 'BMO',
    kind: 'trem',
    text: 'Guerreiro, BMO percebeu que estamos nos movimentando sem movimentar as pernas. Excelente tecnologia.',
  },
  {
    id: 'babi_nada',
    speaker: 'Babi',
    withBabi: true,
    text: 'Eu gosto dessa parte da viagem em que a gente não precisa fazer nada.',
  },
  {
    id: 'babi_mesmo_lugar',
    speaker: 'Babi',
    withBabi: true,
    passesStations: true,
    text: 'Engraçado como o mesmo lugar parece diferente dependendo de como a gente chega nele.',
  },
  {
    id: 'linha_desenhada',
    speaker: 'BMO',
    firstTrip: true,
    once: true,
    text: 'BMO gostaria de informar que esta viagem só existe porque você desenhou uma linha no mapa.',
  },
];

export const TRANSIT_EVENTS: readonly TransitEventDefinition[] = [
  {
    id: 'gato_no_banco',
    weight: 3,
    once: false,
    visual: 'cat',
    lines: [
      {
        speaker: BMO_SPEAKER,
        text: 'Informamos que há um gato dormindo no banco. Ele pagou a passagem em ronronados.',
      },
    ],
  },
  {
    id: 'estacao_errada',
    weight: 2,
    once: false,
    visual: 'none',
    lines: [
      { speaker: BMO_SPEAKER, text: 'Próxima estação: Estação Que BMO Acabou de Inventar.' },
      {
        speaker: BMO_SPEAKER,
        text: 'Correção. BMO anunciou a estação errada. Por favor, finja que não ouviu.',
      },
    ],
  },
  {
    id: 'curiosidade_viajar',
    weight: 2,
    once: false,
    visual: 'none',
    lines: [
      {
        speaker: BMO_SPEAKER,
        text: 'BMO descobriu que existem pessoas que viajam de trem apenas porque gostam de viajar de trem.',
      },
      { speaker: BMO_SPEAKER, text: 'BMO acha isso muito compreensível.' },
    ],
  },
  {
    id: 'horario_inventado',
    weight: 2,
    once: false,
    visual: 'none',
    lines: [
      {
        speaker: BMO_SPEAKER,
        text: 'BMO gostaria de informar que este trem está rigorosamente dentro de um horário que BMO acabou de inventar.',
      },
    ],
  },
  {
    id: 'destino_escolhido',
    weight: 1,
    once: false,
    visual: 'none',
    lines: [
      { speaker: BMO_SPEAKER, text: 'Próxima estação: destino escolhido por você. BMO espera.' },
    ],
  },
  {
    id: 'chuva',
    weight: 2,
    once: false,
    visual: 'rain',
    lines: [
      {
        speaker: BMO_SPEAKER,
        text: 'Começou a chover lá fora. Aqui dentro continua aconchegante.',
      },
    ],
  },
  {
    id: 'tunel',
    weight: 2,
    once: false,
    visual: 'tunnel',
    lines: [
      {
        speaker: BMO_SPEAKER,
        text: 'Atenção: túnel. BMO não tem medo de túneis. BMO só fica mais quieto.',
      },
    ],
  },
  {
    id: 'curiosidade_trilhos',
    weight: 1,
    once: false,
    visual: 'none',
    lines: [
      {
        speaker: BMO_SPEAKER,
        text: 'Curiosidade ferroviária: os trilhos têm pequenas folgas para o metal poder esticar no calor.',
      },
      {
        speaker: BMO_SPEAKER,
        text: 'É por isso que o trem faz tec-tec. BMO acha que é o coração do trem.',
      },
    ],
  },
  {
    id: 'musica_especial',
    weight: 1,
    once: false,
    visual: 'music',
    lines: [
      {
        speaker: BMO_SPEAKER,
        text: 'BMO colocou uma música especial para este trecho. Não é obrigatório dançar. Mas é permitido.',
      },
    ],
  },
  {
    id: 'anotacao_esquecida',
    weight: 2,
    once: true,
    visual: 'note',
    lines: [
      {
        speaker: '',
        text: 'Há um papelzinho esquecido no banco: "Os melhores caminhos são os que a gente faz junto."',
      },
      { speaker: BMO_SPEAKER, text: 'BMO não escreveu isso. Mas BMO concorda.' },
    ],
  },
  {
    id: 'passageiro_misterioso',
    weight: 2,
    once: true,
    visual: 'passenger',
    reward: 'sparkles',
    lines: [
      {
        speaker: '???',
        text: 'Uma figura de chapéu desce na estação anterior e deixa um embrulho brilhante no banco.',
      },
      {
        speaker: BMO_SPEAKER,
        text: 'Item colecionável encontrado: efeito Brilhos! Disponível na Minha Oficina.',
      },
    ],
  },
  {
    id: 'adesivo_bmo',
    weight: 1,
    once: true,
    visual: 'none',
    reward: 'bmo',
    lines: [
      {
        speaker: BMO_SPEAKER,
        text: 'BMO imprimiu adesivos com a própria cara. Por acidente. Várias vezes.',
      },
      {
        speaker: BMO_SPEAKER,
        text: 'Decoração encontrada: Carinha do BMO! Disponível na Minha Oficina.',
      },
    ],
  },
  {
    id: 'babi_passageira',
    weight: 2,
    once: false,
    visual: 'babi',
    when: 'babi_free',
    lines: [
      {
        speaker: 'Babi',
        text: 'Luís! Que coincidência boa. Vou descer daqui a pouco, mas guardei a janela pra você.',
      },
    ],
  },
];

// --- BMO's lines --------------------------------------------------------------------------------

export const TRANSIT_TEXT = {
  appName: 'BMO Transit',
  menuLabel: 'Transit',
  tabs: ['Minha Rede', 'Oficina', 'Minha Frota'] as const,
  intro: [
    'BMO registrou alguns lugares na Cartografia.',
    'Mas existe uma coisa que BMO ainda não compreende.',
    'Lugares não existem sozinhos. Humanos constroem caminhos entre eles.',
    'BMO pesquisou diferentes métodos de conexão entre pontos geográficos.',
    'E descobriu uma coisa muito importante.',
    'TRENS!',
    'BMO criou um sistema ferroviário. Mas BMO não possui formação em engenharia ferroviária.',
  ],
  introQuestion: 'Você gostaria de assumir essa responsabilidade?',
  introChoices: [
    { id: 'sim', label: 'Assumo! Sou engenheiro ferroviário agora.' },
    { id: 'talvez', label: 'Posso tentar...' },
  ],
  introAfter: {
    sim: ['BMO sabia! BMO nomeia você Engenheiro-Chefe do BMO Transit.'],
    talvez: [
      'Tentar é exatamente o que engenheiros ferroviários fazem. BMO leu isso em algum lugar.',
    ],
  } as Record<string, string[]>,
  introEnd: [
    'O aplicativo BMO Transit foi instalado no menu do BMO.',
    'Lá você pode desenhar linhas, construir trens e viajar pela sua própria rede.',
  ],
  unlockedToast: 'Novo aplicativo: BMO Transit',
  noPath: [
    'BMO detectou uma pequena deficiência na infraestrutura ferroviária.',
    'Não existe um caminho até esse destino. Talvez seja uma oportunidade para construir outra linha!',
  ],
  /** The menu at a station's entrance: where its trains and metros go. */
  boardTitle: (station: string) => `${station}: para onde?`,
  /** SELECT on a metro leg: no street view underground. */
  undergroundView: 'O metrô passa por baixo da cidade: daqui não dá para ver a rua!',
  noLinesHere: [
    'Esta estação ainda não tem nenhuma linha ativa.',
    'Na Minha Rede você pode criar uma linha que passe por aqui.',
  ],
  cannotTravel: 'Não é possível viajar daqui agora.',
  /** A at an entrance before BMO Transit exists (it is offered with three places known). */
  stationNoTransit: [
    'Uma estação! Mas os trens ainda não passam por aqui.',
    'BMO ainda está estudando como conectar os lugares. Continue explorando o mundo.',
  ],
  /** A at the entrance of a place not discovered yet (BMO Transit exists). */
  stationUnknownPlace: [
    'Esta estação ainda não está na Cartografia.',
    'Conheça o lugar primeiro e ela aparece na Minha Rede.',
  ],
  reserveTrain:
    'Esta linha usa o trem reserva do BMO. Na Oficina você pode construir um trem só dela.',
  partFound: 'Nova peça na Oficina',
  fleetComments: [
    'BMO considera este trem extremamente elegante.',
    'Este trem possui mais vagões do que BMO possui amigos ferroviários.',
    'BMO não sabe para onde este trem vai, mas acredita em seu potencial.',
    'Você construiu outro trem! BMO está começando a identificar um padrão comportamental.',
    'BMO gostaria de ser um trem por aproximadamente quinze minutos.',
    'Se este trem fosse uma música, seria uma música com muitos piuís.',
    'BMO deu tchauzinho para este trem. O trem não respondeu. Trens são tímidos.',
  ],
  anomaly: [
    'Estranho. BMO tinha certeza de que havia uma conexão aqui.',
    'Os lugares continuam existindo. Mas alguma coisa aconteceu com o caminho entre eles.',
  ],
  emptyNetwork: 'Nenhuma linha ainda. Escolha "Nova linha" para começar.',
  emptyFleet: 'Nenhum trem construído. Visite a Oficina!',
  arrived: 'Chegamos!',
} as const;

/** Stations needed before BMO introduces the system (eligible places discovered). */
export const INTRO_MIN_STATIONS = 3;
/** Saved as `narrative.completed[...]`, like every other story moment. */
export const TRANSIT_EVENT_IDS = {
  intro: 'bmo_transit_apresentado',
} as const;
