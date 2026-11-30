import Phaser from 'phaser';
import type { NavGrid } from '../apartment/nav';
import type { NpcSpot } from '../babi/model';
import { nextSpot } from '../babi/model';
import type { NpcPlacement } from '../characters/npcs';
import type { Point } from '../overworld/world';
import { Character } from './Character';
import { PathWalker } from './PathWalker';

type State =
  | { kind: 'walk'; spot: NpcSpot; onArrive?: () => void }
  | { kind: 'stay'; spot: NpcSpot | null; timer: number }
  | { kind: 'held' };

/**
 * Someone who lives in a home (Princess Babi): spends a while at one of her resting points
 * (`NpcSpots` in Tiled: sofa, bookshelf, record player, desk...), then walks to another
 * through the doorways. Sitting spots seat her on the furniture. `hold()` freezes her while
 * the player talks to her or shares an activity.
 */
export class Resident {
  readonly sprite: Character;
  private state: State;
  private readonly walker: PathWalker;
  private current: NpcSpot | null = null;

  constructor(
    scene: Phaser.Scene,
    placement: NpcPlacement,
    private readonly nav: NavGrid,
    private readonly spots: readonly NpcSpot[],
    private readonly dwell: [number, number] = [18000, 40000],
  ) {
    this.sprite = new Character(scene, placement.x, placement.y, placement.characterId, {
      facing: placement.facing,
    });
    this.sprite.setImmovable(true);
    this.walker = new PathWalker(this.sprite, nav);
    this.state = { kind: 'stay', spot: null, timer: Phaser.Math.Between(4000, 9000) };
  }

  get spot(): NpcSpot | null {
    return this.current;
  }

  get isHeld(): boolean {
    return this.state.kind === 'held';
  }

  update(delta: number): void {
    const s = this.state;
    if (s.kind === 'held') return;
    if (s.kind === 'walk') {
      if (this.walker.update(delta)) this.settle(s.spot, s.onArrive);
      else if (!this.walker.active) this.settle(s.spot, s.onArrive);
      return;
    }
    s.timer -= delta;
    if (s.timer <= 0) {
      const spot = nextSpot(this.spots, this.current?.id ?? null, Math.random());
      if (spot) this.goTo(spot);
      else this.state = { kind: 'stay', spot: null, timer: 10000 };
    }
  }

  /** Walk to a resting point (e.g. the sofa when the player sits there). */
  goTo(spot: NpcSpot, onArrive?: () => void): void {
    this.standUp();
    this.current = null;
    const approach = this.approachOf(spot);
    if (!this.walker.start(approach)) {
      this.settle(spot, onArrive);
      return;
    }
    this.state = { kind: 'walk', spot, onArrive };
  }

  goToId(id: string, onArrive?: () => void): boolean {
    const spot = this.spots.find((s) => s.id === id);
    if (!spot) return false;
    this.goTo(spot, onArrive);
    return true;
  }

  /** Stop and look at someone (talking). */
  hold(lookAt?: Point): void {
    this.walker.stop();
    this.state = { kind: 'held' };
    if (lookAt && this.sprite.pose === 'stand') {
      const dx = lookAt.x - this.sprite.x;
      const dy = lookAt.y - this.sprite.y;
      this.sprite.stopAndFace(
        Math.abs(dx) > Math.abs(dy) ? (dx > 0 ? 'right' : 'left') : dy > 0 ? 'down' : 'up',
      );
    }
  }

  /** Back to her routine (stays where she is for a while first). */
  release(stayMs = Phaser.Math.Between(8000, 16000)): void {
    if (this.state.kind !== 'held') return;
    this.state = { kind: 'stay', spot: this.current, timer: stayMs };
  }

  destroy(): void {
    this.walker.stop();
    this.sprite.destroy();
  }

  private approachOf(spot: NpcSpot): Point {
    if (spot.pose !== 'sit') return spot;
    const tile = this.nav.nearestWalkable(this.nav.tileAt(spot));
    return tile ? this.nav.feetOf(tile) : spot;
  }

  private settle(spot: NpcSpot, onArrive?: () => void): void {
    this.walker.stop();
    this.sprite.setPosition(spot.x, spot.y);
    if (spot.pose === 'sit') this.sprite.setPose('sit', spot.facing);
    else this.sprite.stopAndFace(spot.facing);
    this.current = spot;
    this.state = {
      kind: 'stay',
      spot,
      timer: Phaser.Math.Between(this.dwell[0], this.dwell[1]),
    };
    onArrive?.();
  }

  /** Off the furniture, onto the nearest floor tile. */
  private standUp(): void {
    if (this.sprite.pose === 'stand') return;
    const tile = this.nav.nearestWalkable(this.nav.tileAt(this.sprite));
    this.sprite.setPose('stand');
    if (tile) {
      const p = this.nav.feetOf(tile);
      this.sprite.setPosition(p.x, p.y);
    }
  }
}
