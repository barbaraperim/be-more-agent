import Phaser from 'phaser';
import type { NpcPlacement } from '../characters/npcs';
import { DIRECTIONS, type Direction, type Point } from '../overworld/world';
import type { NavGrid } from '../apartment/nav';
import type { CatStateId } from '../cats/definitions';
import { Character } from './Character';
import { PathWalker } from './PathWalker';

export type CatActivity =
  'rest' | 'sleep' | 'eat' | 'groom' | 'stretch' | 'play' | 'observe' | 'affection';

/** Why a cat walks somewhere (what Luís sees: approaching, returning, hiding...). */
export type CatIntent = 'approaching' | 'returning' | 'exploring' | 'hiding';

export interface CatTarget extends Point {
  /** On a sofa/bed: the cat hops onto it instead of walking there. */
  onFurniture?: boolean;
  facing?: Direction;
  /** The CatSpot's `near` (sofa, bed...): what the Catedex records as a resting place. */
  near?: string;
}

export interface CatHooks {
  /** Z's above a sleeping cat; returns a stop function. */
  sleepFx(cat: Cat): () => void;
  meow(cat: Cat): void;
  /** Optional animation key for an activity (cats/definitions `animations`). */
  animationFor?(cat: Cat, activity: CatActivity): string | undefined;
}

/** What an activity looks like to Luís (and the Catedex). */
export const STATE_OF: Readonly<Record<CatActivity, CatStateId>> = {
  rest: 'sitting',
  sleep: 'sleeping',
  eat: 'eating',
  groom: 'grooming',
  stretch: 'stretching',
  play: 'playing',
  observe: 'observing',
  affection: 'receiving_affection',
};

type Mode =
  | { kind: 'wander'; heading: Direction | null; timer: number }
  | {
      kind: 'goto';
      target: CatTarget;
      then: CatActivity;
      duration: number;
      onArrive?: () => void;
      intent: CatIntent;
      axis: 'x' | 'y';
      axisTimer: number;
      stuck: number;
      /** Following a planned path (homes with a NavGrid) instead of greedy steering. */
      pathing: boolean;
    }
  | { kind: 'stay'; activity: CatActivity; timer: number; onDone?: () => void }
  | { kind: 'follow'; target: Character; timer: number }
  | { kind: 'hop' };

/**
 * A cat living indoors. Wanders, sits, naps in its favourite spots, comes running when the
 * bowl is filled, follows the player for a while after some affection, and meows now and
 * then. Cats never collide with the player, so they can't block a doorway or trap anyone.
 */
export class Cat {
  readonly sprite: Character;
  readonly id: string;
  private mode: Mode;
  private readonly home: Point;
  private stopFx: (() => void) | null = null;
  private meowTimer: number;
  private lastPos: Point;
  /** Where the cat stood before hopping onto furniture (to hop back down). */
  private floorSpot: Point | null = null;
  private readonly wanderRadius: number;
  private walker: PathWalker | null = null;
  private nav: NavGrid | null = null;
  /** Off when a CatBrain (HomeScene) decides naps and routines instead of the cat itself. */
  autonomous = true;
  /** Where it is resting now (null when walking or not on a spot). */
  restingAt: CatTarget | null = null;
  /** The last nap just ended (a stretch is likely). */
  justWoke = false;

  constructor(
    private readonly scene: Phaser.Scene,
    placement: NpcPlacement,
    private readonly hooks: CatHooks,
    private readonly restSpots: () => CatTarget[],
  ) {
    this.id = placement.characterId;
    this.sprite = new Character(scene, placement.x, placement.y, placement.characterId, {
      facing: placement.facing,
    });
    this.home = { x: placement.x, y: placement.y };
    this.mode = { kind: 'wander', heading: null, timer: Phaser.Math.Between(600, 2000) };
    this.meowTimer = Phaser.Math.Between(6000, 14000);
    this.lastPos = { x: placement.x, y: placement.y };
    this.wanderRadius = placement.wanderRadius;
  }

  /** Plan real paths (through doorways) when going somewhere. */
  useNav(nav: NavGrid): this {
    this.walker = new PathWalker(this.sprite, nav);
    this.nav = nav;
    return this;
  }

