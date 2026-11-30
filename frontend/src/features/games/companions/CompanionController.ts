import Phaser from 'phaser';
import type { NavGrid } from '../apartment/nav';
import type { NpcSpot } from '../babi/model';
import { DIRECTIONS, type Direction, type Point } from '../overworld/world';
import { bitmapText } from '../overworld/ui';
import { Character } from '../entities/Character';
import type { Companionable } from '../entities/Companionable';
import { PathWalker } from '../entities/PathWalker';
import type { CompanionDefinition } from './definitions';
import { Breadcrumbs, planFollow, steerAxis, type FollowPlan } from './follow';

/** Runtime states (never saved: only `save.companions` assignments are). */
export type CompanionState =
  | 'following'
  | 'walking_alongside'
  | 'idle'
  | 'waiting'
  | 'interacting'
  | 'sitting'
  | 'in_activity'
  | 'returning'
  | 'transitioning';

export interface CompanionHost {
  scene: Phaser.Scene;
  hero: Character;
  nav(): NavGrid;
  /** Luís is in an open area (side-by-side walking allowed). */
  sideBySide(): boolean;
  /** Luís is walking (pressed a direction). */
  heroMoving(): boolean;
}

type Mode =
  | { kind: 'base' }
  | { kind: 'held' }
  | { kind: 'spot'; spot: NpcSpot; walking: boolean; onArrive?: () => void }
  | { kind: 'leave'; done: () => void; fading: boolean; timer: number }
  | { kind: 'hidden' };

/**
 * Princess Babi walking the world with Luís. Follows his breadcrumbs (re-planned a few times
 * a second, steered every frame), walks beside him in open areas, plans a NavGrid path only
 * when blocked, and if she is ever left far behind she is put back on the trail OFF camera
 * (never a visible teleport, at most once every few seconds). She never collides with Luís,
 * so she can't block a doorway. Implements Companionable: scenes' activities work with her
 * exactly as with her independent self.
 */
export class CompanionController implements Companionable {
  readonly sprite: Character;
  private base: 'follow' | 'wait';
  private mode: Mode = { kind: 'base' };
  private readonly trail: Breadcrumbs;
  private walker: PathWalker | null = null;
  private plan: FollowPlan = { kind: 'stay', face: null };
  private think = 0;
  private now = 0;
  private lastReposition = -Infinity;
  private axis: 'x' | 'y' = 'x';
  private walking = false;
  private stuck = 0;
  private last: Point;
  private pathing = false;
  private idleFor = 0;
  private nextGesture: number;
  private spots: readonly NpcSpot[] = [];
  private current: NpcSpot | null = null;

  constructor(
    private readonly host: CompanionHost,
    readonly definition: CompanionDefinition,
    at: Point,
    facing: Direction,
    mode: 'follow' | 'wait',
  ) {
    this.sprite = new Character(host.scene, at.x, at.y, definition.characterId, { facing });
    this.sprite.setImmovable(true);
    this.base = mode;
    const f = definition.follow;
    this.trail = new Breadcrumbs(f.trailSpacing, f.trailLength);
    this.trail.reset({ x: host.hero.x, y: host.hero.y });
    this.last = { x: at.x, y: at.y };
    this.nextGesture = this.gestureDelay();
  }

  get state(): CompanionState {
    switch (this.mode.kind) {
      case 'held':
        return 'interacting';
      case 'spot':
        return this.mode.walking ? 'in_activity' : 'sitting';
      case 'leave':
        return 'returning';
      case 'hidden':
        return 'transitioning';
      default:
        if (this.base === 'wait') return 'waiting';
        if (this.plan.kind === 'stay') return 'idle';
        return this.host.sideBySide() ? 'walking_alongside' : 'following';
    }
  }

  get isWaiting(): boolean {
    return this.base === 'wait';
  }

  get spot(): NpcSpot | null {
    return this.mode.kind === 'spot' && !this.mode.walking ? this.current : null;
  }

  get isHeld(): boolean {
    return this.mode.kind === 'held';
  }

  /** Her resting points on this map (scenes' `NpcSpots`), for `goToId`. */
  useSpots(spots: readonly NpcSpot[]): this {
    this.spots = spots;
    return this;
  }

  follow(): void {
    this.base = 'follow';
    this.trail.reset({ x: this.host.hero.x, y: this.host.hero.y });
    if (this.mode.kind !== 'held') this.mode = { kind: 'base' };
  }

  wait(): void {
    this.base = 'wait';
    this.stopWalking();
    if (this.mode.kind !== 'held') this.mode = { kind: 'base' };
  }

  /** Not drawn until `reveal()` (e.g. while the fast-travel arrival plays). */
  hide(): void {
    this.stopWalking();
    this.sprite.setVisible(false);
    this.mode = { kind: 'hidden' };
  }

  reveal(): void {
    if (this.mode.kind !== 'hidden') return;
    this.sprite.setAlpha(0).setVisible(true);
    this.host.scene.tweens.add({ targets: this.sprite, alpha: 1, duration: 300 });
    this.mode = { kind: 'base' };
  }

