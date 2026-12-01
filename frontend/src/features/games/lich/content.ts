/**
 * The Lich encounter ("Câmara do Vazio"): every line, attack and tuning value as data
 * (Brazilian Portuguese). The logic is in combat.ts (the fight) and encounter.ts (the phases);
 * the scene is scenes/LichBossScene.ts. How to add attacks: docs/lich.md.
 *
 * The Lich here is the game's own design (the mural at As 40s: a horned, hooded skull with a
 * broken horn and green eyes). He never stands for a real person.
 */

export const LICH_SCENE = 'lich_final_boss';
export const LICH_ARENA_NAME = 'Câmara do Vazio';
export const LICH_NAME = 'Lich';
export const BMO_NAME = 'BMO';

// --- the arena (logical pixels: the game is 400 × 240) -----------------------------------

export const ARENA = {
  /** The walkable floor is an ellipse. */
  center: { x: 200, y: 140 },
  rx: 168,
  ry: 82,
  /** Where Luís enters. */
  playerStart: { x: 200, y: 200 },
  /** The Lich floats here, over the ritual platform. */
  lichHome: { x: 200, y: 84 },
  /** While vulnerable he sinks to the floor, within reach of the sword. */
  lichVulnerable: { x: 200, y: 108 },
} as const;

// --- difficulty ---------------------------------------------------------------------------

export interface CombatTuning {
  /** Luís's health in half hearts (10 = five hearts). */
  maxHalves: number;
  /** Half hearts lost per hit. */
  damageHalves: number;
  /** Multiplies every projectile, wave and book speed. */
  enemySpeed: number;
  /** Multiplies every vulnerability window. */
  windowScale: number;
  /** Multiplies every warning (telegraph) time. */
  telegraphScale: number;
}

/** Normal, and "BMO pode ajudar um pouquinho" (never changes the story or the rewards). */
export const TUNING: Readonly<Record<'normal' | 'assist', CombatTuning>> = {
  normal: { maxHalves: 10, damageHalves: 2, enemySpeed: 1, windowScale: 1, telegraphScale: 1 },
  assist: {
    maxHalves: 14,
    damageHalves: 1,
    enemySpeed: 0.7,
    windowScale: 1.5,
    telegraphScale: 1.4,
  },
};

export const PLAYER = {
  speed: 92,
  /** Feet hurtbox radius. */
  radius: 6,
  /** The swing: total time, when it can hit, and its reach. */
  swingMs: 300,
  swingActive: [60, 200] as const,
  swingReach: 16,
  swingRadius: 14,
  /** Dodge: a short dash with invulnerability, then a short cooldown. */
  dodgeMs: 260,
  dodgeSpeed: 230,
  dodgeCooldownMs: 520,
  /** Invulnerable after being hit (blinking). */
  hurtMs: 1100,
} as const;

export const LICH = {
  /** Health of the whole fight; Phase I ends at `phaseOneEndsAt` of it. */
  maxHp: 30,
  phaseOneEndsAt: 0.5,
  radius: 18,
  /** A sword hit on him, while vulnerable. */
  swordDamage: 1,
  /** A swing hits at most once; this keeps a second swing from landing too soon. */
  hitCooldownMs: 220,
  idleMs: 1100,
} as const;

export const LIMITS = { projectiles: 28, books: 5, zones: 6 } as const;

// --- attacks (Phase I) -------------------------------------------------------------------

/** One attack: a warning, the attack itself, then (maybe) a window to strike him. */
export type AttackDefinition =
  | {
      id: string;
      name: string;
      kind: 'volley';
      telegraphMs: number;
      /** Rings of projectiles fired from the Lich, one every `intervalMs`. */
      volleys: number;
      intervalMs: number;
      perVolley: number;
      speed: number;
      /** Each volley turns by this much (radians), so the gaps move. */
      spin: number;
      windowMs: number;
    }
  | {
      id: string;
      name: string;
      kind: 'wave';
      telegraphMs: number;
      /** Expanding ring from the platform; the gaps (angles, radians) are safe. */
      speed: number;
      thickness: number;
      gaps: number;
      gapWidth: number;
      windowMs: number;
    }
  | {
      id: string;
      name: string;
      kind: 'books';
      telegraphMs: number;
      count: number;
      speed: number;
      /** How long the books live if not cut down. */
      lifeMs: number;
      windowMs: number;
    }
  | {
      id: string;
      name: string;
      kind: 'gaze';
      telegraphMs: number;
      /** Marked circles (one on Luís, the others nearby), hitting after the warning. */
      rounds: number;
      marks: number;
      radius: number;
      activeMs: number;
      windowMs: number;
    }
  | {
      id: string;
      name: string;
      kind: 'command';
      telegraphMs: number;
      /** The whole floor is hit except a few safe circles. */
      safeSpots: number;
      safeRadius: number;
      activeMs: number;
      shout: string;
      windowMs: number;
    };