  get isIdle(): boolean {
    return this.mode.kind === 'wander';
  }

  /** What Luís can see it doing (Catedex observations, "Observar"). */
  get state(): CatStateId {
    const m = this.mode;
    switch (m.kind) {
      case 'wander':
        return m.heading ? 'wandering' : 'idle';
      case 'goto':
        return m.intent;
      case 'follow':
        return 'following';
      case 'hop':
        return 'exploring';
      case 'stay':
        return STATE_OF[m.activity];
    }
  }

  get activity(): CatActivity | 'walk' | null {
    if (this.mode.kind === 'stay') return this.mode.activity;
    if (this.mode.kind === 'wander') return this.mode.heading ? 'walk' : null;
    return 'walk';
  }

  /** Walk (or hop) to a spot, then rest/sleep/eat there for `duration` ms. */
  goTo(
    target: CatTarget,
    then: CatActivity,
    duration: number,
    onArrive?: () => void,
    intent: CatIntent = 'returning',
  ): void {
    this.endActivity();
    this.leaveFurniture();
    this.restingAt = null;
    let pathing = false;
    if (this.walker && this.nav) {
      // On furniture: walk to the nearest floor tile, then hop up.
      const tile = this.nav.nearestWalkable(this.nav.tileAt(target));
      const approach = target.onFurniture && tile ? this.nav.feetOf(tile) : target;
      pathing = this.walker.start(approach);
    }
    this.mode = {
      kind: 'goto',
      target,
      then,
      duration,
      onArrive,
      intent,
      axis: 'x',
      axisTimer: 0,
      stuck: 0,
      pathing,
    };
  }

  follow(target: Character, ms = 7000): void {
    this.walker?.stop();
    this.endActivity();
    this.leaveFurniture();
    this.restingAt = null;
    this.mode = { kind: 'follow', target, timer: ms };
  }

  /** Does something where it stands (groom, stretch, play...) for `duration` ms. */
  doHere(activity: CatActivity, duration: number, onDone?: () => void): void {
    this.walker?.stop();
    this.endActivity();
    if (this.mode.kind === 'hop') return;
    this.sprite.walk(null);
    if (activity !== 'groom' && activity !== 'stretch' && activity !== 'play') {
      this.leaveFurniture();
    } else if (this.floorSpot) {
      // Still on the sofa/bed: stays seated there (no body on furniture).
      this.sprite.setPose('sit', this.sprite.facing);
    }
    this.startActivity(activity);
    this.mode = { kind: 'stay', activity, timer: duration, onDone };
  }

  /** Stop and look at someone (when being petted). */
  face(point: Point): void {
    const dx = point.x - this.sprite.x;
    const dy = point.y - this.sprite.y;
    const dir: Direction =
      Math.abs(dx) > Math.abs(dy) ? (dx > 0 ? 'right' : 'left') : dy > 0 ? 'down' : 'up';
    if (this.sprite.pose === 'stand' && this.mode.kind !== 'hop') this.sprite.stopAndFace(dir);
  }

  update(delta: number): void {
    this.meowTimer -= delta;
    if (this.meowTimer <= 0) {
      this.meowTimer = Phaser.Math.Between(9000, 22000);
      if (this.mode.kind !== 'stay' || this.mode.activity !== 'sleep') this.hooks.meow(this);
    }

    switch (this.mode.kind) {
      case 'wander':
        return this.updateWander(this.mode, delta);
      case 'goto':
        return this.updateGoto(this.mode, delta);
      case 'stay':
        this.mode.timer -= delta;
        if (this.mode.timer <= 0) {
          const done = this.mode.onDone;
          this.justWoke = this.mode.activity === 'sleep';
          this.restingAt = null;
          this.endActivity();
          this.leaveFurniture();
          this.mode = { kind: 'wander', heading: null, timer: Phaser.Math.Between(800, 2500) };
          done?.();
        }
        return;
      case 'follow':
        return this.updateFollow(this.mode, delta);
      case 'hop':
        return;
    }
  }

