import { addItem, completeEvent, completeMinigame, type QuestReward } from '../state/actions';
import type { SaveData } from '../state/save';
import type { MatchSummary } from './types';

/**
 * O Impostor da UBA and the save: the mission "Uma mesa de suspeitos" (Chapter V,
 * cartography/chapters.ts) reads the two events below. One commit per finished match, at the
 * end: quitting in the middle saves nothing, so progress can never be half-written.
 */

export const IMPOSTOR_MINIGAME = 'impostor';

/** Chapter V's quest id (cartography/chapters.ts). While it is active, Babi is at the UBA. */
export const IMPOSTOR_CHAPTER = 'mesa_de_suspeitos';
/** The UBA scene, where the table is. */
export const IMPOSTOR_SCENE_HOST = 'uba_taverna';

export const IMPOSTOR_EVENTS = {
  /** A whole match was played (three rounds). */
  played: 'impostor_partida',
  /** Luís won at least two of the three rounds (the first time: the rewards). */
  won: 'impostor_vitoria',
  /** Luís won a round as the impostor (the title Mestre da Mentira Honesta). */
  wonAsImpostor: 'impostor_vitoria_impostor',
} as const;

/** The first win's rewards. The item is only a description (there are no attributes). */
export const IMPOSTOR_REWARDS = {
  item: {
    id: 'carta_desconfianca',
    name: 'Carta da Desconfiança',
    description: 'Concede +3 de percepção e -2 de ingenuidade. Não protege contra homens bonitos.',
  },
  achievement: {
    id: 'guerreiro_moral_duvidosa',
    name: 'Guerreiro de Moral Duvidosa',
    description: 'Demonstrou habilidades questionáveis de blefe e dedução na UBA Taverna.',
  },
} as const;

const REWARDS: readonly QuestReward[] = [
  {
    id: IMPOSTOR_REWARDS.item.id,
    apply: (d) => void addItem(d, IMPOSTOR_REWARDS.item.id, 1, 'unique'),
  },
  {
    id: IMPOSTOR_REWARDS.achievement.id,
    apply: (d) => {
      d.achievements[IMPOSTOR_REWARDS.achievement.id] ??= new Date().toISOString();
    },
  },
];

export interface ImpostorCommit {
  /** The first match ever finished. */
  firstMatch: boolean;
  /** This win granted the rewards (never twice). */
  rewarded: boolean;
}

/** Records a finished match. Rewards are granted once, on the first match won. */
export function commitMatch(d: SaveData, summary: MatchSummary): ImpostorCommit {
  const firstMatch = completeEvent(d, IMPOSTOR_EVENTS.played);
  if (summary.rounds.some((r) => r.impostor === 'luis' && r.luisWon))
    completeEvent(d, IMPOSTOR_EVENTS.wonAsImpostor);
  let rewarded = false;
  if (summary.luisWonMatch) {
    completeEvent(d, IMPOSTOR_EVENTS.won);
    const before = d.minigames[IMPOSTOR_MINIGAME]?.rewardsGranted.length ?? 0;
    completeMinigame(d, IMPOSTOR_MINIGAME, { score: summary.luisWins, rewards: REWARDS });
    rewarded = (d.minigames[IMPOSTOR_MINIGAME]?.rewardsGranted.length ?? 0) > before;
  } else {
    completeMinigame(d, IMPOSTOR_MINIGAME, { score: summary.luisWins });
  }
  return { firstMatch, rewarded };
}

/** The table is open: from Chapter V on (and for saves that skipped it: after the date). */
export function impostorOpen(d: Readonly<SaveData>): boolean {
  const status = d.quests[IMPOSTOR_CHAPTER]?.status;
  return (
    status === 'active' ||
    status === 'completed' ||
    d.narrative.milestones.includes('capitulo_encontro') ||
    d.narrative.completed[IMPOSTOR_EVENTS.played] !== undefined
  );
}

/** During Chapter V, Babi waits at the table with the guests. */
export function impostorChapterActive(d: Readonly<SaveData>): boolean {
  return d.quests[IMPOSTOR_CHAPTER]?.status === 'active';
}

export function impostorWon(d: Readonly<SaveData>): boolean {
  return d.narrative.completed[IMPOSTOR_EVENTS.won] !== undefined;
}
