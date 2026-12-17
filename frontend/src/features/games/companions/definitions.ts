import type { CharacterId } from '../characters/types';

/**
 * Static companion definitions (pure data: no Phaser, no save). A companion is someone who can
 * walk the world WITH Luís: Princess Babi today. Runtime behaviour lives in
 * CompanionController, persistent state in `save.companions` (see state.ts), and what she
 * says is configurable here: every line is a neutral placeholder the owner may rewrite, never
 * a real quote or a real memory.
 *
 * To add a companion: add a definition to COMPANIONS (see docs/companions.md).
 */

/**
 * What happens when the companion's map is entered with her:
 * - `allowed`: she comes in and follows;
 * - `waits_outside`: she stays (waiting) on the map Luís came from, and says so;
 * - `hidden`: she keeps accompanying Luís but is not drawn here (reappears on the next map);
 * - `scripted`: the scene places her itself (nothing automatic).
 */
export type LocationPolicy = 'allowed' | 'waits_outside' | 'hidden' | 'scripted';

export interface FollowConfig {
  /** Stops when this close to Luís (px). */
  distance: number;
  /** Starts walking again beyond this (px): no jitter around `distance`. */
  resumeDistance: number;
  /** Walks faster beyond this (px). */
  catchUpDistance: number;
  catchUpFactor: number;
  /** Beyond this (px) and off camera, she is placed back near Luís (never in sight). */
  lostDistance: number;
  /** How often the follow target is re-planned (ms). Steering itself is cheap per frame. */
  thinkMs: number;
  /** Minimum time between two off-camera repositions (ms). */
  repositionCooldownMs: number;
  /** Not moving for this long while walking = blocked: plan a path (ms). */
  stuckMs: number;
  /** Breadcrumb spacing (px) and how many are kept. */
  trailSpacing: number;
  trailLength: number;
  /** Side-by-side offset (px) in open areas. */
  sideOffset: number;
}

export interface IdleConfig {
  /** Luís still for this long (ms) before idle companionship starts. */
  afterMs: number;
  /** Time between two idle gestures (ms). */
  everyMs: [number, number];
  /** Little symbols over her head (no dialogue box ever opens by itself). */
  emotes: readonly string[];
}

export interface RoutineStop {
  /** Scene key of a map where she can spend her independent time. */
  scene: string;
  weight: number;
}

export interface CompanionLines {
  invite: string;
  accept: string;
  goodbyeIndependent: string;
  wait: string;
  continueTogether: string;
  resume: string;
  dismiss: string;
  waitsOutside: string;
  nothingToDo: string;
  talk: readonly string[];
  /** Affectionate lines, rarer: a small chance on any "Conversar" (RARE_TALK_CHANCE). */
  rareTalk?: readonly string[];
}

/** How often a rare line replaces the usual one (about one talk in eight). */
export const RARE_TALK_CHANCE = 0.12;

export interface CompanionMenuLabels {
  talk: string;
  invite: string;
  together: string;
  goodbye: string;
  wait: string;
  continueTogether: string;
  dismiss: string;
  back: string;
}

export interface CompanionDefinition {
  id: string;
  characterId: CharacterId;
  name: string;
  /** Her default home (scene key): where she goes after "Nos vemos depois!". */
  home: string;
  /** Maps where she may spend her independent time (one at a time; never duplicated). */
  routine: readonly RoutineStop[];
  /** Chance (0..1) that she moves to another routine stop when Luís changes maps. */
  routineMoveChance: number;
  policies: Readonly<Record<string, LocationPolicy>>;
  defaultPolicy: LocationPolicy;
  /** World-map location ids (Tiled `Locations`) open enough to walk side by side. */
  sideBySideLocations: readonly string[];
  follow: FollowConfig;
  idle: IdleConfig;
  menu: CompanionMenuLabels;
  lines: CompanionLines;
}

