import type { CharacterId } from '../characters/types';

/**
 * The cats of Be More Affection, as data (pure). Sprites come from the character registry
 * (`characterId`); behaviour from a profile (profiles.ts); what the Catedex can tell about
 * each cat from its knowledge entries. Appearance and habitat follow the existing sprites
 * and maps. Personality traits are the owner's words: nothing about the real cats is invented
 * here.
 *
 * To add a cat or a knowledge entry, see docs/companions.md.
 */

export type CatId = 'sirius' | 'tocheco' | 'virgilio' | 'siena';

/** Runtime cat states (what Luís can see a cat doing). */
export type CatStateId =
  | 'idle'
  | 'wandering'
  | 'sleeping'
  | 'sitting'
  | 'stretching'
  | 'grooming'
  | 'exploring'
  | 'eating'
  | 'playing'
  | 'observing'
  | 'approaching'
  | 'following'
  | 'receiving_affection'
  | 'hiding'
  | 'returning';

export type KnowledgeCategory =
  'appearance' | 'personality' | 'behavior' | 'habitat' | 'favorite_activity' | 'memory';

export type CatInteraction = 'pet' | 'play' | 'treat' | 'observe';

/** How a knowledge entry is unlocked. */
export type KnowledgeUnlock =
  | { kind: 'register' }
  | { kind: 'observe'; state: CatStateId }
  | { kind: 'interaction'; interaction: Exclude<CatInteraction, 'observe'> }
  /** Seen resting at a CatSpot whose `near` is this (sofa, bed, window, bookshelf...). */
  | { kind: 'resting_at'; near: string }
  /** Owner-scripted (a story event calls `unlockKnowledge`). */
  | { kind: 'scripted' };

export interface KnowledgeEntry {
  id: string;
  category: KnowledgeCategory;
  /** Null = the owner has not written it yet: always shown as a placeholder. */
  text: string | null;
  unlock: KnowledgeUnlock;
}

export interface CatPhoto {
  /** Under `public/personal/` (loaded on demand, never sent anywhere). */
  url: string;
  alt: string;
}

export interface CatDefinition {
  id: CatId;
  /** Catedex number (#001...). */
  number: number;
  characterId: CharacterId;
  name: string;
  habitat: {
    /** Scene key of the map it lives in: the only map where it appears. */
    scene: string;
    /** Shown in the Catedex. */
    label: string;
  };
  appearance: { fur: string; eyes: string };
  /**
   * Personality lines shown from the start (optional). Traits Luís discovers over time are
   * `personality` knowledge entries instead.
   */
  personality: readonly string[];
  profileId: string;
  knowledge: readonly KnowledgeEntry[];
  photo?: CatPhoto;
  /** Optional animation keys per state; missing ones fall back to simple effects. */
  animations?: Partial<Record<CatStateId, string>>;
  /** Hidden completely from the Catedex until registered. */
  secret?: boolean;
  /** A she-cat: game lines use the feminine ("Vista", "registrada", "sentada"). */
  feminine?: boolean;
}

function observed(cat: CatId, state: CatStateId, text: string): KnowledgeEntry {
  return {
    id: `${cat}_seen_${state}`,
    category: 'behavior',
    text,
    unlock: { kind: 'observe', state },
  };
}

function restingAt(cat: CatId, near: string, text: string): KnowledgeEntry {
  return {
    id: `${cat}_rests_${near}`,
    category: 'habitat',
    text,
    unlock: { kind: 'resting_at', near },
  };
}

/** Entries every cat has: what Luís sees for himself in the game. */
function common(cat: CatId, home: string, feminine = false): KnowledgeEntry[] {
  const seen = feminine ? 'Vista' : 'Visto';
  return [
    { id: `${cat}_home`, category: 'habitat', text: home, unlock: { kind: 'register' } },
    observed(cat, 'sleeping', `${seen} tirando uma soneca.`),
    observed(cat, 'grooming', `${seen} se lambendo com toda a calma.`),
    observed(cat, 'stretching', `${seen} se espreguiçando.`),
    observed(cat, 'observing', `${seen} observando Luís de longe.`),
    observed(cat, 'eating', `${seen} comendo no seu pote.`),
    {
      id: `${cat}_played`,
      category: 'favorite_activity',
      text: 'Brincou com Luís.',
      unlock: { kind: 'interaction', interaction: 'play' },
    },
    {
      id: `${cat}_treat`,
      category: 'favorite_activity',
      text: 'Aceitou um petisco das mãos de Luís.',
      unlock: { kind: 'interaction', interaction: 'treat' },
    },
  ];
}

