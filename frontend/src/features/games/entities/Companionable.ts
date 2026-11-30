import type { NpcSpot } from '../babi/model';
import type { Point } from '../overworld/world';
import type { Character } from './Character';

/**
 * What scenes need from Princess Babi, whether she is living her own routine (Resident) or
 * accompanying Luís (CompanionController): the same activities (sofa, tables, record player)
 * work with both.
 */
export interface Companionable {
  readonly sprite: Character;
  update(delta: number): void;
  /** Stop and look at someone (talking, an activity starts). */
  hold(lookAt?: Point): void;
  /** Back to what she was doing (her routine, or following Luís). */
  release(stayMs?: number): void;
  /** Walk to a resting point (`NpcSpots`) and stay there. */
  goTo(spot: NpcSpot, onArrive?: () => void): void;
  goToId(id: string, onArrive?: () => void): boolean;
  readonly spot: NpcSpot | null;
  readonly isHeld: boolean;
  destroy(): void;
}
