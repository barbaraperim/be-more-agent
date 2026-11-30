// Pure data types of the rhythm minigame and the record collection. This folder's pure
// modules (types, beatmap, judge, clock, calibration, records, tracks, venues, challenges,
// progress, dance) never import Phaser, so they run in unit tests. See docs/rhythm.md.

/** Lane order on screen, left to right (as on the D-pad legend): ← ↓ ↑ →. */
export type RhythmLane = 'left' | 'down' | 'up' | 'right';
export const LANES: readonly RhythmLane[] = ['left', 'down', 'up', 'right'];

export type RhythmDifficulty = 'tranquilo' | 'animado' | 'insano';
export const DIFFICULTIES: readonly RhythmDifficulty[] = ['tranquilo', 'animado', 'insano'];

export type RhythmNoteType = 'tap' | 'hold';

/** One note of a beatmap: hit `lane` at `timeMs` (song time); a hold is kept down for `durationMs`. */
export interface RhythmNote {
  timeMs: number;
  lane: RhythmLane;
  type: RhythmNoteType;
  /** Holds only (> 0). */
  durationMs?: number;
}

/**
 * A beatmap file (versioned JSON, one per track and difficulty). `offsetMs` shifts every note
 * (e.g. the silence at the start of an owner's recording); it is part of the chart, not the
 * player's calibration.
 */
export interface RhythmBeatmap {
  version: 1;
  trackId: string;
  difficulty: RhythmDifficulty;
  offsetMs: number;
  /** Optional, for the editor's grid. */
  bpm?: number;
  notes: RhythmNote[];
}

/** Where a track's sound comes from. Only local files; never streamed or downloaded. */
export interface RhythmAudioRef {
  /** Phaser cache key. */
  key: string;
  /** URL relative to the app (`assets/...` for game files, `personal/...` for the owner's). */
  url: string;
  /** Owner-supplied file (personal/): may be missing; the game must work without it. */
  personal?: boolean;
}

/** A song. Playable in the rhythm game only when it has audio AND a beatmap for a difficulty. */
export interface RhythmTrackDefinition {
  id: string;
  title: string;
  artist: string;
  durationMs: number;
  bpm?: number;
  audio: RhythmAudioRef;
  /** Beatmap URL per difficulty (missing difficulty = not offered). */
  beatmaps: Partial<Record<RhythmDifficulty, string>>;
  /** Short preview window (ms) for "Ouvir prévia". */
  preview?: { startMs: number; durationMs: number };
  /** Memories this song may point to (a photo, a text, a recording). Never unlocked by score. */
  memoryRefs?: readonly string[];
  /** Original music made for the game (generator), or the owner's own file. */
  origin: 'original' | 'owner';
}

/** How a record is found and becomes part of the collection (checked against the save). */
export type RecordCondition =
  | { type: 'start' }
  | { type: 'memory'; memoryId: string }
  | { type: 'track_completed'; trackId: string }
  | { type: 'venue_session'; venueId: string }
  | { type: 'heard_at'; venueId: string };

export type RecordFormat = 'vinyl' | 'mixtape' | 'recording';

export interface RecordDefinition {
  id: string;
  title: string;
  artist: string;
  format: RecordFormat;
  description: string;
  /** Cover: a generated cover (palette) or the owner's photo (`personal/...`). */
  cover:
    | { kind: 'generated'; colors: readonly [number, number, number] }
    | { kind: 'photo'; url: string };
  /** Track ids on the record (listenable when their audio exists). */
  tracks: readonly string[];
  /** Becomes known ("discovered") / joins the collection ("collected"). */
  discovery: RecordCondition;
  collection: RecordCondition;
  memoryRefs?: readonly string[];
  /** Placed on the record player in Babi's apartment (vinyls); else only in the collection. */
  onShelf: boolean;
}

/** Derived state of a record (never stored as such). */
export interface RecordStatus {
  discovered: boolean;
  collected: boolean;
  /** At least one of its tracks has (game or available personal) audio. */
  listenable: boolean;
  /** At least one of its tracks has a beatmap. */
  rhythmPlayable: boolean;
  /** At least one of its tracks was completed in the rhythm game. */
  played: boolean;
}

/** Persistent record collection progress (save `rhythm`). */
export interface RecordCollectionProgress {
  /** Record id → ISO time it joined the collection. */
  collected: Record<string, string>;
  /** "Novo disco descoberto!" already shown, by record id. */
  announced: string[];
}

export type RhythmVenueId = 'golden_park_record_player' | 'uba_taverna_music';

export interface RhythmVenueDefinition {
  id: RhythmVenueId;
  /** Title over the song select ("Dançando na sala"). */
  title: string;
  /** The world scene it is launched from. */
  scene: string;
  /** The background the rhythm scene draws. */
  stage: 'living_room' | 'uba_courtyard';
  /** `collection`: the records Luís owns; `playlist`: the venue's fixed list. */
  source: 'collection' | 'playlist';
  /** Playlist venues: their tracks. */
  playlist?: readonly string[];
  /** Companion shared activity of this venue. */
  sharedActivityId: string;
  /** Patrons that may dance, clap or cheer in the background. */
  audience?: readonly string[];
}

export type RhythmJudgment = 'perfeito' | 'otimo' | 'bom' | 'errou';
export const JUDGMENTS: readonly RhythmJudgment[] = ['perfeito', 'otimo', 'bom', 'errou'];

/** Live state of one performance. Runtime only: never persisted, never resumed. */
export interface RhythmSession {
  id: string;
  trackId: string;
  difficulty: RhythmDifficulty;
  venueId: RhythmVenueId;
  withBabi: boolean;
  challengeId: string | null;
  startedAt: number;
}

export type RhythmClass = 'dancar' | 'mandou_bem' | 'que_ritmo' | 'estrela';

export interface RhythmResult {
  sessionId: string;
  trackId: string;
  difficulty: RhythmDifficulty;
  venueId: RhythmVenueId;
  score: number;
  /** 0–1, weighted by judgment. */
  accuracy: number;
  maxCombo: number;
  counts: Record<RhythmJudgment, number>;
  /** Holds kept until their end / all holds. */
  holds: { completed: number; total: number };
  notes: number;
  className: RhythmClass;
  /** The whole song was played (not quit). */
  completed: boolean;
  withBabi: boolean;
  challengeId: string | null;
}

/** Best of one track at one difficulty (save). */
export interface RhythmBest {
  score: number;
  accuracy: number;
  maxCombo: number;
  className: RhythmClass;
}