  hold(lookAt?: Point): void {
    this.stopWalking();
    this.mode = { kind: 'held' };
    if (lookAt && this.sprite.pose === 'stand') this.sprite.stopAndFace(this.towards(lookAt));
  }

  release(): void {
    if (this.mode.kind !== 'held' && this.mode.kind !== 'spot') return;
    this.standUp();
    this.current = null;
    this.mode = { kind: 'base' };
    this.trail.reset({ x: this.host.hero.x, y: this.host.hero.y });
  }

  goTo(spot: NpcSpot, onArrive?: () => void): void {
    this.standUp();
    this.current = null;
    const walker = this.ensureWalker();
    const approach = this.approachOf(spot);
    if (!walker.start(approach)) {
      this.settle(spot, onArrive);
      return;
    }
    this.mode = { kind: 'spot', spot, walking: true, onArrive };
  }

  goToId(id: string, onArrive?: () => void): boolean {
    const spot = this.spots.find((s) => s.id === id);
    if (!spot) return false;
    this.goTo(spot, onArrive);
    return true;
  }

  /** "Nos vemos depois!": walks away (to `to`, or away from Luís) and fades out. */
  leave(to: Point | null): Promise<void> {
    this.standUp();
    return new Promise((done) => {
      const target = to ?? this.awayFromHero();
      if (target) this.ensureWalker().start(target);
      this.mode = { kind: 'leave', done, fading: false, timer: 0 };
    });
  }

  update(delta: number): void {
    this.now += delta;
    const hero = this.host.hero;
    if (this.host.heroMoving()) this.trail.record({ x: hero.x, y: hero.y });
    const m = this.mode;
    switch (m.kind) {
      case 'hidden':
      case 'held':
        return;
      case 'spot':
        return this.updateSpot(m, delta);
      case 'leave':
        return this.updateLeave(m, delta);
      default:
        if (this.base === 'wait') return this.updateIdle(delta, true);
        return this.updateFollow(delta);
    }
  }

  destroy(): void {
    this.walker?.stop();
    this.sprite.destroy();
  }

  // --- following -----------------------------------------------------------------------

  private updateFollow(delta: number): void {
    const hero = this.host.hero;
    if (this.pathing && this.walker) {
      const arrived = this.walker.update(delta);
      if (arrived || !this.walker.active) this.pathing = false;
      // Luís went far from where the path was planned to: plan again soon.
      this.think -= delta;
      if (this.think > 0 || this.pathing === false) return;
      this.walker.stop();
      this.pathing = false;
    }
    this.think -= delta;
    if (this.think <= 0) {
      this.think = this.definition.follow.thinkMs;
      const nav = this.host.nav();
      const cam = this.host.scene.cameras.main.worldView;
      this.plan = planFollow({
        self: { x: this.sprite.x, y: this.sprite.y },
        hero: { x: hero.x, y: hero.y },
        heroFacing: hero.facing,
        heroMoving: this.host.heroMoving(),
        walking: this.walking,
        trail: this.trail,
        config: this.definition.follow,
        sideBySide: this.host.sideBySide(),
        isOpen: (p) => {
          const t = nav.tileAt(p);
          return nav.walkable(t.tx, t.ty);
        },
        isHidden: (p) =>
          p.x < cam.x - 8 || p.x > cam.right + 8 || p.y < cam.y - 4 || p.y - 24 > cam.bottom + 4,
        now: this.now,
        lastReposition: this.lastReposition,
      });
    }
    const plan = this.plan;
    if (plan.kind === 'reposition') {
      this.sprite.walk(null);
      this.sprite.setPosition(plan.to.x, plan.to.y);
      this.lastReposition = this.now;
      this.last = { ...plan.to };
      this.stuck = 0;
      this.plan = { kind: 'stay', face: null };
      return;
    }
    if (plan.kind === 'stay') {
      this.stopWalking();
      if (plan.face && this.sprite.facing !== plan.face && this.idleFor === 0) {
        this.sprite.stopAndFace(plan.face);
      }
      this.updateIdle(delta, false);
      return;
    }
    this.idleFor = 0;
    const speed =
      this.sprite.definition.speed * (plan.fast ? this.definition.follow.catchUpFactor : 1);
    const step = steerAxis(this.sprite, plan.to, this.axis);
    this.axis = step.axis;
    if (!step.dir) {
      this.stopWalking();
      return;
    }
    this.sprite.walk(step.dir, speed);
    this.walking = true;
    // Blocked (a wall between her and the trail point): plan a real path once.
    const moved = Math.hypot(this.sprite.x - this.last.x, this.sprite.y - this.last.y);
    this.last = { x: this.sprite.x, y: this.sprite.y };
    this.stuck = moved < 0.2 ? this.stuck + delta : 0;
    if (this.stuck > this.definition.follow.stuckMs) {
      this.stuck = 0;
      const walker = this.ensureWalker();
      this.pathing = walker.start(plan.to);
      this.think = 1200;
    }
  }

