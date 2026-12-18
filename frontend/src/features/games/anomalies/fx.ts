import Phaser from 'phaser';
import { UI_DEPTH, bitmapText } from '../overworld/ui';
import { ANOMALY_DARK, ANOMALY_GREEN, ANOMALY_SOUND, wait } from './signature';

export {
  ANOMALY_DARK,
  ANOMALY_GREEN,
  ANOMALY_SOUND,
  breakText,
  erodeText,
  flickerOn,
  playAnomalySound,
} from './signature';

/**
 * The Anomalias Cartográficas' shared look and sound (docs/lich.md §7). The same signature,
 * small in the early chapters and whole in the Câmara do Vazio, so that the chamber feels
 * like something already seen:
 *
 * - letters turning into '#' (the Lich's `corrupt` in lich/memories.ts) in his green;
 * - a line that blinks on and off with the rhythm of a node he dims (`flickerOn`);
 * - a few small green and dark fragments;
 * - a soft digital skip (`audio/lich/anomaly.wav`), or a short silence.
 *
 * Everything here is presentation: nothing reads or writes the save. With reduced motion
 * nothing blinks or drifts: texts swap at once, fragments stay still and fade.
 */

/** Loads the signature sound on demand (a few KB). */
export function loadAnomalySound(scene: Phaser.Scene): void {
  const { key, url } = ANOMALY_SOUND;
  if (scene.cache.audio.exists(key)) return;
  scene.load.audio(key, url);
  scene.load.start();
}

/**
 * A few fragments around (x, y), in screen space: green and dark squares that drift a little
 * and fade. Their number grows with `intensity` (3 early, 18 in the chamber).
 */
export function fragments(
  scene: Phaser.Scene,
  x: number,
  y: number,
  options: { intensity: number; reduced: boolean; spread?: number; depth?: number },
): void {
  const count = Math.round(3 + 15 * options.intensity);
  const spread = options.spread ?? 18;
  const depth = options.depth ?? UI_DEPTH + 40;
  for (let i = 0; i < count; i++) {
    const a = (i / count) * Math.PI * 2 + (i % 3) * 0.7;
    const r = spread * (0.3 + 0.7 * (((i * 37) % 10) / 10));
    const size = i % 4 === 0 ? 3 : 2;
    const color = i % 3 === 0 ? ANOMALY_DARK : ANOMALY_GREEN;
    const px = Math.round(x + Math.cos(a) * r * 0.5);
    const py = Math.round(y + Math.sin(a) * r * 0.35);
    const sq = scene.add
      .rectangle(px, py, size, size, color, 0.5 + 0.4 * options.intensity)
      .setScrollFactor(0)
      .setDepth(depth);
    scene.tweens.add({
      targets: sq,
      alpha: 0,
      x: options.reduced ? px : px + Math.cos(a) * r * 0.6,
      y: options.reduced ? py : py + Math.sin(a) * r * 0.4 - 2,
      duration: 500 + 400 * options.intensity + (i % 5) * 60,
      onComplete: () => sq.destroy(),
    });
  }
}

const CARD = {
  w: 236,
  pad: 6,
  line: 12,
  bg: 0x10171a,
  edge: 0x5a7a7a,
  text: 0xe0e7df,
  title: 0xf2d58a,
};

/**
 * A small record card at the top of the screen, like a page of BMO's notes (the prologue's
 * record, the stone book, its pedestal). `line(i)` gives one of its lines, for `erodeText`.
 */
export class RecordCard {
  private objects: Phaser.GameObjects.GameObject[] = [];
  private lines: Phaser.GameObjects.BitmapText[] = [];

  constructor(
    private readonly scene: Phaser.Scene,
    private readonly reduced: boolean,
    private readonly depth = UI_DEPTH + 20,
    /** Its top edge: below the notifications when they matter (the prologue's). */
    private readonly y = 8,
  ) {}

  private top = 8;
  private height = 0;

  get center(): { x: number; y: number } {
    return { x: this.scene.scale.width / 2, y: this.top + this.height / 2 };
  }

  async show(title: string, lines: readonly string[]): Promise<void> {
    this.hideNow();
    const { width } = this.scene.scale;
    const text = (s: string, tint: number) =>
      bitmapText(this.scene, 0, 0, s)
        .setTint(tint)
        .setScrollFactor(0)
        .setDepth(this.depth + 1);
    const t = text(title, CARD.title);
    this.lines = lines.map((s) => text(s, CARD.text));
    const inner = Math.max(CARD.w - CARD.pad * 2, t.width, ...this.lines.map((l) => l.width));
    const cw = Math.min(width - 16, inner + CARD.pad * 2);
    const x = Math.round((width - cw) / 2);
    const h = CARD.pad * 2 + 13 + lines.length * CARD.line;
    const g = this.scene.add.graphics().setScrollFactor(0).setDepth(this.depth);
    const y = this.y;
    g.fillStyle(CARD.bg, 0.94).fillRect(x, y, cw, h);
    g.lineStyle(1, CARD.edge, 1).strokeRect(x + 0.5, y + 0.5, cw - 1, h - 1);
    t.setPosition(x + CARD.pad, y + CARD.pad);
    this.lines.forEach((l, i) => l.setPosition(x + CARD.pad, y + CARD.pad + 13 + i * CARD.line));
    this.top = y;
    this.height = h;
    this.objects.push(g, t, ...this.lines);
    if (this.reduced) return;
    // The lines appear one by one, like a record being written.
    for (const l of this.lines) l.setAlpha(0);
    for (const l of this.lines) {
      l.setAlpha(1);
      await wait(this.scene, 160);
    }
  }

  line(i: number): Phaser.GameObjects.BitmapText | null {
    return this.lines[i] ?? null;
  }

  async hide(): Promise<void> {
    const objects = this.objects;
    if (!objects.length) return;
    if (!this.reduced) {
      await new Promise<void>((resolve) =>
        this.scene.tweens.add({
          targets: objects,
          alpha: 0,
          duration: 250,
          onComplete: () => resolve(),
        }),
      );
    }
    this.hideNow();
  }

  hideNow(): void {
    this.objects.forEach((o) => o.destroy());
    this.objects = [];
    this.lines = [];
  }
}
