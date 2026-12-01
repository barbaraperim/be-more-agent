import type { RhythmDifficulty, RhythmTrackDefinition } from './types';

/**
 * Songs (data). Two kinds:
 *
 * - `original`: composed for the game by game-design/generator/rhythm_music.py, with beatmaps
 *   derived from the score. Their files are in public/assets (version-controlled).
 * - `owner`: the owner's own files in public/personal/. Commercial songs (personal/music/)
 *   stay local (git-ignored); the rest is version-controlled by the owner's choice.
 *   They may be missing: the game works without them. Listening needs only the audio; the
 *   rhythm game also needs a beatmap in personal/rhythm/ — an automatic draft
 *   (game-design/generator/rhythm_draft.py) refined in the dev editor (docs/rhythm.md).
 *   Never a beatmap for a personal recording (All Gummed Up Inside), never a download.
 */

const AUDIO = 'assets/games/audio/rhythm';
const MAPS = 'assets/games/rhythm';

function maps(
  id: string,
  difficulties: readonly RhythmDifficulty[],
): Partial<Record<RhythmDifficulty, string>> {
  return Object.fromEntries(difficulties.map((d) => [d, `${MAPS}/${id}/${d}.json`]));
}

const ALL: readonly RhythmDifficulty[] = ['tranquilo', 'animado', 'insano'];

/** The owner's charts (personal/rhythm/): automatic drafts and/or dev-editor work. */
function personalMaps(id: string): Partial<Record<RhythmDifficulty, string>> {
  return Object.fromEntries(ALL.map((d) => [d, `personal/rhythm/${id}/${d}.json`]));
}

