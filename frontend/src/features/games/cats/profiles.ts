/**
 * Behaviour profiles: how often a cat does what, and its temperament (pure data). The weights
 * are tuning numbers (0..1) shaped by the owner's description of each cat:
 * - Sirius: very agitated and playful, always wants to play, but scratches.
 * - Virgílio: needy, loves affection, but very easily scared: he has to be won over.
 * - Siena (Gi's cat): the calmest of all; lets you turn her upside down and do anything with
 *   her ("fazer de gato e sapato"); super soft and floppy.
 * - Tocheco: easygoing, keeps to himself, gets along with people, can't stand Virgílio's
 *   neediness.
 */

/** How a cat reacts, beyond the weights. Lines are pt-BR (they appear in dialogue). */
export interface CatTemperament {
  /** Chance (0..1) that petting or playing ends in a scratch. */
  scratchChance?: number;
  /**
   * Shy until this knowledge entry is unlocked: petting or playing scares him away, and a
   * treat offered calmly wins him over (unlocking it). A one-time milestone, never a meter.
   */
  shyUntil?: string;
  /** Knowledge unlocked the first time he runs away scared. */
  shyTrait?: string;
  /** Cats he keeps away from (he moves off when one comes close). */
  avoids?: readonly string[];
  /** Knowledge unlocked when Luís observes him just after moving away. */
  avoidTrait?: string;
  /** Cats he likes to go and lie next to. */
  seeks?: readonly string[];
  /** Knowledge unlocked by a scratch. */
  scratchTrait?: string;
  /** So calm she lets Luís turn her upside down ("Virar de ponta-cabeça"). */
  flippable?: boolean;
  /** Knowledge unlocked the first time she is turned upside down. */
  flipTrait?: string;
  lines?: {
    flip?: readonly string[];
    scratch?: readonly string[];
    scared?: readonly string[];
    wonOver?: string;
    avoid?: string;
  };
}

export interface CatBehaviorProfile {
  id: string;
  /** Looks at / walks up to Luís. */
  curiosity: number;
  /** Follows Luís (or Babi) for a while. */
  sociability: number;
  /** Plays by itself, accepts "Brincar". */
  playfulness: number;
  /** Naps and rests in its spots. */
  restfulness: number;
  /** Grooms and stretches. */
  selfCare: number;
  /** Preferred CatSpot `near` values (empty = any). */
  restingSpots: readonly string[];
  /** Toy names for "Brincar" lines (empty = a generic string toy). */
  toys: readonly string[];
  /** Time between two decisions while idle (ms). */
  decideEveryMs: [number, number];
  /** Chance of following Luís for a bit after approaching him. */
  followChance: number;
  temperament?: CatTemperament;
  durations: {
    nap: [number, number];
    rest: [number, number];
    groom: [number, number];
    stretch: [number, number];
    play: [number, number];
    observe: [number, number];
    follow: [number, number];
  };
}

const DURATIONS: CatBehaviorProfile['durations'] = {
  nap: [9000, 20000],
  rest: [6000, 14000],
  groom: [2500, 4500],
  stretch: [1200, 1800],
  play: [1800, 3000],
  observe: [5000, 8000],
  follow: [5000, 8000],
};

export const CAT_PROFILES: Readonly<Record<string, CatBehaviorProfile>> = {
  // Agitado, serelepe, quer brincar sempre; arranha e arranca pedaço.
  sirius: {
    id: 'sirius',
    curiosity: 0.45,
    sociability: 0.3,
    playfulness: 0.75,
    restfulness: 0.12,
    selfCare: 0.12,
    restingSpots: [],
    toys: [],
    decideEveryMs: [3500, 7000],
    followChance: 0.5,
    durations: { ...DURATIONS, nap: [6000, 12000], play: [3000, 5000] },
    temperament: {
      scratchChance: 0.35,
      scratchTrait: 'sirius_scratches',
      lines: {
        scratch: [
          'Sirius se empolga, agarra sua mão com as quatro patas... e arranca um pedaço. Ai!',
          'A brincadeira esquenta: Sirius arranha seu braço e sai correndo pela casa.',
          'Sirius dá o bote no barbante. E no seu dedo também. Ai, ai!',
        ],
      },
    },
  },
  // De boa, na dele; se dá bem com humanos; não tolera a carência do Virgílio.
  tocheco: {
    id: 'tocheco',
    curiosity: 0.15,
    sociability: 0.3,
    playfulness: 0.1,
    restfulness: 0.55,
    selfCare: 0.25,
    restingSpots: [],
    toys: [],
    decideEveryMs: [10000, 18000],
    followChance: 0.25,
    durations: { ...DURATIONS, nap: [14000, 26000] },
    temperament: {
      avoids: ['virgilio'],
      avoidTrait: 'tocheco_avoids_virgilio',
      lines: {
        avoid: 'Virgílio chegou grudando de novo. Tocheco suspira e vai procurar sossego.',
      },
    },
  },
  // A mais calma dos gatos: deixa virar de ponta-cabeça, super fofa e molinha.
  siena: {
    id: 'siena',
    curiosity: 0.25,
    sociability: 0.45,
    playfulness: 0.08,
    restfulness: 0.7,
    selfCare: 0.2,
    restingSpots: [],
    toys: [],
    decideEveryMs: [10000, 18000],
    followChance: 0.4,
    durations: { ...DURATIONS, nap: [15000, 28000], rest: [9000, 18000] },
    temperament: {
      flippable: true,
      flipTrait: 'siena_upside_down',
      lines: {
        flip: [
          'Luís vira a Siena de ponta-cabeça. Ela nem liga: fica ali, molinha, de barriga pra cima.',
          'Siena deixa Luís fazer dela gato e sapato. Mais fofa e molinha, impossível.',
          'De ponta-cabeça nos braços do Luís, Siena só pisca devagar. A mais calma de todas.',
        ],
      },
    },
  },
  // Carente, ama carinho, mas muito assustado: precisa ser conquistado.
  virgilio: {
    id: 'virgilio',
    curiosity: 0.35,
    sociability: 0.65,
    playfulness: 0.15,
    restfulness: 0.3,
    selfCare: 0.2,
    restingSpots: [],
    toys: [],
    decideEveryMs: [7000, 13000],
    followChance: 0.75,
    durations: { ...DURATIONS, follow: [8000, 12000] },
    temperament: {
      shyUntil: 'virgilio_won_over',
      shyTrait: 'virgilio_shy',
      seeks: ['tocheco'],
      lines: {
        scared: [
          'Virgílio arregala os olhos azuis e dispara para longe. Calma, Virgílio!',
          'Virgílio se assusta com a sua mão e corre para se esconder.',
        ],
        wonOver:
          'Luís se agacha bem devagar e estende o petisco. Virgílio chega, cheira... e aceita. Conquistado!',
      },
    },
  },
};

