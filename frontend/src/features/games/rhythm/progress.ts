import { completeObjective } from '../state/actions';
import { ID_PATTERN, RHYTHM_SESSION_MEMORY, type SaveData } from '../state/save';
import { CLASS_ORDER, classFor } from './judge';
import { refreshRecords } from './records';
import type { RhythmBest, RhythmResult, RhythmVenueId } from './types';
import { CHALLENGES, type ChallengeGoal, type RhythmChallengeDefinition } from './venues';

/**
 * Rhythm ↔ persistent state. Every change runs inside ONE store update and is idempotent:
 * a result is committed once per session id (a retry after a failed save changes nothing).
 * A performance in progress is never written; quitting leaves the save untouched.
 */

export function newRhythmSessionId(now = Date.now(), random = Math.random): string {
  return `rhythm_${now.toString(36)}_${Math.floor(random() * 36 ** 6).toString(36)}`;
}

/** Songs seen in a song list or heard: they show up as discovered (never their bests). */
export function discoverTrack(
  d: SaveData,
  trackId: string,
  at = new Date().toISOString(),
): boolean {
  if (!ID_PATTERN.test(trackId) || d.rhythm.tracks[trackId]) return false;
  d.rhythm.tracks[trackId] = { discoveredAt: at, completions: 0, best: {} };
  return true;
}

/** Luís listened to a venue's music (records may be discovered there). */
export function hearVenue(
  d: SaveData,
  venueId: RhythmVenueId,
): { discovered: string[]; collected: string[] } {
  if (!d.rhythm.heard.includes(venueId)) d.rhythm.heard.push(venueId);
  return refreshRecords(d);
}

export function goalMet(goal: ChallengeGoal, r: RhythmResult): boolean {
  if (!r.completed) return false;
  switch (goal.type) {
    case 'complete':
      return true;
    case 'combo':
      return r.maxCombo >= goal.min;
    case 'accuracy':
      return r.accuracy >= goal.min;
    case 'no_miss':
      return r.notes > 0 && r.counts.errou === 0;
    case 'with_babi':
      return r.withBabi;
  }
}

/** Challenges a result completes (the chosen one, and any other of the venue it meets). */
export function challengesMet(
  r: RhythmResult,
  list: readonly RhythmChallengeDefinition[] = CHALLENGES,
): string[] {
  return list
    .filter(
      (c) =>
        c.venueId === r.venueId &&
        (c.trackId === null || c.trackId === r.trackId) &&
        (c.difficulty === null || c.difficulty === r.difficulty) &&
        goalMet(c.goal, r),
    )
    .map((c) => c.id);
}

export function isBetter(next: RhythmBest, prev: RhythmBest | undefined): boolean {
  if (!prev) return true;
  if (next.score !== prev.score) return next.score > prev.score;
  return next.accuracy > prev.accuracy;
}

export type RhythmCommitOutcome =
  | { status: 'duplicate' }
  | {
      status: 'committed';
      firstCompletion: boolean;
      /** Beat an earlier best (a first result is not a "new record"). */
      personalBest: boolean;
      challenges: string[];
      recordsDiscovered: string[];
      recordsCollected: string[];
      /** First dance together at this venue. */
      firstSharedDance: boolean;
    };

/** Commits a finished performance (idempotent by session id). */
export function commitRhythm(
  d: SaveData,
  r: RhythmResult,
  at = new Date().toISOString(),
): RhythmCommitOutcome {
  if (!ID_PATTERN.test(r.sessionId)) throw new Error(`Invalid id "${r.sessionId}"`);
  if (d.rhythm.sessions.includes(r.sessionId)) return { status: 'duplicate' };
  discoverTrack(d, r.trackId, at);
  const track = d.rhythm.tracks[r.trackId];
  let firstCompletion = false;
  let personalBest = false;
  const challenges: string[] = [];
  let firstSharedDance = false;
  if (track && r.completed) {
    firstCompletion = track.completions === 0;
    track.completions += 1;
    const best: RhythmBest = {
      score: r.score,
      accuracy: Math.round(r.accuracy * 10000) / 10000,
      maxCombo: r.maxCombo,
      className: classFor(r.accuracy),
    };
    const prev = track.best[r.difficulty];
    if (isBetter(best, prev)) {
      personalBest = prev !== undefined;
      // Keep the best class ever reached, too.
      if (prev && CLASS_ORDER.indexOf(prev.className) > CLASS_ORDER.indexOf(best.className))
        best.className = prev.className;
      track.best[r.difficulty] = best;
    } else if (prev && CLASS_ORDER.indexOf(best.className) > CLASS_ORDER.indexOf(prev.className)) {
      // A better class with fewer points (long notes count in the score, not in the accuracy):
      // the record stays, the class reached is kept (Pé de Valsa reads it).
      prev.className = best.className;
    }
    d.rhythm.venues[r.venueId] = (d.rhythm.venues[r.venueId] ?? 0) + 1;
    if (r.withBabi) {
      firstSharedDance = !d.rhythm.sharedDances[r.venueId];
      d.rhythm.sharedDances[r.venueId] = (d.rhythm.sharedDances[r.venueId] ?? 0) + 1;
    }
    for (const id of challengesMet(r)) {
      if (d.rhythm.challenges[id]) continue;
      d.rhythm.challenges[id] = at;
      challenges.push(id);
      const objective = CHALLENGES.find((c) => c.id === id)?.questObjective;
      const q = objective ? d.quests[objective.questId] : undefined;
      if (objective && q && q.status !== 'completed' && q.status !== 'failed')
        completeObjective(d, objective.questId, objective.objectiveId, null);
    }
  }
  const records = refreshRecords(d, at);
  d.rhythm.sessions.push(r.sessionId);
  d.rhythm.sessions = d.rhythm.sessions.slice(-RHYTHM_SESSION_MEMORY);
  return {
    status: 'committed',
    firstCompletion,
    personalBest,
    challenges,
    recordsDiscovered: records.discovered,
    recordsCollected: records.collected,
    firstSharedDance,
  };
}

/** Grants a unique rhythm reward once ever (by id). */
export function grantRhythmReward(d: SaveData, id: string, apply: (d: SaveData) => void): boolean {
  if (!ID_PATTERN.test(id) || d.rhythm.rewardsGranted.includes(id)) return false;
  apply(d);
  d.rhythm.rewardsGranted.push(id);
  return true;
}
