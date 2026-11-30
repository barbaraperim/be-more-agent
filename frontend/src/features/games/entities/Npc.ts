import Phaser from 'phaser';
import type { NpcPlacement } from '../characters/npcs';
import { DIRECTIONS, type Direction } from '../overworld/world';
import { Character } from './Character';

/**
 * A non-player character with a tiny behaviour loop: `idle` stands still, `wander` alternates
 * short walks and pauses around its start point. Cat following/fleeing will plug in here.
 */
export class Npc {
  readonly sprite: Character;
  private readonly home: { x: number; y: number };
  private timer: number;
  private heading: Direction | null = null;

  constructor(
    scene: Phaser.Scene,
    private readonly placement: NpcPlacement,
  ) {
    this.sprite = new Character(scene, placement.x, placement.y, placement.characterId, {
      facing: placement.facing,
    });
    this.sprite.setImmovable(true);
    this.home = { x: placement.x, y: placement.y };
    this.timer = Phaser.Math.Between(500, 1800);
  }

  update(delta: number): void {
    if (this.placement.behavior !== 'wander') return;

    const dx = this.sprite.x - this.home.x;
    const dy = this.sprite.y - this.home.y;
    if (Math.hypot(dx, dy) > this.placement.wanderRadius) {
      // Too far: walk back along the longer axis.
      this.heading =
        Math.abs(dx) > Math.abs(dy) ? (dx > 0 ? 'left' : 'right') : dy > 0 ? 'up' : 'down';
      this.timer = 300;
    }

    this.timer -= delta;
    if (this.timer <= 0) {
      if (this.heading || Math.random() < 0.35) {
        this.heading = null;
        this.timer = Phaser.Math.Between(900, 2600);
      } else {
        this.heading = Phaser.Utils.Array.GetRandom([...DIRECTIONS]) as Direction;
        this.timer = Phaser.Math.Between(400, 1200);
      }
    }
    this.sprite.walk(this.heading);
  }
}