export const BABI_COMPANION: CompanionDefinition = {
  id: 'babi',
  characterId: 'babi',
  name: 'Princesa Babi',
  home: 'babi_apartment_interior',
  routine: [
    { scene: 'babi_apartment_interior', weight: 3 },
    { scene: 'uba_taverna', weight: 1 },
    { scene: 'peruvian_restaurant', weight: 1 },
  ],
  routineMoveChance: 0.3,
  policies: {
    overworld: 'allowed',
    luis_apartment_interior: 'allowed',
    babi_apartment_interior: 'allowed',
    uba_taverna: 'allowed',
    peruvian_restaurant: 'allowed',
    unesp_library: 'allowed',
    // Configurable: `allowed` lets her explore the dungeon too (there is no combat AI).
    unesp_library_dungeon: 'waits_outside',
    // Lestat invited Luís alone; she waits where he left.
    theatre_vampires: 'waits_outside',
  },
  defaultPolicy: 'allowed',
  sideBySideLocations: ['villa_borghese'],
  follow: {
    distance: 22,
    resumeDistance: 32,
    catchUpDistance: 64,
    catchUpFactor: 1.4,
    lostDistance: 176,
    thinkMs: 120,
    repositionCooldownMs: 4000,
    stuckMs: 600,
    trailSpacing: 4,
    trailLength: 80,
    sideOffset: 14,
  },
  idle: { afterMs: 2500, everyMs: [9000, 16000], emotes: ['♥', '…'] },
  menu: {
    talk: 'Conversar',
    // "(seguir)": makes clear she will follow Luís (beta-test feedback).
    invite: 'Vamos passear? (seguir)',
    together: 'Fazer algo juntos',
    goodbye: 'Até mais!',
    wait: 'Esperar aqui',
    continueTogether: 'Continuar juntos',
    dismiss: 'Nos vemos depois!',
    back: 'Voltar',
  },
  // Placeholders (owner-configurable): generated text, not real quotes or memories.
  lines: {
    invite: 'Vamos passear?',
    accept: 'Vamos! Quero ver onde essa aventura vai nos levar.',
    goodbyeIndependent: 'Até mais, Guerreiro!',
    wait: 'Tudo bem, eu espero aqui.',
    continueTogether: 'Vamos em frente!',
    resume: 'Voltou! Vamos continuar?',
    dismiss: 'Até depois, Guerreiro! Vou voltar para casa.',
    waitsOutside: 'Eu espero aqui fora, tá?',
    nothingToDo: 'Vamos procurar algo para fazer juntos por aí.',
    // The owner's lines (docs/dialogue-to-write.md §1.1); [real]: from her own messages.
    talk: [
      'A gente podia jogar um jogo, né?',
      'Vamos bolar um tabaquinho.',
      'Não aguento mais a supervisão do Osvaldo.',
      'Eu como uma boa histérica...',
      'Quer ver Hora de Aventura e ficar de boa? Depois a gente volta a pensar nas outras coisas que existem pra serem pensadas.', // [real]
      'O Finn tem medo do mar igual você.', // [real]
      'Ninguém nunca fez amigos bebendo leite, né?', // [real]
      'Nossa, que preguicinha. Queria tá juntinho fazendo nada.', // [real]
      'Meu deus, olhos holográficos. Figurinha rara.', // [real]
      'Tô com fome. Pensei num caldinho.', // [real]
      'Lui, se eu ficar fazendo minhas coisas enquanto você organiza sua vida, eu te atrapalho?', // [real]
      'Você está com uma aparência particularmente beijável hoje.',
      'Estou ocupada produzindo conhecimento inútil. Pode ficar aqui comigo.',
      'Tenho uma fofoca de importância geopolítica pra te contar.',
      'Você tem cinco minutos? Na verdade, vou precisar de quarenta.',
      'Jesus, dai forças pra esse guerreiro. Vocês veem como ele está lutando?', // [real]
      'Não fica bravo não, lindo. Sua build é muito boa esteticamente.',
      'Você está usando essa roupa por razões estratégicas ou homoeróticas?',
      'Neurótico obsessivo, coitado.',
    ],
    rareTalk: [
      'Não tenho nenhuma missão pra te oferecer hoje. Só queria sua companhia.',
      'Podemos não fazer nada juntos. Acho uma excelente atividade.',
      'Você fica particularmente lindo quando está entusiasmado com alguma coisa.',
      'Você é muito querido, sabia?',
    ],
  },
};

export const COMPANIONS: Readonly<Record<string, CompanionDefinition>> = {
  [BABI_COMPANION.id]: BABI_COMPANION,
};

export function companionById(id: string | null | undefined): CompanionDefinition | undefined {
  return id && Object.prototype.hasOwnProperty.call(COMPANIONS, id) ? COMPANIONS[id] : undefined;
}

export function policyFor(def: CompanionDefinition, scene: string): LocationPolicy {
  return def.policies[scene] ?? def.defaultPolicy;
}