/** For cats without a profile of their own: calm weights, no temperament. */
export const DEFAULT_CAT_PROFILE: CatBehaviorProfile = {
  ...(CAT_PROFILES.tocheco as CatBehaviorProfile),
  id: 'default',
  temperament: undefined,
};

export function profileById(id: string): CatBehaviorProfile {
  return CAT_PROFILES[id] ?? DEFAULT_CAT_PROFILE;
}

export type CatDecision =
  | 'nap'
  | 'rest'
  | 'groom'
  | 'stretch'
  | 'play'
  | 'observe'
  | 'approach'
  | 'follow_babi'
  | 'seek_friend'
  | 'wander';

export interface DecisionContext {
  /** Luís is in the same room-ish distance (approach / observe make sense). */
  heroNear: boolean;
  babiPresent: boolean;
  /** Just woke up from a nap (a stretch is likely). */
  justWoke: boolean;
  /** Still shy of Luís (not won over yet): watches from afar, never walks up to him. */
  shy?: boolean;
  /** A cat he likes (`temperament.seeks`) is on this map. */
  friendNear?: boolean;
}

/**
 * Picks what an idle cat does next (pure; `roll` in [0, 1)). Weights come from the profile,
 * so profiles differ without any special-case code.
 */
export function decideCatBehavior(
  p: CatBehaviorProfile,
  ctx: DecisionContext,
  roll: number,
): CatDecision {
  if (ctx.justWoke && roll < 0.6) return 'stretch';
  const options: [CatDecision, number][] = [
    ['nap', p.restfulness * 0.6],
    ['rest', p.restfulness * 0.4],
    ['groom', p.selfCare * 0.7],
    ['stretch', p.selfCare * 0.3],
    ['play', p.playfulness * 0.5],
    ['observe', ctx.heroNear ? p.curiosity * 0.6 : 0],
    ['approach', ctx.heroNear && !ctx.shy ? p.curiosity * 0.4 + p.sociability * 0.3 : 0],
    ['follow_babi', ctx.babiPresent ? p.sociability * 0.5 : 0],
    ['seek_friend', ctx.friendNear ? p.sociability * 0.4 : 0],
    ['wander', 0.25],
  ];
  const total = options.reduce((s, [, w]) => s + w, 0);
  let pick = roll * total;
  for (const [d, w] of options) {
    if ((pick -= w) < 0) return d;
  }
  return 'wander';
}

/** Still shy of Luís: `shyUntil` is set and not yet unlocked in the Catedex. */
export function isShy(p: CatBehaviorProfile, known: readonly string[]): boolean {
  const until = p.temperament?.shyUntil;
  return Boolean(until && !known.includes(until));
}

/** Does this pet / play end in a scratch? (`roll` in [0, 1)). */
export function scratches(p: CatBehaviorProfile, roll: number): boolean {
  return roll < (p.temperament?.scratchChance ?? 0);
}

/** The first cat this one avoids that is within `radius` px (or null). */
export function avoidedNear<T extends { id: string; x: number; y: number }>(
  p: CatBehaviorProfile,
  self: { x: number; y: number },
  others: readonly T[],
  radius: number,
): T | null {
  const avoids = p.temperament?.avoids ?? [];
  if (!avoids.length) return null;
  return (
    others.find((o) => avoids.includes(o.id) && Math.hypot(o.x - self.x, o.y - self.y) <= radius) ??
    null
  );
}