  destroy(): void {
    // When the whole game is torn down the sprite (and its body) may already be gone.
    if (this.sprite.body) this.endActivity();
    this.sprite.destroy();
  }

  // --- behaviours ----------------------------------------------------------------------

  private updateWander(mode: Extract<Mode, { kind: 'wander' }>, delta: number): void {
    const dx = this.sprite.x - this.home.x;
    const dy = this.sprite.y - this.home.y;
    if (Math.hypot(dx, dy) > this.wanderRadius && mode.heading === null) {
      mode.heading =
        Math.abs(dx) > Math.abs(dy) ? (dx > 0 ? 'left' : 'right') : dy > 0 ? 'up' : 'down';
      mode.timer = 500;
    }
    mode.timer -= delta;
    if (mode.timer <= 0) {
      if (mode.heading) {
        mode.heading = null;
        mode.timer = Phaser.Math.Between(1200, 3500);
        // Sometimes a cat decides it is nap time in one of its spots.
        const spots = this.restSpots();
        if (this.autonomous && spots.length > 0 && Math.random() < 0.18) {
          const spot = Phaser.Utils.Array.GetRandom(spots) as CatTarget;
          this.goTo(spot, Math.random() < 0.5 ? 'sleep' : 'rest', Phaser.Math.Between(9000, 20000));
          return;
        }
      } else {
        mode.heading = Phaser.Utils.Array.GetRandom([...DIRECTIONS]) as Direction;
        mode.timer = Phaser.Math.Between(400, 1100);
      }
    }
    this.sprite.walk(mode.heading);
  }

  private updateGoto(mode: Extract<Mode, { kind: 'goto' }>, delta: number): void {
    if (mode.pathing && this.walker) {
      if (this.walker.update(delta) || !this.walker.active) this.arrive(mode);
      return;
    }
    const feet = this.sprite.feet;
    const dx = mode.target.x - feet.x;
    const dy = mode.target.y - 2 - feet.y;
    const dist = Math.hypot(dx, dy);
    if (dist < 4 || (mode.target.onFurniture && dist < 26)) {
      this.arrive(mode);
      return;
    }
    // Greedy steering along one axis; switch axis when blocked; hop if really stuck
    // (cats jump over things anyway).
    const moved = Math.hypot(this.sprite.x - this.lastPos.x, this.sprite.y - this.lastPos.y);
    this.lastPos = { x: this.sprite.x, y: this.sprite.y };
    mode.stuck = moved < 0.2 ? mode.stuck + delta : Math.max(0, mode.stuck - delta);
    mode.axisTimer -= delta;
    if (mode.axisTimer <= 0) {
      const preferX = Math.abs(dx) > Math.abs(dy);
      mode.axis = mode.stuck > 250 ? (mode.axis === 'x' ? 'y' : 'x') : preferX ? 'x' : 'y';
      if (Math.abs(mode.axis === 'x' ? dx : dy) < 2) mode.axis = mode.axis === 'x' ? 'y' : 'x';
      mode.axisTimer = mode.stuck > 250 ? 450 : 120;
    }
    if (mode.stuck > 1600) {
      this.arrive(mode);
      return;
    }
    const dir: Direction = mode.axis === 'x' ? (dx > 0 ? 'right' : 'left') : dy > 0 ? 'down' : 'up';
    this.sprite.walk(dir);
  }

  private updateFollow(mode: Extract<Mode, { kind: 'follow' }>, delta: number): void {
    mode.timer -= delta;
    if (mode.timer <= 0 || !mode.target.active) {
      this.mode = { kind: 'wander', heading: null, timer: 1500 };
      this.sprite.walk(null);
      return;
    }
    const t = mode.target.feet;
    const f = this.sprite.feet;
    const dx = t.x - f.x;
    const dy = t.y - f.y;
    if (Math.hypot(dx, dy) < 22) {
      this.sprite.walk(null);
      return;
    }
    this.sprite.walk(
      Math.abs(dx) > Math.abs(dy) ? (dx > 0 ? 'right' : 'left') : dy > 0 ? 'down' : 'up',
    );
  }

