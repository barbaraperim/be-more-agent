import Phaser from 'phaser';
import { UI_FONT, PALETTE } from '../overworld/config';
import { drawPanel } from '../overworld/ui';
import type { Point } from '../overworld/world';
import { APARTMENT_SHEETS, fxFrame, type FxFrame } from './content';

/**
 * Little pixel-art effects: floating hearts, music notes, Z's, bubbles, speech bubbles.
 * Everything is fire-and-forget; loops return a `stop()` function.
 */
export class Fx {
  constructor(
    private readonly scene: Phaser.Scene,
    private readonly depth: number,
  ) {}

  /** A static icon from the fx sheet (e.g. food in the bowl). */
  icon(frame: FxFrame, x: number, y: number, depth = this.depth): Phaser.GameObjects.Sprite {
    return this.scene.add
      .sprite(Math.round(x), Math.round(y), APARTMENT_SHEETS.fx.key, fxFrame(frame))
      .setDepth(depth);
  }

  /** An icon that drifts up and fades out. */
  float(
    frame: FxFrame,
    x: number,
    y: number,
    options: { rise?: number; drift?: number; duration?: number; delay?: number } = {},
  ): void {
    const sprite = this.icon(frame, x, y).setAlpha(0);
    this.scene.tweens.add({
      targets: sprite,
      alpha: { from: 1, to: 0 },
      y: y - (options.rise ?? 16),
      x: x + (options.drift ?? 0),
      delay: options.delay ?? 0,
      duration: options.duration ?? 900,
      ease: 'Sine.Out',
      onStart: () => sprite.setAlpha(1),
      onComplete: () => sprite.destroy(),
    });
  }

  hearts(x: number, y: number, count = 3): void {
    for (let i = 0; i < count; i++) {
      this.float('heart', x + Phaser.Math.Between(-6, 6), y, {
        rise: Phaser.Math.Between(14, 22),
        drift: Phaser.Math.Between(-6, 6),
        delay: i * 160,
        duration: 1000,
      });
    }
  }

  burst(frame: FxFrame, x: number, y: number, count = 6, radius = 14): void {
    for (let i = 0; i < count; i++) {
      const a = (i / count) * Math.PI * 2;
      const sprite = this.icon(frame, x, y);
      this.scene.tweens.add({
        targets: sprite,
        x: x + Math.cos(a) * radius,
        y: y + Math.sin(a) * radius,
        alpha: { from: 1, to: 0 },
        duration: 650,
        ease: 'Quad.Out',
        onComplete: () => sprite.destroy(),
      });
    }
  }

  /** Repeats `spawn` every `every` ms until stopped. */
  loop(every: number, spawn: () => void): () => void {
    spawn();
    const timer = this.scene.time.addEvent({ delay: every, loop: true, callback: spawn });
    return () => timer.remove();
  }

  /** Z's rising from a sleeping head. */
  zzz(at: () => Point, every = 900): () => void {
    let i = 0;
    return this.loop(every, () => {
      const p = at();
      this.float('z', p.x + 4 + (i++ % 2) * 3, p.y, { rise: 18, drift: 6, duration: 1400 });
    });
  }

  notes(at: () => Point, every = 380): () => void {
    let i = 0;
    return this.loop(every, () => {
      const p = at();
      const side = i++ % 2 === 0 ? -1 : 1;
      this.float(i % 3 === 0 ? 'note2' : 'note1', p.x + side * Phaser.Math.Between(6, 12), p.y, {
        rise: 20,
        drift: side * 6,
        duration: 1100,
      });
    });
  }

  /** Drops/bubbles falling (rain) or rising inside a rectangle. */
  shower(
    frame: FxFrame,
    area: { x: number; y: number; width: number; height: number },
    every = 90,
    direction: 'down' | 'up' = 'down',
  ): () => void {
    return this.loop(every, () => {
      const x = area.x + Phaser.Math.Between(2, Math.max(2, area.width - 2));
      const top = area.y + Phaser.Math.Between(0, Math.max(0, area.height / 3));
      if (direction === 'down') {
        const sprite = this.icon(frame, x, top);
        this.scene.tweens.add({
          targets: sprite,
          y: area.y + area.height,
          alpha: { from: 0.9, to: 0.2 },
          duration: 420,
          onComplete: () => sprite.destroy(),
        });
      } else {
        this.float(frame, x, area.y + area.height - 4, { rise: area.height * 0.7, duration: 900 });
      }
    });
  }

  /** "Miau!" bubble above a character's head for a moment. */
  speech(target: Phaser.GameObjects.Sprite, text: string, ms = 1300): void {
    const label = this.scene.add
      .bitmapText(0, 0, UI_FONT.key, text, UI_FONT.size)
      .setTint(PALETTE.ink);
    const panel = this.scene.add.graphics();
    const w = label.width + 8;
    const h = 14;
    drawPanel(panel, 0, 0, w, h);
    panel
      .fillStyle(PALETTE.ink, 1)
      .fillRect(Math.floor(w / 2) - 1, h, 3, 1)
      .fillRect(Math.floor(w / 2), h + 1, 1, 1);
    panel.fillStyle(PALETTE.paper, 1).fillRect(Math.floor(w / 2), h - 1, 1, 1);
    label.setPosition(4, 1);
    const box = this.scene.add.container(0, 0, [panel, label]).setDepth(this.depth + 1);
    const follow = () => {
      box.setPosition(
        Math.round(target.x - w / 2),
        Math.round(target.y - target.displayHeight - h - 2),
      );
    };
    follow();
    this.scene.events.on(Phaser.Scenes.Events.POST_UPDATE, follow);
    this.scene.time.delayedCall(ms, () => {
      this.scene.events.off(Phaser.Scenes.Events.POST_UPDATE, follow);
      box.destroy();
    });
  }
}
