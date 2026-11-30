import Phaser from 'phaser';
import type { NavGrid } from '../apartment/nav';
import type { Direction, Point } from '../overworld/world';
import type { PatronRole } from '../uba/content';
import type { PatronPlacement, RoutePoint } from '../uba/model';
import { Character } from './Character';
import { PathWalker } from './PathWalker';

/**
 * A tavern patron (or a restaurant NPC: `R` is the scene's role type). Seated ones stay on their chair; the others follow a predefined route
 * from Tiled (`NpcRoutes`), waiting at each point. There is no continuous pathfinding: each
 * leg is a straight line, which keeps the Raspberry Pi at 30 FPS. `hold()` stops them while
 * Luís talks to them.
 */
export class Patron<R extends string = PatronRole> {
  readonly sprite: Character;
  private readonly walker: PathWalker;
  private index = 0;
  private wait: number;
  private walking = false;
  private held = false;
  /** A walk outside the route (pathfinding), e.g. the chef coming to the pass. */
  private errand: { resolve: () => void; facing?: Direction } | null = null;
  private offRoute = false;
  /** How many lines this patron has said this visit. */
  talks = 0;

  constructor(
    scene: Phaser.Scene,
    readonly placement: PatronPlacement<R>,
    nav: NavGrid,
    private readonly route: readonly RoutePoint[] = [],
  ) {
    this.sprite = new Character(scene, placement.x, placement.y, placement.characterId, {
      facing: placement.facing,
    });
    this.sprite.setImmovable(true);
    if (placement.pose === 'sit') this.sprite.setPose('sit', placement.facing);
    this.walker = new PathWalker(this.sprite, nav);
    this.wait = Phaser.Math.Between(1500, 4000);
  }

  get role(): R {
    return this.placement.role;
  }

  get isHeld(): boolean {
    return this.held;
  }

  update(delta: number): void {
    if (this.errand) {
      if (this.walker.update(delta) || !this.walker.active) this.finishErrand();
      return;
    }
    if (this.held || this.route.length === 0) return;
    if (this.walking) {
      if (this.walker.update(delta) || !this.walker.active) {
        this.walking = false;
        const here = this.route[this.index];
        this.wait = here?.waitMs ?? 1500;
        this.sprite.stopAndFace(here?.facing ?? this.restFacing());
      }
      return;
    }
    this.wait -= delta;
    if (this.wait > 0) return;
    this.index = (this.index + 1) % this.route.length;
    const next = this.route[this.index];
    if (!next) return;
    this.walker.follow([next]);
    this.walking = true;
  }

  hold(lookAt?: Point): void {
    this.held = true;
    this.walker.stop();
    if (this.walking && this.route.length) {
      // Resume towards the same point afterwards.
      this.index = (this.index - 1 + this.route.length) % this.route.length;
    }
    this.walking = false;
    if (lookAt && this.sprite.pose === 'stand') {
      const dx = lookAt.x - this.sprite.x;
      const dy = lookAt.y - this.sprite.y;
      this.sprite.stopAndFace(
        Math.abs(dx) > Math.abs(dy) ? (dx > 0 ? 'right' : 'left') : dy > 0 ? 'down' : 'up',
      );
    }
  }

  release(): void {
    if (this.errand) this.finishErrand();
    this.held = false;
    this.wait = Phaser.Math.Between(800, 2000);
    if (this.offRoute && this.route.length) {
      // Back to the nearest route point (pathfinding), then the route goes on from there.
      this.offRoute = false;
      let best = 0;
      this.route.forEach((r, i) => {
        const here = this.route[best];
        if (
          here &&
          Math.hypot(r.x - this.sprite.x, r.y - this.sprite.y) <
            Math.hypot(here.x - this.sprite.x, here.y - this.sprite.y)
        )
          best = i;
      });
      const target = this.route[best];
      if (target && this.walker.start(target)) {
        this.index = best;
        this.walking = true;
      }
    }
  }

  /**
   * Walks to `to` with pathfinding (off the route) and stays held there until `release()`.
   * Resolves on arrival (immediately when there is no way).
   */
  walkTo(to: Point, facing?: Direction): Promise<void> {
    this.hold();
    this.offRoute = true;
    return new Promise((resolve) => {
      if (Math.hypot(to.x - this.sprite.x, to.y - this.sprite.y) < 2 || !this.walker.start(to)) {
        if (facing) this.sprite.stopAndFace(facing);
        resolve();
        return;
      }
      this.errand = { resolve, facing };
    });
  }

  private finishErrand(): void {
    const errand = this.errand;
    this.errand = null;
    this.walker.stop();
    if (errand?.facing) this.sprite.stopAndFace(errand.facing);
    errand?.resolve();
  }

  destroy(): void {
    this.errand = null;
    this.walker.stop();
    this.sprite.destroy();
  }

  /** After walking, the bartender faces the counter and the others their usual side. */
  private restFacing(): Character['facing'] {
    return (this.placement.role as string) === 'bartender' ? 'down' : this.placement.facing;
  }
}
