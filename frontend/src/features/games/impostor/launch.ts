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
}

/** What the UBA gets back. The match is already committed (once) by the scene. */
export interface ImpostorOutcome {
  /** Matches finished in this sitting (each one committed when it ended). */
  matches: MatchSummary[];
  /** The first win's rewards were granted now. */
  rewarded: boolean;
}
