// Pure data types for the character system. This file, registry.ts, spritesheet.ts and
// npcs.ts never import Phaser, so they run in unit tests.
import type { Direction } from '../overworld/world';

export type { Direction };

export type CharacterId =
  | 'luis'
  | 'babi'
  | 'sirius'
  | 'tocheco'
  | 'virgilio'
  | 'siena'
  | 'gi'
  // UBA Taverna patrons (fictional archetypes; loaded only inside the tavern)
  | 'uba_bartender'
  | 'uba_philosopher'
  | 'uba_psychologist'
  | 'uba_artist'
  | 'uba_engineer'
  | 'uba_musician'
  | 'uba_pool_player'
  | 'uba_sleepy'
  | 'uba_vampire_fan'
  // Lestat de Lioncourt: a guest at the UBA only when Luís wears a vampire outfit
  | 'uba_lestat'
  // Théâtre des Vampires cast (the secret mission, theatre/content.ts; loaded only in the theatre)
  | 'theatre_claudia'
  | 'theatre_madeleine'
  | 'theatre_santiago'
  | 'theatre_armand'
  // Annie, a friend at the UBA (from a photo the owner shared; loaded only inside the tavern)
  | 'annie'
  // Restaurante Peruano cast (fictional; loaded only inside the restaurant)
  | 'peru_chef'
  | 'peru_waiter'
  | 'peru_customer_a'
  | 'peru_customer_b'
  | 'peru_customer_c'
  | 'peru_customer_d'
  // Biblioteca da UNESP cast (fictional; loaded only inside the library)
  | 'lib_librarian'
  | 'lib_student_reader'
  | 'lib_student_sleeper'
  | 'lib_student_pc'
  | 'lib_student_walker'
  // Town (overworld) people: fictional, loaded with every map
  | 'sorveteiro'
  | 'vinheiro'
  | 'vic'
  | 'belly';

/** `default` is used by characters that only have one look. */
export type OutfitId = 'finn' | 'russian' | 'louis' | 'shower' | 'default' | 'gown' | 'frost';

export type AccessoryId = 'cap' | 'sunglasses' | 'crown';

export type CharacterKind = 'human' | 'cat';

export type AnimationName = 'idle' | 'walk';

/** Standing, sitting (legs hidden by the seat) or lying down (only the head shows). */
/** `head`: only the head shows (BMO Transit's street view: Luís's head on a little cart). */
export type Pose = 'stand' | 'sit' | 'lie' | 'head';

export interface SheetDefinition {
  /** Phaser texture key, unique per sheet. */
  key: string;
  /** Path relative to `public/`. */
  url: string;
}

export interface AccessoryDefinition {
  id: AccessoryId;
  /** Shown in the outfit menu. */
  label: string;
  /** Overlay sheet with exactly the same frame layout as the outfit sheet. */
  sheet: SheetDefinition;
  visibleByDefault: boolean;
}

export interface OutfitDefinition {
  id: OutfitId;
  label: string;
  sheet: SheetDefinition;
  accessories: AccessoryDefinition[];
  /** Narrative flags: vampire-only animations and dialogue check `vampire`. */
  traits: { vampire?: boolean };
  /** Worn only during a scene (the shower): not in the outfit menu and never saved. */
  hidden?: boolean;
}

export interface AnimationTiming {
  /** Columns inside one direction row (0..FRAMES_PER_ROW-1). */
  frames: number[];
  frameRate: number;
}

/**
 * Collision box in frame pixels, from the frame's top-left corner. It belongs to the
 * character, never to an outfit, so changing clothes can never change collisions.
 */
export interface BodyDefinition {
  width: number;
  height: number;
  offsetX: number;
  offsetY: number;
}

export interface CharacterDefinition {
  id: CharacterId;
  name: string;
  kind: CharacterKind;
  frameWidth: number;
  frameHeight: number;
  /** Pixel row (from the top) where the sprite touches the ground; becomes its origin. */
  footY: number;
  body: BodyDefinition;
  /** World pixels per second. */
  speed: number;
  defaultOutfit: OutfitId;
  outfits: OutfitDefinition[];
  animations: Record<AnimationName, AnimationTiming>;
  /** Only loaded by the scene that needs it (e.g. the tavern's patrons), not by every map. */
  lazy?: boolean;
}
