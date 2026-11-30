import { DIRECTIONS, type Direction } from './world';

/**
 * Four-directional movement from held buttons: the most recently pressed direction that is
 * still held wins (no diagonals), like classic handheld RPGs. Works the same for keyboard
 * and BMO's physical D-pad because both arrive through the button input service.
 */
export class DirectionTracker {
  private held: Direction[] = [];

  press(direction: Direction): void {
    this.release(direction);
    this.held.push(direction);
  }

  release(direction: Direction): void {
    this.held = this.held.filter((d) => d !== direction);
  }

  /** Reconcile with the real button state (e.g. a key already held when the scene starts). */
  sync(isDown: (direction: Direction) => boolean): void {
    this.held = this.held.filter(isDown);
    for (const d of DIRECTIONS) if (isDown(d) && !this.held.includes(d)) this.held.push(d);
  }

  clear(): void {
    this.held = [];
  }

  get current(): Direction | null {
    return this.held[this.held.length - 1] ?? null;
  }
}

export function isDirection(value: string): value is Direction {
  return (DIRECTIONS as readonly string[]).includes(value);
}