/** A personality trait (the owner's words), revealed by what Luís lives with the cat. */
function trait(id: string, text: string, unlock: KnowledgeUnlock): KnowledgeEntry {
  return { id, category: 'personality', text, unlock };
}

/**
 * Something Luís lived with the cat in the game (a cross-system discovery unlocks it): what
 * happened, never a claim about the real cat.
 */
function lived(id: string, text: string): KnowledgeEntry {
  return { id, category: 'behavior', text, unlock: { kind: 'scripted' } };
}

function appearanceEntry(cat: CatId, text: string): KnowledgeEntry {
  return { id: `${cat}_appearance`, category: 'appearance', text, unlock: { kind: 'register' } };
}

export const CATS: Readonly<Record<CatId, CatDefinition>> = {
  sirius: {
    id: 'sirius',
    number: 1,
    characterId: 'sirius',
    name: 'Sirius',
    habitat: { scene: 'babi_apartment_interior', label: 'Golden Park' },
    appearance: { fur: 'Pelagem preta', eyes: 'Olhos verde-amarelados' },
    personality: [],
    profileId: 'sirius',
    knowledge: [
      appearanceEntry('sirius', 'Pelagem preta e olhos verde-amarelados.'),
      ...common('sirius', 'Mora no apartamento da Princesa Babi.'),
      trait('sirius_playful', 'Agitado e serelepe: quer brincar sempre.', {
        kind: 'interaction',
        interaction: 'play',
      }),
      trait('sirius_scratches', 'Quando a brincadeira esquenta, arranha e arranca pedaço.', {
        kind: 'scripted',
      }),
      restingAt('sirius', 'sofa', 'Visto descansando no sofá.'),
      restingAt('sirius', 'bed', 'Visto descansando na cama.'),
      restingAt('sirius', 'bookshelf', 'Visto descansando perto da estante.'),
      restingAt('sirius', 'record_player', 'Visto descansando perto do toca-discos.'),
      restingAt('sirius', 'private_balcony', 'Visto descansando na sacada.'),
      // What Luís lived with him (docs/discoveries.md, Cadeia D): a game event, not a trait.
      lived('sirius_hideout', 'Luís achou o esconderijo dele embaixo da estante.'),
    ],
    photo: { url: 'personal/cats/sirius.jpg', alt: 'Foto do Sirius' },
  },
  tocheco: {
    id: 'tocheco',
    number: 2,
    characterId: 'tocheco',
    name: 'Tocheco',
    habitat: { scene: 'luis_apartment_interior', label: 'Residencial Up Club' },
    appearance: { fur: 'Tigrado, com o peito branco', eyes: 'Olhos verde-amarelados' },
    personality: [],
    profileId: 'tocheco',
    knowledge: [
      appearanceEntry('tocheco', 'Tigrado, com o peito branco e olhos verde-amarelados.'),
      ...common('tocheco', 'Mora no apartamento do Guerreiro Luís.'),
      trait('tocheco_calm', 'De boa, na dele.', { kind: 'register' }),
      trait('tocheco_people', 'Se dá bem com humanos.', {
        kind: 'interaction',
        interaction: 'pet',
      }),
      trait('tocheco_avoids_virgilio', 'Não tolera muito bem a carência do Virgílio.', {
        kind: 'scripted',
      }),
      restingAt('tocheco', 'sofa', 'Visto descansando no sofá.'),
      restingAt('tocheco', 'bed', 'Visto descansando na cama.'),
      restingAt('tocheco', 'balcony', 'Visto descansando na sacada.'),
      restingAt('tocheco', 'bathroom', 'Visto descansando no tapetinho do banheiro.'),
      lived('tocheco_quiet_spot', 'Dividiu com Luís o cantinho da sacada.'),
    ],
    photo: { url: 'personal/cats/tocheco.jpg', alt: 'Foto do Tocheco' },
  },
  virgilio: {
    id: 'virgilio',
    number: 3,
    characterId: 'virgilio',
    name: 'Virgílio',
    habitat: { scene: 'luis_apartment_interior', label: 'Residencial Up Club' },
    appearance: { fur: 'Tigrado cinza', eyes: 'Olhos azuis' },
    personality: [],
    profileId: 'virgilio',
    knowledge: [
      appearanceEntry('virgilio', 'Tigrado cinza, de olhos azuis.'),
      ...common('virgilio', 'Mora no apartamento do Guerreiro Luís.'),
      trait('virgilio_shy', 'Muito assustado: precisa ser conquistado.', { kind: 'scripted' }),
      trait('virgilio_won_over', 'Carente: depois de conquistado, ama carinho.', {
        kind: 'scripted',
      }),
      restingAt('virgilio', 'sofa', 'Visto descansando no sofá.'),
      restingAt('virgilio', 'bed', 'Visto descansando na cama.'),
      restingAt('virgilio', 'balcony', 'Visto descansando na sacada.'),
      restingAt('virgilio', 'bathroom', 'Visto descansando no tapetinho do banheiro.'),
      lived('virgilio_stays', 'Ficou quietinho com Luís, sem fugir.'),
    ],
    photo: { url: 'personal/cats/virgilio.jpg', alt: 'Foto do Virgílio' },
  },
  siena: {
    id: 'siena',
    number: 4,
    characterId: 'siena',
    name: 'Siena',
    habitat: { scene: 'babi_apartment_interior', label: 'Golden Park' },
    appearance: { fur: 'Tricolor: preto, laranja e branco', eyes: 'Olhos verde-amarelados' },
    personality: [],
    profileId: 'siena',
    knowledge: [
      appearanceEntry(
        'siena',
        'Tricolor: máscara preta, faixa branca no rosto, manchas pretas e laranja, peito e patinhas brancos, olhos verde-amarelados.',
      ),
      ...common('siena', 'Mora no apartamento da Princesa Babi. É a gata da Gi.', true),
      trait('siena_calm', 'A mais calma dos gatos.', { kind: 'register' }),
      trait('siena_soft', 'Super fofa e molinha.', { kind: 'interaction', interaction: 'pet' }),
      trait('siena_upside_down', 'Deixa virar de ponta-cabeça e fazer dela gato e sapato.', {
        kind: 'scripted',
      }),
      restingAt('siena', 'sofa', 'Vista descansando no sofá.'),
      restingAt('siena', 'bed', 'Vista descansando na cama.'),
      restingAt('siena', 'bookshelf', 'Vista descansando perto da estante.'),
      restingAt('siena', 'record_player', 'Vista descansando perto do toca-discos.'),
    ],
    // No photo: her Catedex profile shows only the pixel-art portrait (the owner's choice).
    feminine: true,
  },
};

