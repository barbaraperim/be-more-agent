import type Phaser from 'phaser';
import type { TrainSpec } from '../model';
import { ART, drawTrain, trainArtWidth } from '../trainArt';
import { C, type AppContext } from './kit';

/**
 * A little stage where a train is shown in side view on its rails: the Oficina's live
 * preview, Minha Frota's card, and "Observar" (the train passing by). Redrawn every frame
 * (the smoke, the wheels, the sleepers sliding by).
 */
export class TrainStage {
  private readonly g: Phaser.GameObjects.Graphics;
  private readonly off: () => void;
  private t = 0;
  spec: TrainSpec | null = null;

  constructor(
    private readonly ctx: AppContext,
    parent: Phaser.GameObjects.Container,
    private readonly rect: { x: number; y: number; w: number; h: number },
    private readonly mode: 'still' | 'rolling' | 'passing' = 'rolling',
    private readonly sky: number = C.nightLight,
  ) {
    this.g = ctx.scene.add.graphics();
    parent.add(this.g);
    this.off = ctx.onFrame((dt) => {
      this.t += dt;
      this.draw();
    });
  }

  /** Scale that fits the train in the stage (2 when it fits, else 1). */
  private scale(spec: TrainSpec): number {
    const w = trainArtWidth(spec);
    if (this.mode === 'passing') return 2;
    return w * 2 <= this.rect.w - 16 && ART.height * 2 <= this.rect.h - 14 ? 2 : 1;
  }

  draw(): void {
    const { g } = this;
    const { x, y, w, h } = this.rect;
    g.clear();
    g.fillStyle(this.sky, 1);
    g.fillRect(x, y, w, h);
    const railY = y + h - 10;
    // rails and sleepers (sliding when rolling)
    const reduced = this.ctx.host.reducedMotion();
    const slide = this.mode === 'rolling' && !reduced ? (this.t / 30) % 12 : 0;
    g.fillStyle(0x5a4636, 1);
    for (let sx = x - slide; sx < x + w; sx += 12) {
      const left = Math.max(x, Math.round(sx));
      const right = Math.min(x + w, Math.round(sx) + 6);
      if (right > left) g.fillRect(left, railY + 1, right - left, 4);
    }
    g.fillStyle(0x9a9aa6, 1);
    g.fillRect(x, railY, w, 2);
    if (!this.spec) return;
    const s = this.scale(this.spec);
    const tw = trainArtWidth(this.spec) * s;
    const th = ART.height * s;
    let tx = Math.round(x + (w - tw) / 2);
    if (this.mode === 'passing') {
      const span = w + tw + 40;
      tx = Math.round(x - tw - 20 + ((this.t * 0.06) % span));
    }
    const ty = railY - th + 1;
    drawTrain(g, this.spec, tx, ty, s, { tMs: this.mode === 'still' ? 0 : this.t });
  }

  destroy(): void {
    this.off();
    this.g.destroy();
  }
}
