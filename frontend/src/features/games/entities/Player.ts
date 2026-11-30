import Phaser from 'phaser';
import type { ButtonReader } from '../../../services/input';

const SPEED = 80; // px/s in game resolution

/** Placeholder top-down character driven by BMO's buttons. */
export class Player extends Phaser.Physics.Arcade.Sprite {
  constructor(
    scene: Phaser.Scene,
    x: number,
    y: number,
    texture: string,
    private readonly buttons: ButtonReader,
  ) {
    super(scene, x, y, texture);
    scene.add.existing(this);
    scene.physics.add.existing(this);
    this.setCollideWorldBounds(true);
  }

  move(): void {
    const dx = Number(this.buttons.isDown('right')) - Number(this.buttons.isDown('left'));
    const dy = Number(this.buttons.isDown('down')) - Number(this.buttons.isDown('up'));
    const len = Math.hypot(dx, dy) || 1;
    this.setVelocity((dx / len) * SPEED, (dy / len) * SPEED);
  }
}
