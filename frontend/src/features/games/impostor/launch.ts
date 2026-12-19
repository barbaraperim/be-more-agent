import type { OutfitId } from '../characters/types';
import type { Guests, MatchSummary, Role } from './types';

/** How the UBA launches O Impostor do UBA (scenes/ImpostorScene.ts). */
export const IMPOSTOR_SCENE = 'impostor_minigame';

export interface ImpostorInput {
  /** Luís as he is now. */
  outfit: OutfitId;
  babiOutfit?: OutfitId;
  /** Luís is dressed as a vampire: Lestat takes a chair (impostor/guests.ts). */
  vampire: boolean;
  /** Dev only (`&guests=annie,vic,lestat`): the same three guests every match. */
  guests?: Guests;
  /** The first time: Babi's invitation and the rules offer. */
  firstTime: boolean;
  /** Dev only (`?impostor=1&seed=42&role=impostor`): a reproducible match. */
  seed?: number;
  luisRole?: Role;
  /** "Afeto" may be drawn (after the main story). */
  postgame: boolean;
  /**
   * Lestat's first line at the table, chosen by the UBA from what Luís did elsewhere
   * (discoveries/content.ts, spot `impostor_lestat_entrance`). Said instead of his usual line.
   */
  lestatEntrance?: LestatEntrance;
}

export interface LestatEntrance {
  /** The discovery's id. */
  id: string;
  /** A one-time line: recorded with the first match committed (never on leaving early). */
  once: boolean;
  /** `who`: `lestat`, `bmo` or `luis`. */
  lines: readonly { who: string; text: string }[];
}

/** What the UBA gets back. The match is already committed (once) by the scene. */
export interface ImpostorOutcome {
  /** Matches finished in this sitting (each one committed when it ended). */
  matches: MatchSummary[];
  /** The first win's rewards were granted now. */
  rewarded: boolean;
  /** `lestatEntrance` was said. */
  entranceSaid?: boolean;
}
