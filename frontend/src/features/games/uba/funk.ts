import type { SaveData } from '../state/save';

/**
 * Side quest "Funk no pátio" (Capítulo V, the UBA's phase): score enough points dancing one of
 * the two funk songs of the courtyard's playlist (rhythm/venues.ts), on any difficulty. Derived
 * from the rhythm bests in the save (never stored): to do until one of them has been danced,
 * going after that (with the best so far), done once a best reaches `points`.
 *
 * The two songs are the owner's local files (frontend/public/personal/music, not in git): where
 * they are missing, the songs are not listed and the quest stays to do.
 *
 * The goal: Tranquilo tops out around 60–70 mil points on these charts, so it takes Animado
 * (about 130–150 mil at most) or Insano.
 */
export const FUNK_QUEST = {
  id: 'funk_no_patio',
  title: 'Funk no pátio',
  hint: 'Dance um funk no pátio do UBA.',
  tracks: ['ela_e_profissional', 'bolhas_makiavelicas'],
  points: 80_000,
  step: (points: string, best: string | null) =>
    `Faça ${points} pontos dançando um funk no UBA${best ? ` (melhor: ${best})` : ''}.`,
  done: 'Missão concluída',
} as const;

/** 80000 → "80.000" (pt-BR, without relying on the runtime's locale data). */
export function formatPoints(n: number): string {
  return String(Math.round(n)).replace(/\B(?=(\d{3})+(?!\d))/g, '.');
}

/** The best score on either funk song, any difficulty (null: never danced). */
export function funkBest(d: Readonly<SaveData>): number | null {
  let best: number | null = null;
  for (const id of FUNK_QUEST.tracks) {
    const track = d.rhythm.tracks[id];
    for (const b of Object.values(track?.best ?? {})) {
      if (b && (best === null || b.score > best)) best = b.score;
    }
  }
  return best;
}

export function funkQuestStatus(d: Readonly<SaveData>): 'pending' | 'active' | 'completed' {
  const best = funkBest(d);
  if (best === null) return 'pending';
  return best >= FUNK_QUEST.points ? 'completed' : 'active';
}
