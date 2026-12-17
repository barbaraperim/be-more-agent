import type { OutfitId } from '../characters/types';
import type { LandmarkArt } from './assets';

/**
 * LocationRegistry: what each place on the Mapa de Aventuras *is*. Where it is comes from
 * Tiled (the overworld `Locations` zone with the same `locationId` positions the landmark,
 * `Discovery` zones trigger the discovery, `Spawns` holds the arrival point), so coordinates
 * are never duplicated here.
 *
 * Adding a place: call `registerLocation()` (or add it to `BUILTIN_LOCATIONS`), draw its
 * Locations/Discovery zones in Tiled, and optionally add art and a sound. The map UI needs no
 * changes.
 */
export interface LocationDefinition {
  id: string;
  /** Full name in Portuguese, shown in the info panel and notifications. */
  name: string;
  /** Short name for map labels and "Viajar para X?". */
  shortName: string;
  /**
   * Secret places are invisible on the map until discovered, are not counted in "x/6 locais
   * descobertos", and get their own notification, sound and reveal.
   */
  secret: boolean;
  /** Can be a fast-travel destination once discovered. */
  fastTravel: boolean;
  /** Safe arrival point: a spawn (by name) in a scene, outside the entrance. */
  arrival: { scene: string; spawn: string } | null;
  /** Miniature illustration (worldmap/assets.ts). */
  art: LandmarkArt;
  /** Discovery sound id: a file in assets/games/audio/discovery/<id>.wav. */
  sound: string;
  /** Discovery celebration style (notification + map reveal colours). */
  animation: 'golden' | 'secret';
  /** Interior scenes that count as "being here" (e.g. the apartment). */
  interiors: string[];
  /** Only discoverable while wearing this outfit (e.g. a future vampire hideout). */
  requiresOutfit?: OutfitId;
  /**
   * A place inside another one (the library inside UNESP). Sub-places have no landmark of
   * their own: they are listed in their parent's panel on the map (fast travel there when
   * allowed), are not counted in "x/6 locais descobertos", and their discovery still gets
   * its own notification ("Novo local descoberto!" or, if secret, "Local secreto...").
   */
  parent?: string;
}

const BUILTIN_LOCATIONS: LocationDefinition[] = [
  {
    id: 'luis_apartment',
    name: 'Residencial Up Club — Apartamento do Guerreiro Luís',
    shortName: 'Residencial Up Club',
    secret: false,
    fastTravel: true,
    arrival: { scene: 'overworld', spawn: 'luis_apartment' },
    art: 'luis_apartment',
    sound: 'luis_apartment',
    animation: 'golden',
    interiors: ['luis_apartment_interior'],
  },
  {
    id: 'babi_apartment',
    name: 'Golden Park — Apartamento da Princesa Babi',
    shortName: 'Golden Park',
    secret: false,
    fastTravel: true,
    arrival: { scene: 'overworld', spawn: 'babi_apartment' },
    art: 'babi_apartment',
    sound: 'babi_apartment',
    animation: 'golden',
    interiors: ['babi_apartment_interior'],
  },
  {
    id: 'villa_borghese',
    name: 'Villa Borghese',
    shortName: 'Villa Borghese',
    secret: false,
    fastTravel: true,
    arrival: { scene: 'overworld', spawn: 'villa_borghese_gate' },
    art: 'villa_borghese',
    sound: 'villa_borghese',
    animation: 'golden',
    interiors: [],
  },
  {
    id: 'peruvian_restaurant',
    name: 'Restaurante Peruano',
    shortName: 'Restaurante Peruano',
    secret: false,
    fastTravel: true,
    // Fast travel lands on the patio, just outside the restaurant's gate.
    arrival: { scene: 'overworld', spawn: 'peruvian_restaurant' },
    art: 'peruvian_restaurant',
    sound: 'peruvian_restaurant',
    animation: 'golden',
    interiors: ['peruvian_restaurant'],
  },
  {
    // The id stays `bar_uba` so saved discoveries carry over; only the name changed.
    id: 'bar_uba',
    name: 'UBA Taverna',
    shortName: 'UBA Taverna',
    secret: false,
    fastTravel: true,
    // Fast travel lands in the tavern's courtyard, near the entrance from the street.
    arrival: { scene: 'uba_taverna', spawn: 'courtyard' },
    art: 'bar_uba',
    sound: 'bar_uba',
    animation: 'golden',
    interiors: ['uba_taverna'],
  },
  {
    id: 'unesp',
    name: 'Universidade UNESP',
    shortName: 'UNESP',
    secret: false,
    fastTravel: true,
    arrival: { scene: 'overworld', spawn: 'unesp' },
    art: 'unesp',
    sound: 'unesp',
    animation: 'golden',
    interiors: [],
  },
  {
    id: 'unesp_library',
    name: 'Biblioteca da UNESP',
    shortName: 'Biblioteca da UNESP',
    secret: false,
    fastTravel: true,
    // Fast travel lands outside the library's door, on the Setor C square.
    arrival: { scene: 'overworld', spawn: 'unesp_library' },
    art: 'unesp',
    sound: 'unesp',
    animation: 'golden',
    interiors: ['unesp_library'],
    parent: 'unesp',
  },
  {
    // In the bosque, hidden until Luís walks up to its door; then fast travel to the door
    // (docs/theatre.md). The door opens only with Lestat's ticket.
    id: 'theatre_vampires',
    name: 'Théâtre des Vampires',
    shortName: 'Théâtre des Vampires',
    secret: true,
    fastTravel: true,
    arrival: { scene: 'overworld', spawn: 'theatre_vampires' },
    art: 'theatre_vampires',
    sound: 'secret',
    animation: 'secret',
    interiors: ['theatre_vampires'],
  },
  {
    // Hidden until found; never a fast-travel destination (its rules come with the dungeon).
    id: 'unesp_library_dungeon',
    name: 'Biblioteca dos Conhecimentos Proibidos',
    shortName: 'Conhecimentos Proibidos',
    secret: true,
    fastTravel: false,
    arrival: null,
    art: 'secret',
    sound: 'secret',
    animation: 'secret',
    interiors: ['unesp_library_dungeon'],
    parent: 'unesp',
  },
];

