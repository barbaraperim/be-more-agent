import Phaser from 'phaser';
import { PALETTE } from '../overworld/config';
import { UI_DEPTH, bitmapText, drawPanel } from '../overworld/ui';
import type { Arrow } from './memories';

/**
 * Phase II drawing (docs/lich.md): the room goes dark, and a card at the top shows the memory
 * the Lich is erasing: its title, its corrupted name, a cat's silhouette or a record's notes,
 * and how many memories are back. Cheap on the Pi: one overlay, one card, redrawn on change.
 */

/** On the left, below the hearts: the Lich (top centre) and Luís stay in view. */
const CARD = { x: 8, y: 20, w: 164, h: 112 } as const;
/** Where the cat or the notes are drawn, under the text. */
const PICTURE_Y = CARD.y + 62;
const COLORS = {
  dark: 0x05060a,
  corrupted: 0x6f6a80,
  restored: 0x3f9a5a,
  title: 0x7a4fb8,
  arrow: 0x2e2a33,
  arrowDone: 0x3f9a5a,
  arrowNext: 0xf2c14e,
} as const;
const ARROW_SIZE = 14;

export class MemoryCardView {
  private readonly shade: Phaser.GameObjects.Rectangle;
  private readonly container: Phaser.GameObjects.Container;
  private readonly title: Phaser.GameObjects.BitmapText;
  private readonly subject: Phaser.GameObjects.BitmapText;
  private readonly progress: Phaser.GameObjects.BitmapText;
  private readonly arrows: Phaser.GameObjects.Graphics;
  private portrait: Phaser.GameObjects.Sprite | null = null;

  constructor(
    private readonly scene: Phaser.Scene,
    private readonly reducedMotion: boolean,
  ) {
    const { width, height } = scene.scale;
    // Over the room and its effects (depth 0–5), under the Lich and Luís (10+): they stay lit.
    this.shade = scene.add.rectangle(0, 0, width, height, COLORS.dark, 0).setOrigin(0).setDepth(6);
    const panel = scene.add.graphics();
    drawPanel(panel, CARD.x, CARD.y, CARD.w, CARD.h);
    this.title = bitmapText(scene, CARD.x + 8, CARD.y + 5).setTint(COLORS.title);
    this.subject = bitmapText(scene, CARD.x + 8, CARD.y + 19).setMaxWidth(CARD.w - 16);
    this.progress = bitmapText(scene, CARD.x + 8, CARD.y + CARD.h - 15).setTint(PALETTE.muted);
    this.arrows = scene.add.graphics();
    this.container = scene.add
      .container(0, 0, [panel, this.title, this.subject, this.progress, this.arrows])
      .setDepth(UI_DEPTH - 5)
      .setVisible(false);
  }

  /** The room darkens (at once with reduced motion). */
  darken(): Promise<void> {
    const alpha = 0.55;
    if (this.reducedMotion) {
      this.shade.setFillStyle(COLORS.dark, alpha);
      return Promise.resolve();
    }
    return new Promise((resolve) => {
      this.scene.tweens.add({
        targets: this.shade,
        fillAlpha: alpha,
        duration: 1200,
        onComplete: () => resolve(),
      });
    });
  }

  /** The light comes back (the end of the phase). */
  brighten(): void {
    this.shade.setFillStyle(COLORS.dark, 0.2);
  }

  show(title: string, progress: string): void {
    this.title.setText(title);
    this.progress.setText(progress);
    this.subject.setText('');
    this.arrows.clear();
    this.clearPortrait();
    this.container.setVisible(true);
  }

  hide(): void {
    this.container.setVisible(false);
    this.clearPortrait();
  }

  setProgress(text: string): void {
    this.progress.setText(text);
  }

  /** The name or line under the title: grey while corrupted, green once restored. */
  setSubject(text: string, restored = false): void {
    this.subject.setText(text).setTint(restored ? COLORS.restored : COLORS.corrupted);
  }

  /** A cat on the card: a black silhouette until its name comes back. */
  showCat(texture: string, frame: number, silhouette: boolean): void {
    this.clearPortrait();
    if (!this.scene.textures.exists(texture)) return;
    const sprite = this.scene.add.sprite(CARD.x + CARD.w / 2, PICTURE_Y + 14, texture, frame);
    sprite.setScale(2).setDepth(UI_DEPTH - 4);
    if (silhouette) sprite.setTint(0x000000).setAlpha(0.85);
    this.portrait = sprite;
  }

  /** The notes of a sequence: done ones green, the next one yellow (always visible). */
  showArrows(steps: readonly Arrow[], index: number): void {
    const g = this.arrows.clear();
    const gap = 4;
    const total = steps.length * ARROW_SIZE + (steps.length - 1) * gap;
    const x0 = Math.round(CARD.x + (CARD.w - total) / 2);
    const y0 = PICTURE_Y + 6;
    steps.forEach((a, i) => {
      const x = x0 + i * (ARROW_SIZE + gap);
      const color = i < index ? COLORS.arrowDone : i === index ? COLORS.arrowNext : COLORS.arrow;
      g.fillStyle(PALETTE.ink, 1).fillRect(x - 1, y0 - 1, ARROW_SIZE + 2, ARROW_SIZE + 2);
      g.fillStyle(i === index ? 0xfff6d6 : PALETTE.paper, 1).fillRect(
        x,
        y0,
        ARROW_SIZE,
        ARROW_SIZE,
      );
      drawArrow(g, a, x + ARROW_SIZE / 2, y0 + ARROW_SIZE / 2, color);
    });
  }

  clearArrows(): void {
    this.arrows.clear();
  }

  /** The portrait gets its colours back. */
  restorePortrait(): void {
    this.portrait?.clearTint().setAlpha(1);
  }

  destroy(): void {
    this.clearPortrait();
    this.container.destroy();
    this.shade.destroy();
  }

  private clearPortrait(): void {
    this.portrait?.destroy();
    this.portrait = null;
  }
}

function drawArrow(
  g: Phaser.GameObjects.Graphics,
  a: Arrow,
  cx: number,
  cy: number,
  color: number,
) {
  const r = 5;
  g.fillStyle(color, 1);
  if (a === 'up') g.fillTriangle(cx, cy - r, cx - r, cy + r - 1, cx + r, cy + r - 1);
  else if (a === 'down') g.fillTriangle(cx, cy + r, cx - r, cy - r + 1, cx + r, cy - r + 1);
  else if (a === 'left') g.fillTriangle(cx - r, cy, cx + r - 1, cy - r, cx + r - 1, cy + r);
  else g.fillTriangle(cx + r, cy, cx - r + 1, cy - r, cx - r + 1, cy + r);
}
