import type { SaveData } from '../state/save';
import { trackById } from './tracks';
import type { RecordCondition, RecordDefinition, RecordStatus } from './types';

/**
 * "Coleção de Discos" (data + derived status). A record is:
 * - discovered: known (seen on a shelf, heard somewhere) — the "Novo disco descoberto!" moment;
 * - collected: part of Luís's collection (it can go on the record player);
 * - listenable: one of its songs has audio here (owner files may be missing);
 * - rhythm-playable: one of its songs has a beatmap;
 * - played: one of its songs was finished in the rhythm game.
 * Only `discovered`/`collected` (and their times) are stored; the rest is derived.
 *
 * The Cabaret record uses the owner's photo and, if present, the owner's local recording.
 * Nothing about it (who gave it, when, why) is invented here.
 */

export const RECORDS: readonly RecordDefinition[] = [
  {
    id: 'passinho_de_sala',
    title: 'Passinho de Sala',
    artist: 'Trilha original',
    format: 'vinyl',
    description: 'Um disco para afastar a mesinha e dançar na sala.',
    cover: { kind: 'generated', colors: [0xe6b67d, 0xb79acc, 0x2e2a33] },
    tracks: ['passinho_de_sala'],
    discovery: { type: 'start' },
    collection: { type: 'start' },
    onShelf: true,
  },
  {
    id: 'cabaret',
    title: 'Cabaret',
    artist: 'Trilha do musical',
    format: 'vinyl',
    description: 'O disco favorito da estante.',
    cover: { kind: 'photo', url: 'personal/memories/cabaret-vinyl.jpg' },
    tracks: ['maybe_this_time'],
    discovery: { type: 'start' },
    collection: { type: 'start' },
    memoryRefs: ['cabaret_vinyl'],
    onShelf: true,
  },
  {
    id: 'lover_you_shouldve_come_over',
    title: "Lover, You Should've Come Over",
    artist: 'Jeff Buckley',
    format: 'vinyl',
    description: 'Uma das músicas da estante, para ouvir com calma.',
    cover: { kind: 'generated', colors: [0xd9c4a5, 0x5a6b8c, 0x1f2027] },
    tracks: ['lover_you_shouldve_come_over'],
    discovery: { type: 'start' },
    collection: { type: 'start' },
    onShelf: true,
  },
  {
    id: 'youll_be_back',
    title: "You'll Be Back",
    artist: 'Hamilton',
    format: 'vinyl',
    description: 'Um disco de musical, para cantar junto.',
    cover: { kind: 'generated', colors: [0x2b3a67, 0xe6b67d, 0x1d1b21] },
    tracks: ['youll_be_back'],
    discovery: { type: 'start' },
    collection: { type: 'start' },
    onShelf: true,
  },
  {
    id: 'lithium',
    title: 'Lithium',
    artist: 'Nirvana',
    format: 'vinyl',
    description: 'Um disco de rock, para ouvir alto.',
    cover: { kind: 'generated', colors: [0x8baecf, 0xf3dfb2, 0x282432] },
    tracks: ['lithium'],
    discovery: { type: 'start' },
    collection: { type: 'start' },
    onShelf: true,
  },
  {
    id: 'science_fiction_double_feature',
    title: 'Science Fiction/Double Feature',
    artist: 'The Rocky Horror Picture Show',
    format: 'vinyl',
    description: 'Um disco de musical, para uma sessão dupla.',
    cover: { kind: 'generated', colors: [0xc8553d, 0xf3dfb2, 0x1d1b21] },
    tracks: ['science_fiction_double_feature'],
    discovery: { type: 'start' },
    collection: { type: 'start' },
    onShelf: true,
  },
  {
    id: 'domingo',
    title: 'Disco de domingo',
    artist: 'Sem capa',
    format: 'vinyl',
    description: 'Um disco sem capa, para manhãs lentas.',
    cover: { kind: 'generated', colors: [0xf3dfb2, 0x91bfa9, 0x3d3549] },
    tracks: [],
    discovery: { type: 'start' },
    collection: { type: 'start' },
    onShelf: true,
  },
  {
    id: 'chuva',
    title: 'Disco para dias de chuva',
    artist: 'Sem capa',
    format: 'vinyl',
    description: 'Combina com janela embaçada e café.',
    cover: { kind: 'generated', colors: [0x8baecf, 0x5a6b8c, 0x282432] },
    tracks: [],
    discovery: { type: 'start' },
    collection: { type: 'start' },
    onShelf: true,
  },
  {
    id: 'noites_na_uba',
    title: 'Noites no UBA',
    artist: 'Trilha original',
    format: 'vinyl',
    description: 'As músicas da caixinha de som do UBA, agora em vinil.',
    cover: { kind: 'generated', colors: [0xc8553d, 0xe6b67d, 0x1d2b2a] },
    tracks: ['noite_na_uba', 'forro_do_patio'],
    discovery: { type: 'heard_at', venueId: 'uba_taverna_music' },
    collection: { type: 'venue_session', venueId: 'uba_taverna_music' },
    onShelf: true,
  },
  {
    id: 'gravacoes_do_luis',
    title: 'Gravações do Luís',
    artist: 'Luís, ao violão',
    format: 'recording',
    description: 'Uma gravação caseira, guardada com carinho.',
    cover: { kind: 'generated', colors: [0x91bfa9, 0xf3dfb2, 0x2e2a33] },
    tracks: ['all_gummed_up_inside'],
    discovery: { type: 'memory', memoryId: 'shower_song' },
    collection: { type: 'memory', memoryId: 'shower_song' },
    memoryRefs: ['shower_song'],
    onShelf: false,
  },
];