/** Where a new game starts: discovered automatically (its reveal plays on the first map open). */
export const STARTING_LOCATION = 'luis_apartment';
/** Sound used by locations without their own file, and for secret places. */
export const DEFAULT_SOUND = 'default';
export const SECRET_SOUND = 'secret';

const registry = new Map<string, LocationDefinition>();
for (const def of BUILTIN_LOCATIONS) registry.set(def.id, def);

/** Adds (or replaces) a location. Secret ones default to the shared secret art and sound. */
export function registerLocation(
  def: Omit<LocationDefinition, 'art' | 'sound' | 'animation' | 'interiors'> &
    Partial<Pick<LocationDefinition, 'art' | 'sound' | 'animation' | 'interiors'>>,
): LocationDefinition {
  const full: LocationDefinition = {
    art: 'secret',
    sound: def.secret ? SECRET_SOUND : DEFAULT_SOUND,
    animation: def.secret ? 'secret' : 'golden',
    interiors: [],
    ...def,
  };
  registry.set(full.id, full);
  return full;
}

export function getLocation(id: string): LocationDefinition | undefined {
  return registry.get(id);
}

export function allLocations(): LocationDefinition[] {
  return [...registry.values()];
}

/** The public places counted in "x/6 locais descobertos" (sub-places are not counted). */
export function publicLocations(): LocationDefinition[] {
  return allLocations().filter((l) => !l.secret && !l.parent);
}

/** The places inside `id` (e.g. the library and its dungeon inside UNESP). */
export function childLocations(id: string): LocationDefinition[] {
  return allLocations().filter((l) => l.parent === id);
}

/** The place drawn on the map for `id`: itself, or the place it is inside. */
export function topLocationId(id: string): string {
  return getLocation(id)?.parent ?? id;
}

/** Every sound id that should be preloaded. */
export function discoverySoundIds(): string[] {
  return [...new Set([...allLocations().map((l) => l.sound), DEFAULT_SOUND, SECRET_SOUND])];
}

/** The location an interior scene belongs to (for "Você está aqui"). */
export function locationOfScene(sceneKey: string): LocationDefinition | undefined {
  return allLocations().find((l) => l.interiors.includes(sceneKey));
}