export const TRACKS: readonly RhythmTrackDefinition[] = [
  {
    id: 'passinho_de_sala',
    title: 'Passinho de Sala',
    artist: 'Trilha original',
    durationMs: 67800,
    bpm: 100,
    audio: { key: 'rhythm-passinho_de_sala', url: `${AUDIO}/passinho_de_sala.ogg` },
    beatmaps: maps('passinho_de_sala', ALL),
    preview: { startMs: 24000, durationMs: 12000 },
    origin: 'original',
  },
  {
    id: 'noite_na_uba',
    title: 'Noite no UBA',
    artist: 'Trilha original',
    durationMs: 65215,
    bpm: 104,
    audio: { key: 'rhythm-noite_na_uba', url: `${AUDIO}/noite_na_uba.ogg` },
    beatmaps: maps('noite_na_uba', ALL),
    preview: { startMs: 23077, durationMs: 12000 },
    origin: 'original',
  },
  {
    id: 'forro_do_patio',
    title: 'Forró do Pátio',
    artist: 'Trilha original',
    durationMs: 73820,
    bpm: 118,
    audio: { key: 'rhythm-forro_do_patio', url: `${AUDIO}/forro_do_patio.ogg` },
    beatmaps: maps('forro_do_patio', ALL),
    preview: { startMs: 20339, durationMs: 12000 },
    origin: 'original',
  },
  {
    // "Maybe This Time", from Cabaret: the owner's own local file (personal/README.md), an
    // excerpt (1:15 to the end: the final build-up). Charted by rhythm_draft.py
    // (personal/rhythm/); listening only if those files are missing.
    id: 'maybe_this_time',
    title: 'Maybe This Time',
    artist: 'Cabaret',
    durationMs: 113842,
    audio: {
      key: 'personal-maybe-this-time',
      url: 'personal/music/maybe-this-time.mp3',
      personal: true,
    },
    beatmaps: personalMaps('maybe_this_time'),
    memoryRefs: ['cabaret_vinyl'],
    origin: 'owner',
  },
  {
    // Jeff Buckley: the owner's own local file, an excerpt (4:48 to the end). Charted like
    // Maybe This Time.
    id: 'lover_you_shouldve_come_over',
    title: "Lover, You Should've Come Over",
    artist: 'Jeff Buckley',
    durationMs: 116454,
    audio: {
      key: 'personal-lover-you-shouldve-come-over',
      url: 'personal/music/lover-you-shouldve-come-over.mp3',
      personal: true,
    },
    beatmaps: personalMaps('lover_you_shouldve_come_over'),
    origin: 'owner',
  },
  {
    // Hamilton: the owner's own local file (an excerpt). Draft-charted by rhythm_draft.py.
    id: 'youll_be_back',
    title: "You'll Be Back",
    artist: 'Hamilton',
    durationMs: 120000,
    audio: {
      key: 'personal-youll-be-back',
      url: 'personal/music/youll-be-back.mp3',
      personal: true,
    },
    beatmaps: personalMaps('youll_be_back'),
    origin: 'owner',
  },
  {
    // Nirvana: the owner's own local file (an excerpt). Draft-charted by rhythm_draft.py.
    id: 'lithium',
    title: 'Lithium',
    artist: 'Nirvana',
    durationMs: 125000,
    audio: {
      key: 'personal-lithium',
      url: 'personal/music/lithium.mp3',
      personal: true,
    },
    beatmaps: personalMaps('lithium'),
    origin: 'owner',
  },
  {
    // The Rocky Horror Picture Show: the owner's own local file (an excerpt). Draft-charted by rhythm_draft.py.
    id: 'science_fiction_double_feature',
    title: 'Science Fiction/Double Feature',
    artist: 'The Rocky Horror Picture Show',
    durationMs: 120000,
    audio: {
      key: 'personal-science-fiction-double-feature',
      url: 'personal/music/science-fiction-double-feature.mp3',
      personal: true,
    },
    beatmaps: personalMaps('science_fiction_double_feature'),
    origin: 'owner',
  },
  {
    // UBA only (the owner's local file; no record, never on the record player).
    id: 'ela_e_profissional',
    title: 'Ela É Profissional',
    artist: 'GP da ZL feat. MC Jhey',
    durationMs: 136719,
    audio: {
      key: 'personal-ela-e-profissional',
      url: 'personal/music/ela-e-profissional.mp3',
      personal: true,
    },
    beatmaps: personalMaps('ela_e_profissional'),
    origin: 'owner',
  },
  {
    // UBA only (the owner's local file; no record, never on the record player).
    id: 'bolhas_makiavelicas',
    title: 'Bolhas Makiavélicas',
    artist: 'Funk',
    durationMs: 115421,
    audio: {
      key: 'personal-bolhas-makiavelicas',
      url: 'personal/music/bolhas-makiavelicas.mp3',
      personal: true,
    },
    beatmaps: personalMaps('bolhas_makiavelicas'),
    origin: 'owner',
  },
  {
    // UBA only (the owner's local file; no record, never on the record player). Excerpt: the first 2:00.
    id: 'medo_do_escuro',
    title: 'Medo do Escuro',
    artist: 'Falamansa',
    durationMs: 120000,
    audio: {
      key: 'personal-medo-do-escuro',
      url: 'personal/music/medo-do-escuro.mp3',
      personal: true,
    },
    beatmaps: personalMaps('medo_do_escuro'),
    origin: 'owner',
  },
  {
    // Luís singing (the owner's recording). Only ever listened to: never charted, never
    // synthesised or recreated.
    id: 'all_gummed_up_inside',
    title: 'All Gummed Up Inside',
    artist: 'Luís, ao violão',
    durationMs: 0,
    audio: {
      key: 'personal-luis-song',
      url: 'personal/memories/all-gummed-up-inside.mp3',
      personal: true,
    },
    beatmaps: {},
    memoryRefs: ['shower_song'],
    origin: 'owner',
  },
];

export function trackById(id: string | null | undefined): RhythmTrackDefinition | undefined {
  return TRACKS.find((t) => t.id === id);
}

/** Difficulties a track offers (by its beatmap list; availability is checked when loading). */
export function trackDifficulties(t: RhythmTrackDefinition): RhythmDifficulty[] {
  return ALL.filter((d) => Boolean(t.beatmaps[d]));
}

export function formatDuration(ms: number): string {
  if (!ms) return '--:--';
  const s = Math.round(ms / 1000);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

/** Metronome and countdown (original, generated). */
export const RHYTHM_SOUNDS = {
  tick: { key: 'rhythm-tick', url: `${AUDIO}/tick.wav` },
  accent: { key: 'rhythm-tick-accent', url: `${AUDIO}/tick-accent.wav` },
} as const;
