import type { CharacterId } from '../characters/types';
import type { UbaMinigameId } from './content';

/**
 * Hooks for the tavern's future minigames (pool, dance, conversations, rumors). Nothing is
 * registered yet: the tavern plays a short animation instead. A minigame registers itself
 * here and the tavern starts it from the matching interaction; it is never mandatory.
 */
export interface UbaMinigameContext {
  /** Who Luís plays with: Babi, a patron, or nobody. */
  partner: CharacterId | null;
}

export type UbaMinigameLauncher = (context: UbaMinigameContext) => Promise<void>;

const launchers = new Map<UbaMinigameId, UbaMinigameLauncher>();

/** Registers a minigame; returns a function that unregisters it. */
export function registerUbaMinigame(id: UbaMinigameId, launcher: UbaMinigameLauncher): () => void {
  launchers.set(id, launcher);
  return () => {
    if (launchers.get(id) === launcher) launchers.delete(id);
  };
}

export function ubaMinigame(id: UbaMinigameId): UbaMinigameLauncher | null {
  return launchers.get(id) ?? null;
}