  /** Idle companionship: now and then she looks around or shows a little symbol. */
  private updateIdle(delta: number, waiting: boolean): void {
    if (!waiting && this.host.heroMoving()) {
      this.idleFor = 0;
      return;
    }
    this.idleFor += delta;
    if (this.idleFor < this.definition.idle.afterMs) return;
    this.nextGesture -= delta;
    if (this.nextGesture > 0) return;
    this.nextGesture = this.gestureDelay();
    if (this.sprite.pose !== 'stand') return;
    const visible = this.host.scene.cameras.main.worldView.contains(this.sprite.x, this.sprite.y);
    if (!visible) return;
    if (Math.random() < 0.5) {
      const options = DIRECTIONS.filter((d) => d !== this.sprite.facing);
      this.sprite.stopAndFace(Phaser.Utils.Array.GetRandom([...options]) as Direction);
    } else {
      const emotes = this.definition.idle.emotes;
      const text = Phaser.Utils.Array.GetRandom([...emotes]) as string | undefined;
      if (text) this.emote(text);
    }
  }

  private emote(text: string): void {
    const t = bitmapText(this.host.scene, this.sprite.x, this.sprite.y - 30, text)
      .setOrigin(0.5, 1)
      .setTint(0xe0569a)
      .setDepth(this.sprite.depth + 1);
    this.host.scene.tweens.add({
      targets: t,
      y: t.y - 8,
      alpha: 0,
      duration: 1400,
      ease: 'Sine.Out',
      onComplete: () => t.destroy(),
    });
  }

  // --- spots and leaving ---------------------------------------------------------------

  private updateSpot(m: Extract<Mode, { kind: 'spot' }>, delta: number): void {
    if (m.walking) {
      const w = this.walker;
      if (!w || w.update(delta) || !w.active) this.settle(m.spot, m.onArrive);
      return;
    }
    // Luís walked away from the activity: she comes along (back to her previous state).
    const h = this.host.hero;
    if (this.base === 'follow' && Math.hypot(h.x - this.sprite.x, h.y - this.sprite.y) > 80) {
      this.release();
    }
  }

  private updateLeave(m: Extract<Mode, { kind: 'leave' }>, delta: number): void {
    this.walker?.update(delta);
    m.timer += delta;
    if (!m.fading && (m.timer > 700 || !this.walker?.active)) {
      m.fading = true;
      this.host.scene.tweens.add({
        targets: this.sprite,
        alpha: 0,
        duration: 700,
        onComplete: () => {
          this.walker?.stop();
          this.sprite.setVisible(false);
          m.done();
        },
      });
    }
  }

  private settle(spot: NpcSpot, onArrive?: () => void): void {
    this.walker?.stop();
    this.sprite.setPosition(spot.x, spot.y);
    if (spot.pose === 'sit') this.sprite.setPose('sit', spot.facing);
    else this.sprite.stopAndFace(spot.facing);
    this.current = spot;
    this.mode = { kind: 'spot', spot, walking: false };
    onArrive?.();
  }

  // --- helpers -------------------------------------------------------------------------

  private ensureWalker(): PathWalker {
    this.walker ??= new PathWalker(this.sprite, this.host.nav());
    return this.walker;
  }

  private stopWalking(): void {
    if (this.pathing) this.walker?.stop();
    this.pathing = false;
    this.walking = false;
    this.stuck = 0;
    if (this.sprite.body && this.sprite.pose === 'stand') this.sprite.walk(null);
  }

  private gestureDelay(): number {
    const [a, b] = this.definition.idle.everyMs;
    return Phaser.Math.Between(a, b);
  }

  private towards(p: Point): Direction {
    const dx = p.x - this.sprite.x;
    const dy = p.y - this.sprite.y;
    return Math.abs(dx) > Math.abs(dy) ? (dx > 0 ? 'right' : 'left') : dy > 0 ? 'down' : 'up';
  }

  private approachOf(spot: NpcSpot): Point {
    if (spot.pose !== 'sit') return spot;
    const nav = this.host.nav();
    const tile = nav.nearestWalkable(nav.tileAt(spot));
    return tile ? nav.feetOf(tile) : spot;
  }

  /** A walkable tile about five tiles away from Luís, on her side. */
  private awayFromHero(): Point | null {
    const nav = this.host.nav();
    const h = this.host.hero;
    const dx = this.sprite.x - h.x;
    const dy = this.sprite.y - h.y;
    const d = Math.max(1, Math.hypot(dx, dy));
    const want = { x: this.sprite.x + (dx / d) * 80, y: this.sprite.y + (dy / d) * 80 };
    const tile = nav.nearestWalkable(nav.tileAt(want), 4);
    return tile ? nav.feetOf(tile) : null;
  }

  private standUp(): void {
    if (this.sprite.pose === 'stand') return;
    const nav = this.host.nav();
    const tile = nav.nearestWalkable(nav.tileAt(this.sprite));
    this.sprite.setPose('stand');
    if (tile) {
      const p = nav.feetOf(tile);
      this.sprite.setPosition(p.x, p.y);
    }
  }
}