/**
 * The sleeve drawn for a song that is on no record (the UBA's own songs): a plain generated
 * cover in the courtyard's colours. Never part of the collection.
 */
export function sleeveFor(trackId: string): RecordDefinition {
  return {
    id: `sleeve_${trackId}`,
    title: '',
    artist: '',
    format: 'vinyl',
    description: '',
    cover: { kind: 'generated', colors: [0xe6b67d, 0xc8553d, 0x1d2b2a] },
    tracks: [trackId],
    discovery: { type: 'start' },
    collection: { type: 'start' },
    onShelf: false,
  };
}

export function recordById(id: string | null | undefined): RecordDefinition | undefined {
  return RECORDS.find((r) => r.id === id);
}

export function conditionMet(d: Readonly<SaveData>, c: RecordCondition): boolean {
  switch (c.type) {
    case 'start':
      return true;
    case 'memory':
      return Boolean(d.memories[c.memoryId]);
    case 'track_completed':
      return (d.rhythm.tracks[c.trackId]?.completions ?? 0) > 0;
    case 'venue_session':
      return (d.rhythm.venues[c.venueId] ?? 0) > 0;
    case 'heard_at':
      return d.rhythm.heard.includes(c.venueId);
  }
}

/**
 * Brings `records` up to date with the save (idempotent). Returns the ids that became
 * discovered or collected now. Records that start in the collection are never "announced".
 */
export function refreshRecords(
  d: SaveData,
  at = new Date().toISOString(),
): { discovered: string[]; collected: string[] } {
  const out = { discovered: [] as string[], collected: [] as string[] };
  const r = d.rhythm.records;
  for (const rec of RECORDS) {
    const collect = conditionMet(d, rec.collection);
    const discover = collect || conditionMet(d, rec.discovery);
    if (discover && !r.discovered[rec.id]) {
      r.discovered[rec.id] = at;
      if (rec.discovery.type === 'start') {
        if (!r.announced.includes(rec.id)) r.announced.push(rec.id);
      } else out.discovered.push(rec.id);
    }
    if (collect && !r.collected[rec.id]) {
      r.collected[rec.id] = at;
      if (rec.collection.type !== 'start') out.collected.push(rec.id);
    }
  }
  return out;
}

/** Discovered records whose "Novo disco descoberto!" was not shown yet. */
export function pendingAnnouncements(d: Readonly<SaveData>): string[] {
  return RECORDS.filter(
    (rec) => d.rhythm.records.discovered[rec.id] && !d.rhythm.records.announced.includes(rec.id),
  ).map((rec) => rec.id);
}

/** Marks the notice as shown (idempotent). True the first time. */
export function announceRecord(d: SaveData, id: string): boolean {
  if (d.rhythm.records.announced.includes(id)) return false;
  d.rhythm.records.announced.push(id);
  return true;
}

/**
 * Derived status. `audioAvailable(url)`: whether an owner file exists here (game files always
 * do); `beatmapAvailable(trackId)`: whether a beatmap could be loaded (defaults: any listed).
 */
export function recordStatus(
  d: Readonly<SaveData>,
  rec: RecordDefinition,
  availability: {
    audioAvailable?: (url: string) => boolean;
    beatmapAvailable?: (trackId: string) => boolean;
  } = {},
): RecordStatus {
  const tracks = rec.tracks.map(trackById).filter((t) => t !== undefined);
  const audio = (url: string, personal?: boolean) =>
    !personal || (availability.audioAvailable?.(url) ?? false);
  const listenable = tracks.some((t) => audio(t.audio.url, t.audio.personal));
  const rhythmPlayable = tracks.some(
    (t) =>
      audio(t.audio.url, t.audio.personal) &&
      Object.keys(t.beatmaps).length > 0 &&
      (availability.beatmapAvailable?.(t.id) ?? t.origin === 'original'),
  );
  return {
    discovered: Boolean(d.rhythm.records.discovered[rec.id]) || conditionMet(d, rec.discovery),
    collected: Boolean(d.rhythm.records.collected[rec.id]) || conditionMet(d, rec.collection),
    listenable,
    rhythmPlayable,
    played: rec.tracks.some((id) => (d.rhythm.tracks[id]?.completions ?? 0) > 0),
  };
}

/** The records Luís has, in collection order. */
export function collectedRecords(d: Readonly<SaveData>): RecordDefinition[] {
  return RECORDS.filter((rec) => recordStatus(d, rec).collected);
}
