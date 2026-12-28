import type { AccessoryId, OutfitId } from '../characters/types';
import type { RhythmDifficulty, RhythmVenueId } from './types';

/** How a venue launches the rhythm minigame (see scenes/RhythmScene.ts). */
export const RHYTHM_SCENE = 'rhythm_minigame';

export type RhythmMode =
  /** The song select (the venue's records or playlist). */
  | 'select'
  /** One challenge (its song, or a song select for the challenge). */
  | 'challenge'
  /** "Ver coleção de discos": browse and listen to the record collection. */
  | 'collection'
  /** "Calibrar ritmo" straight away. */
  | 'calibrate';

export interface RhythmInput {
  venueId: RhythmVenueId;
  mode: RhythmMode;
  /** Preselect this record's songs (record player: the record on the platter). */
  recordId?: string;
  trackId?: string;
  difficulty?: RhythmDifficulty;
  challengeId?: string;
  /** Babi dances along ("Dançar com Babi"). */
  withBabi: boolean;
  /** Luís as he is now (outfit and visible accessories). */
  outfit: OutfitId;
  accessories: readonly AccessoryId[];
  babiOutfit?: OutfitId;
}

/** What the venue gets back. Durable progress is already committed (once) by the scene. */
export interface RhythmOutcome {
  /** At least one song was finished. */
  completed: boolean;
  /** The last song played or listened to. */
  trackId: string | null;
  withBabi: boolean;
  /**
   * Luís and Babi danced together (the shared activity happened): a song finished with her, or
   * "Dançar com a Babi" chosen in the Coleção. Trying is enough (the author's call, 2026-12-26),
   * as from her menu and at the UBA.
   */
  danced: boolean;
  /**
   * "Ouvir com a Babi no sofá" in the Coleção: this record goes on the record player and they
   * sit on the sofa together (the venue does it, after the scene closes).
   */
  listenWithBabi?: string;
}
