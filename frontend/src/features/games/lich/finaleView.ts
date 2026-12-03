import Phaser from 'phaser';
import { ARENA } from './content';
import { FINALE } from './finale';
import type { FightState } from './combat';

/**
 * Phase IV drawing (docs/lich.md): the opening Babi comes back through, her markers on the
 * safe circles of the last command, and, after the strike, the books flying back to the
 * shelves and the dark closing over the Lich. Reduced motion: no tweens, no particles.
 */

const PINK = 0xf2a7c6;
const LIGHT = 0xfff2c0;
const BOOK_COLORS = [0x8a5a3b, 0x3f6e52, 0x6b4f8a, 0x9b3d3d, 0x2f5f8a];

function tween(scene: Phaser.Scene, ms: number, onUpdate: (t: number) => void): Promise<void> {
  return new Promise((resolve) => {
    scene.tweens.addCounter({
      from: 0,
      to: 1,
      duration: ms,
      ease: 'Sine.InOut',
      onUpdate: (tw) => onUpdate(tw.getValue() ?? 1),
      onComplete: () => {
        onUpdate(1);
        resolve();
      },
    });
  });
}

export class FinaleView {
  private readonly portal: Phaser.GameObjects.Graphics;
  private readonly marks: Phaser.GameObjects.Graphics;
  private readonly books: Phaser.GameObjects.Rectangle[] = [];
  private portalOpen = 0;

  constructor(
    private readonly scene: Phaser.Scene,
    private readonly reduced: boolean,
  ) {
    // On the floor, under the characters (10+), over the network lines (7).
    this.portal = scene.add.graphics().setDepth(8);
    this.marks = scene.add.graphics().setDepth(8);
  }

  /** The barrier cracks open on the left of the floor. */
  async openPortal(): Promise<void> {
    if (this.reduced) {
      this.portalOpen = 1;
      this.drawPortal(0);
      return;
    }
    await tween(this.scene, 900, (t) => {
      this.portalOpen = t;
      this.drawPortal(t * 1000);
    });
  }

  /** Called every frame: the opening shimmers a little, and closes once she is through. */
  update(timeMs: number): void {
    if (this.portalOpen > 0) this.drawPortal(timeMs);
  }

  async closePortal(): Promise<void> {
    if (this.reduced) {
      this.portalOpen = 0;
      this.portal.clear();
      return;
    }
    const from = this.portalOpen;
    await tween(this.scene, 500, (t) => {
      this.portalOpen = from * (1 - t);
      this.drawPortal(0);
    });
    this.portal.clear();
  }

  /** Babi's markers on the safe circles while the Lich's last command is coming. */
  showSafe(f: FightState | null, timeMs: number): void {
    const g = this.marks.clear();
    const c = f?.command;
    if (!c || !c.active) return;
    const pulse = this.reduced ? 0.5 : 0.5 + 0.5 * Math.sin(timeMs / 160);
    for (const p of c.safe) {
      g.lineStyle(2, PINK, 0.6 + 0.4 * pulse).strokeCircle(p.x, p.y, c.safeRadius + 3 + 2 * pulse);
      g.fillStyle(PINK, 1).fillTriangle(
        p.x - 4,
        p.y - c.safeRadius - 12,
        p.x + 4,
        p.y - c.safeRadius - 12,
        p.x,
        p.y - c.safeRadius - 5,
      );
    }
  }

  clearSafe(): void {
    this.marks.clear();
  }

  /** The corrupted books float back up to the shelves (none with reduced motion). */
  async booksReturn(): Promise<void> {
    if (this.reduced) return;
    const jobs: Promise<void>[] = [];
    for (let i = 0; i < 10; i++) {
      const fromX = ARENA.center.x - 120 + i * 26;
      const fromY = ARENA.center.y + 20 + ((i * 17) % 40);
      const toX = 24 + i * 38;
      const toY = 30 + ((i * 13) % 24);
      const book = this.scene.add
        .rectangle(fromX, fromY, 4, 6, BOOK_COLORS[i % BOOK_COLORS.length] ?? LIGHT)
        .setDepth(9)
        .setAlpha(0);
      this.books.push(book);
      jobs.push(
        new Promise((resolve) => {
          this.scene.time.delayedCall(i * 90, () => {
            void tween(this.scene, 1100, (t) => {
              book.setPosition(
                fromX + (toX - fromX) * t,
                fromY + (toY - fromY) * t - Math.sin(t * Math.PI) * 18,
              );
              book.setAlpha(t < 0.85 ? 1 : (1 - t) / 0.15);
              book.setAngle(t * 360);
            }).then(() => resolve());
          });
        }),
      );
    }
    await Promise.all(jobs);
    this.books.forEach((b) => b.destroy());
    this.books.length = 0;
  }

  destroy(): void {
    this.portal.destroy();
    this.marks.destroy();
    this.books.forEach((b) => b.destroy());
  }

  private drawPortal(timeMs: number): void {
    const g = this.portal.clear();
    const k = this.portalOpen;
    if (k <= 0) return;
    const { x, y } = FINALE.portal;
    const shimmer = this.reduced ? 0 : Math.sin(timeMs / 200) * 1.5;
    g.fillStyle(PINK, 0.25 * k).fillEllipse(x, y, 30 * k + shimmer, 46 * k + shimmer);
    g.fillStyle(LIGHT, 0.55 * k).fillEllipse(x, y, 18 * k, 34 * k);
    g.lineStyle(1, PINK, 0.9 * k).strokeEllipse(x, y, 26 * k + shimmer, 42 * k + shimmer);
  }
}
