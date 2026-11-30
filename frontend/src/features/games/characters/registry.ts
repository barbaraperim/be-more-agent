import type {
  AnimationName,
  AnimationTiming,
  CharacterDefinition,
  CharacterId,
  OutfitDefinition,
  OutfitId,
  SheetDefinition,
} from './types';

/**
 * The cast. Art lives in `public/assets/games/sprites/characters/`; this file only
 * describes it. Swapping in final artwork means replacing the PNGs with sheets of the same
 * frame size and layout (see spritesheet.ts) — no code changes.
 */
const BASE = 'assets/games/sprites/characters';

// Humans: 16x24 frames, feet on the bottom row (same scale as the 16 px tiles).
const HUMAN = { frameWidth: 16, frameHeight: 24, footY: 24 } as const;
const HUMAN_BODY = { width: 10, height: 7, offsetX: 3, offsetY: 17 } as const;
// Cats: 16x16 frames.
const CAT = { frameWidth: 16, frameHeight: 16, footY: 16 } as const;
const CAT_BODY = { width: 10, height: 5, offsetX: 3, offsetY: 11 } as const;

const HUMAN_ANIMATIONS: Record<AnimationName, AnimationTiming> = {
  idle: { frames: [0], frameRate: 1 },
  walk: { frames: [1, 2, 3, 0], frameRate: 8 },
};
const CAT_ANIMATIONS: Record<AnimationName, AnimationTiming> = {
  idle: { frames: [0], frameRate: 1 },
  walk: { frames: [1, 2, 3, 0], frameRate: 10 },
};

function sheet(key: string, path: string): SheetDefinition {
  return { key: `char-${key}`, url: `${BASE}/${path}` };
}

function single(id: CharacterId, path: string, extra: Partial<OutfitDefinition> = {}) {
  return {
    id: 'default',
    label: 'Default',
    sheet: sheet(id, path),
    accessories: [],
    traits: {},
    ...extra,
  } satisfies OutfitDefinition;
}

/** A tavern patron or restaurant NPC: one generated sheet, loaded only by its own scene.
 * `path` is relative to the characters folder without `/walk.png` (e.g. `uba/bartender`). */
function patron(id: CharacterId, name: string, path: string): CharacterDefinition {
  return {
    id,
    name,
    kind: 'human',
    ...HUMAN,
    body: HUMAN_BODY,
    speed: 46,
    defaultOutfit: 'default',
    animations: HUMAN_ANIMATIONS,
    outfits: [single(id, `${path}/walk.png`)],
    lazy: true,
  };
}