export const ATTACKS: readonly AttackDefinition[] = [
  {
    id: 'chamas',
    name: 'Chamas da Extinção',
    kind: 'volley',
    telegraphMs: 800,
    volleys: 3,
    intervalMs: 650,
    perVolley: 9,
    speed: 58,
    spin: 0.17,
    windowMs: 2300,
  },
  {
    id: 'olhar',
    name: 'Olhar do Vazio',
    kind: 'gaze',
    telegraphMs: 1150,
    rounds: 2,
    marks: 3,
    radius: 22,
    activeMs: 350,
    windowMs: 2100,
  },
  {
    id: 'livros',
    name: 'Conhecimentos Possuídos',
    kind: 'books',
    telegraphMs: 900,
    count: 3,
    speed: 30,
    lifeMs: 7000,
    windowMs: 2400,
  },
  {
    id: 'onda',
    name: 'Onda da Morte',
    kind: 'wave',
    telegraphMs: 1200,
    speed: 72,
    thickness: 9,
    gaps: 2,
    gapWidth: 0.7,
    windowMs: 2200,
  },
  {
    id: 'caia',
    name: 'Comando: Caia',
    kind: 'command',
    telegraphMs: 1800,
    safeSpots: 2,
    safeRadius: 26,
    activeMs: 450,
    shout: 'CAIA.',
    windowMs: 3200,
  },
];

/** The order he uses them in Phase I (loops). */
export const PHASE_ONE_PATTERN = ['chamas', 'olhar', 'livros', 'onda', 'chamas', 'caia'] as const;

// --- dialogue ------------------------------------------------------------------------------

export const LICH_TEXT = {
  /** Before the chamber (in the dungeon, at the throne). */
  throne: {
    title: 'Trono de livros',
    prompt: 'O ar perto do trono está frio demais.',
    enter: 'Tocar no trono',
    leave: 'Sair',
  },
  intro: {
    lich: [
      'Guerreiro. Você percorreu tantos caminhos, reuniu tantos objetos e colecionou tantas lembranças.',
      'E, ainda assim, terminará exatamente como começou. Sozinho.',
    ],
    bmo: [
      'Luís! BMO não consegue localizar a princesa!',
      'BMO também perdeu algumas conexões do mapa. Isso é muito, muito estranho.',
    ],
    lichEnd: ['Tudo o que existe caminha em direção ao fim.'],
  },
  phaseTitle: 'O Guerreiro Contra a Morte',
  controls: 'A: espada   B: esquivar   START: pausa',
  /** Hitting him while his magic protects him. */
  deflected: 'A magia dele desvia a espada. Espere uma abertura!',
  vulnerable: 'Agora!',
  /** Phase I ends (half of his health). */
  phaseOneEnd: {
    lich: [
      'Você ainda não compreendeu.',
      'Tudo aquilo que ama está destinado a desaparecer.',
      'Observe.',
    ],
  },
  /** Until Phase II exists (Milestone 2). */
  toBeContinued: [
    'BMO perdeu o sinal da câmara.',
    'BMO precisa de mais dados para continuar.',
    '(Fase II em construção.)',
  ],
  defeat: {
    title: 'Luís caiu',
    lines: ['Luís caiu.', 'Mas guerreiros levantam.'],
    retry: 'Tentar de novo',
    leave: 'Sair da câmara',
  },
  assist: {
    offer: ['BMO pode ajudar um pouquinho, se você quiser!'],
    accept: 'Aceitar a ajuda do BMO',
    decline: 'Continuar sem ajuda',
    on: 'Ajuda do BMO: ligada',
    off: 'Ajuda do BMO: desligada',
    thanks: 'BMO vai deixar as coisas um pouco mais devagar.',
  },
  pause: {
    title: 'Pausa',
    resume: 'Continuar',
    assistOn: 'Ligar a ajuda do BMO',
    assistOff: 'Desligar a ajuda do BMO',
    leave: 'Sair da câmara',
    leaveConfirm: 'Sair? Você volta do último ponto seguro.',
    yes: 'Sim, sair',
    no: 'Não, continuar',
  },
} as const;

/** After this many defeats in one visit, BMO offers help (once). */
export const ASSIST_AFTER_DEFEATS = 2;