export const CAT_IDS = Object.keys(CATS) as CatId[];

export function isCatId(id: string): id is CatId {
  return Object.prototype.hasOwnProperty.call(CATS, id);
}

export function catById(id: string): CatDefinition | undefined {
  return isCatId(id) ? CATS[id] : undefined;
}

/** A cat appears only on its habitat map (never twice, never on the street). */
export function catLivesIn(id: string, scene: string): boolean {
  return catById(id)?.habitat.scene === scene;
}

/** "Observar" line for a cat, in the feminine for a she-cat (Siena). */
export function catStateLine(state: CatStateId, feminine = false): string {
  return (feminine && CAT_STATE_LINES_FEMININE[state]) || CAT_STATE_LINES[state];
}

const CAT_STATE_LINES_FEMININE: Partial<Record<CatStateId, string>> = {
  idle: 'está parada, só existindo com elegância.',
  sitting: 'está sentada, descansando.',
};

/** Plain descriptions of what a cat is doing ("Observar"). Generic, game-observed. */
export const CAT_STATE_LINES: Readonly<Record<CatStateId, string>> = {
  idle: 'está parado, só existindo com elegância.',
  wandering: 'passeia pela casa sem pressa.',
  sleeping: 'dorme profundamente.',
  sitting: 'está sentado, descansando.',
  stretching: 'se espreguiça bem devagar.',
  grooming: 'se lambe com toda a calma.',
  exploring: 'explora um canto da casa.',
  eating: 'está comendo.',
  playing: 'está brincando.',
  observing: 'observa Luís de longe.',
  approaching: 'vem chegando perto.',
  following: 'segue Luís por curiosidade.',
  receiving_affection: 'recebe carinho.',
  hiding: 'foi para um canto mais quieto.',
  returning: 'volta para um dos seus lugares.',
};
