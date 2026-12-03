import type { MemoryId } from './save';

/**
 * Personal memories, shared by every system that shows them: the place where they happen
 * (Mapa de Aventuras stars) and, later, the Rede de Afetos. Discovering a location never
 * discovers its memories: only the original interaction does.
 *
 * To add one: add its id to `MEMORY_IDS` (state/save.ts) and an entry here.
 */
export interface MemoryDefinition {
  title: string;
  description: string;
  /** The location (see worldmap/locations.ts) where it can be found. */
  locationId: string;
  /** The interaction that reveals it again. */
  interactionId: string;
  /** Group shown in the memories collection (e.g. "Memórias afetivas"). */
  category?: string;
  /**
   * Personal media, read only from `public/personal/` when the memory is opened (never
   * bundled, never uploaded). Memories with media can be revisited from the collection.
   */
  media?: MemoryMedia;
  /** Cats in this memory (cats/definitions.ts ids): the Catedex lists it in their profile. */
  cats?: readonly string[];
}

export interface MemoryMedia {
  kind: 'photo';
  /** One or more local photos, shown one at a time (left/right). */
  urls: readonly string[];
  /** Width / height of the photos (the viewer keeps it: nothing is cropped). */
  aspect: number;
  /** Whose eyes: shown under the title. */
  pointOfView?: string;
}

export const MEMORIES: Readonly<Record<MemoryId, MemoryDefinition>> = {
  mirror_photo: {
    title: 'Reflexo no espelho',
    description: 'Uma foto de Luís e Babi guardada no espelho redondo.',
    locationId: 'luis_apartment',
    interactionId: 'luis_mirror',
  },
  shower_song: {
    title: 'All Gummed Up Inside',
    description: 'Luís pega o violão e canta, a plenos pulmões.',
    locationId: 'luis_apartment',
    interactionId: 'luis_guitar',
  },
  klimt_fan: {
    title: 'O Beijo',
    description: 'O leque de Klimt que o guerreiro Luís deu de presente à princesa.',
    locationId: 'babi_apartment',
    interactionId: 'babi_klimt_fan',
  },
  cabaret_vinyl: {
    title: 'Life is a Cabaret',
    description: 'O disco de Cabaret, em lugar de honra na estante da princesa.',
    locationId: 'babi_apartment',
    interactionId: 'babi_cabaret_vinyl',
  },
  date_with_luis_pov: {
    title: 'Visão de um date com o Luís',
    description: 'O guerreiro Luís à mesa, visto pelos olhos da princesa.',
    locationId: 'peruvian_restaurant',
    interactionId: 'peruvian_date_table',
    category: 'Memórias afetivas',
    media: {
      kind: 'photo',
      urls: [
        'personal/memories/date-with-luis-1.jpg',
        'personal/memories/date-with-luis-2.jpg',
        'personal/memories/date-with-luis-3.jpg',
      ],
      aspect: 3 / 4,
      pointOfView: 'Pelo olhar da princesa Babi',
    },
  },
  goethe_monument: {
    title: 'Aos pés de Goethe',
    description: 'Babi e Luís no monumento a Goethe, Villa Borghese.',
    locationId: 'villa_borghese',
    interactionId: 'goethe_statue',
    category: 'Memórias afetivas',
    media: { kind: 'photo', urls: ['personal/memories/goethe-monument.jpg'], aspect: 3 / 4 },
  },
  uba_night: {
    title: 'Uma noite no UBA',
    description: 'Babi e Luís, bochecha com bochecha, no UBA.',
    locationId: 'bar_uba',
    interactionId: 'uba_outdoor_trees',
    category: 'Memórias afetivas',
    media: { kind: 'photo', urls: ['personal/memories/uba-night.jpg'], aspect: 4 / 3 },
  },
  villa_borghese_map: {
    title: 'Pianta generale',
    description: 'O mapa da Villa Borghese, em forma de coração.',
    locationId: 'villa_borghese',
    interactionId: 'villa_borghese_map_sign',
    category: 'Memórias afetivas',
    media: { kind: 'photo', urls: ['personal/memories/villa-borghese-map.jpg'], aspect: 4 / 3 },
  },
  beijo_tabaco: {
    title: 'O Beijo com gosto de tabaco',
    description: "A caixinha d'O Beijo e o isqueiro de Veneza.",
    locationId: 'luis_apartment',
    interactionId: 'luis_balcony',
    category: 'Memórias afetivas',
    media: { kind: 'photo', urls: ['personal/memories/beijo-tabaco.jpg'], aspect: 1133 / 1200 },
  },
};

/**
 * "3/9 memórias descobertas", the same kind of counter as "x/6 locais descobertos": every
 * defined memory counts, found ones are those in the save (ids no longer defined are ignored).
 */
export function memoryProgress(discovered: Readonly<Record<string, unknown>>): {
  found: number;
  total: number;
} {
  const ids = Object.keys(MEMORIES);
  return { found: ids.filter((id) => id in discovered).length, total: ids.length };
}

/** "3/9 memórias descobertas". */
export function memoryProgressLabel(discovered: Readonly<Record<string, unknown>>): string {
  const { found, total } = memoryProgress(discovered);
  return `${found}/${total} memórias descobertas`;
}

/** Memories that can be opened again from the collection (they have media). */
export function revisitableMemories(): MemoryId[] {
  return (Object.keys(MEMORIES) as MemoryId[]).filter((id) => MEMORIES[id].media);
}

/** The photo memory revealed by an interaction (Tiled `interactionId`), if any. */
export function photoMemoryFor(interactionId: string): MemoryId | null {
  const ids = Object.keys(MEMORIES) as MemoryId[];
  return (
    ids.find((id) => MEMORIES[id].interactionId === interactionId && MEMORIES[id].media) ?? null
  );
}

/** Memory ids that belong to a location (in definition order). */
export function memoriesAt(locationId: string): MemoryId[] {
  return (Object.keys(MEMORIES) as MemoryId[]).filter(
    (id) => MEMORIES[id].locationId === locationId,
  );
}
