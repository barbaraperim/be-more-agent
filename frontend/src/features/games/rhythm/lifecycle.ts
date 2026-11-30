import type { MinigameManager, MinigameResult } from '../core/minigame';
import { RHYTHM_SCENE, type RhythmInput, type RhythmOutcome } from './launch';

/**
 * What a venue does around the rhythm minigame. The MinigameManager pauses the venue scene
 * (its simulation, NPCs, companion and input) and resumes it after; but sounds are global in
 * Phaser, so the venue's own music must be silenced here, or two songs would play at once.
 */
export interface RhythmVenueHooks {
  /** Pause the venue's music and ambience (record player, speaker, crowd). */
  suspendAudio(): void;
  /** Bring them back as they were. */
  restoreAudio(): void;
  /** Remember the companion's state (mode, pose, place)... */
  captureCompanion?(): unknown;
  /** ...and put it back afterwards (no duplicate, no lost follow mode). */
  restoreCompanion?(snapshot: unknown): void;
}

/**
 * Runs the rhythm minigame from a venue: suspends its audio, launches the scene on top of
 * the paused venue, and ALWAYS restores audio and companion afterwards (completed, cancelled
 * or failed).
 */
export async function runRhythm(
  manager: Pick<MinigameManager, 'start'>,
  origin: string,
  input: RhythmInput,
  hooks: RhythmVenueHooks,
): Promise<MinigameResult<RhythmOutcome>> {
  const companion = hooks.captureCompanion?.();
  hooks.suspendAudio();
  try {
    return await manager.start<RhythmInput, RhythmOutcome>(origin, RHYTHM_SCENE, input);
  } catch (err) {
    return { status: 'error', error: String(err) };
  } finally {
    hooks.restoreAudio();
    if (hooks.captureCompanion) hooks.restoreCompanion?.(companion);
  }
}