  private arrive(mode: Extract<Mode, { kind: 'goto' }>): void {
    const { target } = mode;
    const settle = () => {
      if (target.facing) this.sprite.stopAndFace(target.facing);
      this.sprite.setPose(
        target.onFurniture || mode.then !== 'eat' ? 'sit' : 'stand',
        this.sprite.facing,
      );
      this.startActivity(mode.then);
      this.restingAt = target;
      this.mode = { kind: 'stay', activity: mode.then, timer: mode.duration };
      mode.onArrive?.();
    };
    const feet = this.sprite.feet;
    if (Math.hypot(target.x - feet.x, target.y - 2 - feet.y) < 4) {
      this.sprite.walk(null);
      settle();
      return;
    }
    // Hop: a little arc onto the spot (the body is off while airborne and while sitting there).
    if (target.onFurniture) this.floorSpot = { x: this.sprite.x, y: this.sprite.y };
    this.hop(target.x, target.y, settle);
  }

  private hop(x: number, y: number, done: () => void): void {
    this.mode = { kind: 'hop' };
    this.sprite.walk(null);
    (this.sprite.body as Phaser.Physics.Arcade.Body).enable = false;
    const startX = this.sprite.x;
    const startY = this.sprite.y;
    this.scene.tweens.addCounter({
      from: 0,
      to: 1,
      duration: 380,
      ease: 'Sine.InOut',
      onUpdate: (tw) => {
        const t = tw.getValue() ?? 0;
        this.sprite.setPosition(
          Phaser.Math.Linear(startX, x, t),
          Phaser.Math.Linear(startY, y, t) - Math.sin(t * Math.PI) * 10,
        );
      },
      onComplete: () => {
        this.sprite.setPosition(x, y);
        done();
      },
    });
  }

  private startActivity(activity: CatActivity): void {
    this.endActivity();
    const key = this.hooks.animationFor?.(this, activity);
    if (key && this.scene.anims.exists(key)) {
      // A dedicated animation exists (optional asset): play it, back to the walk sheet after.
      this.sprite.play(key);
      this.stopFx = () => this.sprite.walk(null);
      return;
    }
    if (activity === 'sleep') this.stopFx = this.hooks.sleepFx(this);
    if (activity === 'groom') {
      // Fallback without art: a slow little head bob.
      const tween = this.scene.tweens.add({
        targets: this.sprite,
        angle: { from: -4, to: 4 },
        yoyo: true,
        repeat: -1,
        duration: 260,
      });
      this.stopFx = () => {
        tween.stop();
        this.sprite.setAngle(0);
      };
    }
    if (activity === 'stretch') {
      const tween = this.scene.tweens.add({
        targets: this.sprite,
        scaleX: 1.2,
        scaleY: 0.85,
        yoyo: true,
        duration: 450,
        hold: 250,
      });
      this.stopFx = () => {
        tween.stop();
        this.sprite.setScale(1);
      };
    }
    if (activity === 'play') {
      const tween = this.scene.tweens.add({
        targets: this.sprite,
        y: '-=4',
        yoyo: true,
        repeat: -1,
        duration: 160,
        repeatDelay: 220,
      });
      const y = this.sprite.y;
      this.stopFx = () => {
        tween.stop();
        this.sprite.setY(y);
      };
    }
    if (activity === 'eat') {
      const tween = this.scene.tweens.add({
        targets: this.sprite,
        y: '+=1',
        yoyo: true,
        repeat: -1,
        duration: 220,
      });
      this.stopFx = () => tween.stop();
    }
  }

  private endActivity(): void {
    this.stopFx?.();
    this.stopFx = null;
    if (this.mode.kind === 'stay') this.sprite.setPose('stand');
  }

  /** Back on the floor after sitting on a sofa or bed. */
  private leaveFurniture(): void {
    if (!this.floorSpot) {
      (this.sprite.body as Phaser.Physics.Arcade.Body).enable = true;
      return;
    }
    const spot = this.floorSpot;
    this.floorSpot = null;
    this.sprite.setPosition(spot.x, spot.y);
    this.sprite.setPose('stand');
  }
}
