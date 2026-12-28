import type { RhythmDifficulty, RhythmVenueDefinition, RhythmVenueId } from './types';

/** Where the rhythm game is played. One engine; each venue only changes data and presentation. */
export const VENUES: Readonly<Record<RhythmVenueId, RhythmVenueDefinition>> = {
  golden_park_record_player: {
    id: 'golden_park_record_player',
    title: 'Dançando na sala',
    scene: 'babi_apartment_interior',
    stage: 'living_room',
    source: 'collection',
    sharedActivityId: 'dance_together_golden_park',
  },
  uba_taverna_music: {
    id: 'uba_taverna_music',
    title: 'Dançando na taverna',
    scene: 'uba_taverna',
    stage: 'uba_courtyard',
    source: 'playlist',
    // The original songs, then the owner's funk and forró (listed only when their files exist).
    playlist: [
      'noite_na_uba',
      'forro_do_patio',
      'ela_e_profissional',
      'bolhas_makiavelicas',
      'medo_do_escuro',
    ],
    sharedActivityId: 'dance_together_uba',
    audience: ['uba_musician', 'uba_artist', 'uba_engineer', 'uba_vampire_fan', 'uba_psychologist'],
  },
};

export function venueById(id: string | null | undefined): RhythmVenueDefinition | undefined {
  return id && id in VENUES ? VENUES[id as RhythmVenueId] : undefined;
}

// --- challenges ------------------------------------------------------------------------------

/**
 * "Desafio de ritmo" (data). A goal is checked against one finished performance. Challenges
 * are optional fun: they may feed a quest objective, but never gate a memory, a record or a
 * story moment behind a score.
 */
export type ChallengeGoal =
  | { type: 'complete' }
  | { type: 'combo'; min: number }
  | { type: 'accuracy'; min: number }
  | { type: 'no_miss' }
  | { type: 'with_babi' };

export interface RhythmChallengeDefinition {
  id: string;
  title: string;
  description: string;
  venueId: RhythmVenueId;
  /** Fixed song and difficulty (null = the player picks). */
  trackId: string | null;
  difficulty: RhythmDifficulty | null;
  goal: ChallengeGoal;
  /** Quest hook: this objective is completed with the challenge (if that quest is active). */
  questObjective?: { questId: string; objectiveId: string };
}

export const CHALLENGES: readonly RhythmChallengeDefinition[] = [
  {
    id: 'uba_primeira_danca',
    title: 'Primeira dança',
    description: 'Dance uma música inteira na taverna.',
    venueId: 'uba_taverna_music',
    trackId: null,
    difficulty: null,
    goal: { type: 'complete' },
  },
  {
    id: 'uba_embalo',
    title: 'No embalo',
    description: 'Faça um combo de 30 em "Noite no UBA".',
    venueId: 'uba_taverna_music',
    trackId: 'noite_na_uba',
    difficulty: null,
    goal: { type: 'combo', min: 30 },
  },
  {
    // The id stays (saves keep it); the name is not the title Pé de Valsa's (titles.ts).
    id: 'uba_pe_de_valsa',
    title: 'Arrasta-pé',
    description: 'Chegue a 85% de precisão no "Forró do Pátio", no Animado.',
    venueId: 'uba_taverna_music',
    trackId: 'forro_do_patio',
    difficulty: 'animado',
    goal: { type: 'accuracy', min: 0.85 },
  },
  {
    id: 'uba_sem_tropeco',
    title: 'Sem tropeço',
    description: 'Termine uma música sem errar nenhuma nota.',
    venueId: 'uba_taverna_music',
    trackId: null,
    difficulty: null,
    goal: { type: 'no_miss' },
  },
  {
    id: 'uba_dois_pra_la',
    title: 'Dois pra lá, dois pra cá',
    description: 'Dance uma música com a Babi.',
    venueId: 'uba_taverna_music',
    trackId: null,
    difficulty: null,
    goal: { type: 'with_babi' },
  },
];

export function challengeById(
  id: string | null | undefined,
): RhythmChallengeDefinition | undefined {
  return CHALLENGES.find((c) => c.id === id);
}

export function challengesAt(venueId: RhythmVenueId): RhythmChallengeDefinition[] {
  return CHALLENGES.filter((c) => c.venueId === venueId);
}