export const CHARACTERS: Readonly<Record<CharacterId, CharacterDefinition>> = {
  luis: {
    id: 'luis',
    name: 'Luís',
    kind: 'human',
    ...HUMAN,
    body: HUMAN_BODY,
    speed: 84,
    defaultOutfit: 'finn',
    animations: HUMAN_ANIMATIONS,
    outfits: [
      {
        id: 'finn',
        label: 'Aventureiro',
        sheet: sheet('luis-finn', 'luis/finn/walk.png'),
        accessories: [],
        traits: {},
      },
      {
        id: 'russian',
        label: 'Vampiro russo',
        sheet: sheet('luis-russian', 'luis/russian/walk.png'),
        accessories: [
          {
            id: 'cap',
            label: 'Boné',
            sheet: sheet('luis-russian-cap', 'luis/russian/cap.png'),
            visibleByDefault: false,
          },
          {
            id: 'sunglasses',
            label: 'Óculos escuros',
            sheet: sheet('luis-russian-sunglasses', 'luis/russian/sunglasses.png'),
            visibleByDefault: false,
          },
        ],
        traits: { vampire: true },
      },
    ],
  },
  babi: {
    id: 'babi',
    name: 'Princesa Babi',
    kind: 'human',
    ...HUMAN,
    body: HUMAN_BODY,
    speed: 72,
    defaultOutfit: 'default',
    animations: HUMAN_ANIMATIONS,
    outfits: [
      single('babi', 'babi/walk.png', {
        accessories: [
          {
            id: 'crown',
            label: 'Coroa',
            sheet: sheet('babi-crown', 'babi/crown.png'),
            visibleByDefault: false,
          },
        ],
      }),
    ],
  },
  sirius: {
    id: 'sirius',
    name: 'Sirius',
    kind: 'cat',
    ...CAT,
    body: CAT_BODY,
    speed: 60,
    defaultOutfit: 'default',
    animations: CAT_ANIMATIONS,
    outfits: [single('sirius', 'cats/sirius/walk.png')],
  },
  tocheco: {
    id: 'tocheco',
    name: 'Tocheco',
    kind: 'cat',
    ...CAT,
    body: CAT_BODY,
    speed: 70,
    defaultOutfit: 'default',
    animations: CAT_ANIMATIONS,
    outfits: [single('tocheco', 'cats/tocheco/walk.png')],
  },
  virgilio: {
    id: 'virgilio',
    name: 'Virgílio',
    kind: 'cat',
    ...CAT,
    body: CAT_BODY,
    speed: 55,
    defaultOutfit: 'default',
    animations: CAT_ANIMATIONS,
    outfits: [single('virgilio', 'cats/virgilio/walk.png')],
  },
  uba_bartender: patron('uba_bartender', 'Atendente', 'uba/bartender'),
  uba_philosopher: patron('uba_philosopher', 'Estudante de Filosofia', 'uba/philosopher'),
  uba_psychologist: patron('uba_psychologist', 'Estudante de Psicologia', 'uba/psychologist'),
  uba_artist: patron('uba_artist', 'Estudante de Artes', 'uba/artist'),
  uba_engineer: patron('uba_engineer', 'Estudante de Engenharia', 'uba/engineer'),
  uba_musician: patron('uba_musician', 'Musicista', 'uba/musician'),
  uba_pool_player: patron('uba_pool_player', 'Mestre da Sinuca', 'uba/pool_player'),
  uba_sleepy: patron('uba_sleepy', 'Estudante Sonolento', 'uba/sleepy'),
  uba_vampire_fan: patron('uba_vampire_fan', 'Fã de Vampiros', 'uba/vampire_fan'),
  peru_chef: patron('peru_chef', 'Chef', 'peru/chef'),
  peru_waiter: patron('peru_waiter', 'Garçom', 'peru/waiter'),
  peru_customer_a: patron('peru_customer_a', 'Cliente', 'peru/customer_a'),
  peru_customer_b: patron('peru_customer_b', 'Cliente', 'peru/customer_b'),
  peru_customer_c: patron('peru_customer_c', 'Cliente', 'peru/customer_c'),
  peru_customer_d: patron('peru_customer_d', 'Cliente', 'peru/customer_d'),
  lib_librarian: patron('lib_librarian', 'Bibliotecária', 'unesp/librarian'),
  lib_student_reader: patron('lib_student_reader', 'Estudante', 'unesp/student_reader'),
  lib_student_sleeper: patron('lib_student_sleeper', 'Estudante', 'unesp/student_sleeper'),
  lib_student_pc: patron('lib_student_pc', 'Estudante', 'unesp/student_pc'),
  lib_student_walker: patron('lib_student_walker', 'Estudante', 'unesp/student_walker'),
};

export const CHARACTER_IDS = Object.keys(CHARACTERS) as CharacterId[];

/** Characters every map loads; lazy ones (tavern patrons, restaurant cast) load with their scene. */
export const CORE_CHARACTER_IDS = CHARACTER_IDS.filter((id) => !CHARACTERS[id].lazy);

export function isCharacterId(value: unknown): value is CharacterId {
  return typeof value === 'string' && value in CHARACTERS;
}

export function getOutfit(character: CharacterDefinition, outfitId: OutfitId): OutfitDefinition {
  const outfit = character.outfits.find((o) => o.id === outfitId);
  if (!outfit) throw new Error(`Character "${character.id}" has no outfit "${outfitId}"`);
  return outfit;
}

/** Every sheet a character needs loaded: outfits and accessory overlays. */
export function sheetsOf(character: CharacterDefinition): SheetDefinition[] {
  return character.outfits.flatMap((o) => [o.sheet, ...o.accessories.map((a) => a.sheet)]);
}
