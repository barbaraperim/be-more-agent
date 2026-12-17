import type { SaveData } from '../state/save';
import { ARENA, PHASE_ONE_PATTERN, type CombatTuning } from './content';
import { recordLichSword, saveCheckpoint } from './encounter';
import { isLeafSwordEquipped, setLeafSwordEquipped } from '../unesp/leafSword';

/**
 * Babi's part in the encounter and Phase IV, "O Último Golpe" (docs/lich.md). Pure.
 *
 * - During Phases II and III Babi is on the other side of the barrier, investigating it on her
 *   own; her voice comes through between challenges and halfway through the network.
 * - When the network is awake she breaks the barrier and comes back through an opening.
 * - Phase IV: the Lich's last command. Babi reads the runes and shows where to stand; after it
 *   she takes down his protection, BMO lights the network, and Luís strikes with A.
 *
 * Babi has no health and is never escorted or protected; Luís is the one who strikes. The
 * Lich falls to the three of them and to the network, never to romance alone.
 */

export const BABI_TITLE = 'Babi';
/** Her voice through the barrier. */
export const BABI_FAR = 'Babi (do outro lado)';

export const FINALE_TEXT = {
  /** Phase II, after the first restored memory. */
  voiceFirst: [
    'Luís? Você consegue me ouvir?',
    'Estou do outro lado da barreira.',
    'Acho que entendi uma parte do que está acontecendo.',
  ],
  /** Phase II, later. */
  voiceSecond: [
    'Ele não está destruindo exatamente as coisas.',
    'Está destruindo aquilo que existe entre elas.',
  ],
  /** Phase III, halfway through the network. */
  hypothesis: [
    'Tenho uma hipótese.',
    'Uma hipótese um pouco absurda, mas, considerando que estamos enfrentando um esqueleto mágico dentro da biblioteca, acho que estamos além desse tipo de preocupação.',
    'Se a barreira é feita do que ele separou, cada ligação que você acende abre uma fresta.',
    'Continue. Eu cuido da barreira deste lado.',
  ],
  barrierBreaks: ['A barreira está rachando!'],
  babiReturns: [
    'Funcionou!',
    'Ele consegue separar as coisas.',
    'Mas isso não significa que elas deixaram de fazer parte da nossa história.',
  ],
  bmoWelcome: ['Princesa! BMO sabia que a hipótese ia funcionar!'],
  lichEnd: ['Tudo que existe encontrará seu fim.'],
  babiEnd: ['Encontrar um fim não torna aquilo que existiu menos significativo.'],
  bmoEnd: ['BMO acha que uma coisa não precisa durar para sempre para ser importante.'],
  babiRunes: [
    'Espera. As runas no chão...',
    'Eu consigo ler! É o comando dele.',
    'Quando ele gritar, fique onde a luz não apaga. Eu mostro onde!',
  ],
  babiPoint: 'Babi: Ali! Nos círculos claros!',
  babiDisables: [
    'A proteção dele está presa nas runas.',
    'Se eu apagar esta aqui... pronto!',
    'Agora, Luís!',
  ],
  bmoLights: ['BMO vai iluminar todas as ligações!'],
  strikeHint: 'A: o último golpe',
  /** After the strike. */
  quiet: ['...'],
  babiAfter: ['Acabou?'],
  bmoAfter: ['BMO não detecta mais o Lich.', 'Só a rede. E ela está brilhando.'],
  retry: 'Tentar de novo',
} as const;

/** The command Babi reads (Comando: Caia). */
export const FINAL_COMMAND = 'caia';

export const FINALE = {
  /** The opening Babi comes through, on the left of the floor. */
  portal: { x: 48, y: 140 },
  /** Where she stands during the last command (no health: the hazards ignore her). */
  babiSpot: { x: 92, y: 160 },
  /** Babi's warning gives more time to reach the circles. */
  telegraphBoost: 1.6,
  /** Delay before the Lich gives the command. */
  commandDelayMs: 1800,
} as const;

/** The pattern index that makes the Lich's next attack the final command. */
export function finalCommandIndex(): number {
  return Math.max(0, (PHASE_ONE_PATTERN as readonly string[]).indexOf(FINAL_COMMAND));
}

/** Tuning for the last command: Babi's warning makes it longer, never harder. */
export function finaleTuning(base: CombatTuning): CombatTuning {
  return { ...base, telegraphScale: base.telegraphScale * FINALE.telegraphBoost };
}

/** Inside the arena floor (the opening and Babi's spot must be). */
export function onFloor(p: { x: number; y: number }): boolean {
  const dx = (p.x - ARENA.center.x) / ARENA.rx;
  const dy = (p.y - ARENA.center.y) / ARENA.ry;
  return dx * dx + dy * dy <= 1;
}

const BOSS_ID = 'lich';

/**
 * The Lich is defeated: one atomic change (the boss and the checkpoint `aftermath` together),
 * idempotent. The ending (Milestone 5) adds the rest (the chapter, the Rede de Afetos). The
 * leaf sword goes back in the bag: carrying it on every map is Luís's choice (BMO → Itens).
 * Whether it was in his hand is recorded first (the title Folha Afiada).
 */
export function markLichDefeated(d: SaveData): boolean {
  let changed = false;
  if (!d.dungeon.bossesDefeated.includes(BOSS_ID)) {
    d.dungeon.bossesDefeated.push(BOSS_ID);
    recordLichSword(d, isLeafSwordEquipped(d));
    setLeafSwordEquipped(d, false);
    changed = true;
  }
  return saveCheckpoint(d, 'aftermath') || changed;
}
