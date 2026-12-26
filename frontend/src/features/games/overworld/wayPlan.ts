import { buildTrack, nearestAlong, type Pt, type Track } from '../transit/network';

/**
 * When the way guide (wayGuide.ts) works its way out again, without Phaser (testable).
 *
 * - A trail exists only for a real route along the streets: no route, no trail (never a
 *   straight line through walls and buildings).
 * - Kept while Luís stays near it; worked out again when he strays (`stray` px), at most
 *   every `everyMs`.
 * - Without a route, tried again only after Luís has really moved (`retryMove` px) and the
 *   interval has passed, so a dead end does not search the whole town many times a second.
 */
export class WayPlan {
  private track: Track | null = null;
  private routedAt = -Infinity;
  private triedFrom: Pt | null = null;

  constructor(
    private readonly target: Pt,
    private readonly route: (from: Pt, to: Pt) => Pt[] | null,
    private readonly opts: { stray: number; everyMs: number; retryMove: number } = {
      stray: 40,
      everyMs: 600,
      retryMove: 32,
    },
  ) {}

  /** The trail to draw now, or null when there is no valid route from here. */
  update(hero: Pt, now: number): Track | null {
    if (this.track && nearestAlong(this.track, hero).off <= this.opts.stray) return this.track;
    if (now - this.routedAt < this.opts.everyMs) return this.track && this.onTrack(hero);
    if (
      !this.track &&
      this.triedFrom &&
      Math.hypot(hero.x - this.triedFrom.x, hero.y - this.triedFrom.y) < this.opts.retryMove
    ) {
      return null;
    }
    this.routedAt = now;
    const way = this.route(hero, this.target);
    this.track = way && way.length >= 2 ? buildTrack([way]) : null;
    this.triedFrom = this.track ? null : { ...hero };
    return this.track;
  }

  /** An old trail Luís has wandered far from is not shown while waiting to reroute. */
  private onTrack(hero: Pt): Track | null {
    return this.track && nearestAlong(this.track, hero).off <= this.opts.stray * 2
      ? this.track
      : null;
  }
}
