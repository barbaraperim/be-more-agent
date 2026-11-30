import type { NavGrid } from '../apartment/nav';
import type { Direction, Point } from '../overworld/world';
import type { Character } from './Character';

/**
 * Walks a character along tile waypoints (from NavGrid): first lines up with the next corner
 * on the short axis, then walks the long one, so it goes through doorways instead of into
 * walls. If something blocks it for a while, it skips to the waypoint (never stuck forever).
 */
export class PathWalker {
  private points: Point[] = [];
  private stuck = 0;
  private last: Point = { x: 0, y: 0 };

  constructor(
    private readonly character: Character,
    private readonly nav: NavGrid,
  ) {}

  get active(): boolean {
    return this.points.length > 0;
  }

  /** Plans a path to `to` (a feet position). False if there is no way there. */
  start(to: Point): boolean {
    const points = this.nav.waypoints({ x: this.character.x, y: this.character.y }, to);
    if (!points) return false;
    // The final point is the exact target (not just its tile centre).
    if (points.length > 0) points[points.length - 1] = { ...to };
    else points.push({ ...to });
    this.points = points;
    this.stuck = 0;
    this.last = { x: this.character.x, y: this.character.y };
    return true;
  }

  /** Walks straight through the given points (a predefined route: no pathfinding). */
  follow(points: readonly Point[]): void {
    this.points = points.map((p) => ({ x: p.x, y: p.y }));
    this.stuck = 0;
    this.last = { x: this.character.x, y: this.character.y };
  }

  stop(): void {
    this.points = [];
    // On scene teardown the physics body may already be gone.
    if (this.character.body) this.character.walk(null);
  }

  /** Call every frame. Returns true on the frame the destination is reached. */
  update(delta: number): boolean {
    const target = this.points[0];
    if (!target) return false;
    const c = this.character;
    const dx = target.x - c.x;
    const dy = target.y - c.y;
    if (Math.abs(dx) <= 2 && Math.abs(dy) <= 2) {
      this.points.shift();
      if (this.points.length === 0) {
        c.walk(null);
        c.setPosition(target.x, target.y);
        return true;
      }
      return false;
    }
    const moved = Math.hypot(c.x - this.last.x, c.y - this.last.y);
    this.last = { x: c.x, y: c.y };
    this.stuck = moved < 0.15 ? this.stuck + delta : 0;
    if (this.stuck > 1200) {
      // Blocked (e.g. the player stands in the doorway): hop to the waypoint.
      c.setPosition(target.x, target.y);
      this.stuck = 0;
      return false;
    }
    const small = Math.abs(dx) < Math.abs(dy) ? 'x' : 'y';
    const axis = Math.abs(small === 'x' ? dx : dy) > 2 ? small : small === 'x' ? 'y' : 'x';
    const dir: Direction = axis === 'x' ? (dx > 0 ? 'right' : 'left') : dy > 0 ? 'down' : 'up';
    c.walk(dir);
    return false;
  }
}
