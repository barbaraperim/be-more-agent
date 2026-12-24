import Phaser from 'phaser';
import { loadImage } from '../apartment/media';
import { bitmapText, UI_DEPTH } from '../overworld/ui';
import { PeruView } from '../peru/views';
import { COVER_FRAMES, MURAL, UNESP_IMAGES, UNESP_SHEETS, type BookDefinition } from './content';

const GOLD = 0xf2c14e;
const CREAM = 0xf6ecd6;
const MUTED = 0xc9b48e;
const GLOW = 0x8de08a;
/** The open pages' line, above the pages (UI_DEPTH - 2). */
const DEPTH_TEXT = UI_DEPTH - 1;

/**
 * The 40s mural, close up: the owner's photo of the real artwork (`public/personal/`, read
 * when the view opens, never uploaded), whole, in a frame shaped like the photo. The photo is
 * an HTML image over the canvas with `contain`: never cropped. Without the file, the game's
 * pixel version (mural.png) stands in. A or B close.
 */
export class MuralView extends PeruView {
  private dom: Phaser.GameObjects.DOMElement | null = null;

  async open(): Promise<void> {
    this.close();
    const photo = await loadImage(MURAL.photoUrl);
    this.veil(0.85);
    if (photo) this.showPhoto(photo);
    else await this.showPixelArt();
    this.text(200, 222, MURAL.viewHint, MUTED).setOrigin(0.5, 0);
  }

  /** False when the view should close. */
  press(button: string): boolean {
    return !(button === 'a' || button === 'b');
  }

  override close(): void {
    this.dom?.destroy();
    this.dom = null;
    super.close();
  }

  private showPhoto(photo: HTMLImageElement): void {
    // Fit the photo in 300 × 184 (game pixels), keeping its shape.
    const ratio = photo.naturalWidth / Math.max(1, photo.naturalHeight);
    const h = Math.min(184, 300 / ratio);
    const w = Math.round(h * ratio);
    const top = 8;
    const g = this.add(this.scene.add.graphics());
    g.fillStyle(0x2e2a33, 1).fillRect(200 - w / 2 - 2, top - 2, w + 4, h + 4);
    const el = document.createElement('div');
    Object.assign(el.style, {
      width: `${w}px`,
      height: `${Math.round(h)}px`,
      backgroundImage: `url("${photo.src}")`,
      backgroundSize: 'contain',
      backgroundPosition: 'center',
      backgroundRepeat: 'no-repeat',
      pointerEvents: 'none',
    } satisfies Partial<CSSStyleDeclaration>);
    el.setAttribute('aria-label', MURAL.photoLabel);
    this.dom = this.scene.add
      .dom(200, top + h / 2, el)
      .setScrollFactor(0)
      .setDepth(UI_DEPTH - 2);
    this.text(200, top + h + 6, MURAL.photoLabel, GOLD).setOrigin(0.5, 0);
  }

  private async showPixelArt(): Promise<void> {
    await loadTexture(this.scene, UNESP_IMAGES.mural.key, UNESP_IMAGES.mural.url);
    const g = this.add(this.scene.add.graphics());
    g.fillStyle(0x2e2a33, 1).fillRect(98, 10, 204, 180);
    g.fillStyle(0x8a8478, 1).fillRect(100, 12, 200, 176);
    this.add(this.scene.add.image(200, 100, UNESP_IMAGES.mural.key).setScale(1.5), UI_DEPTH - 3);
    this.text(200, 196, MURAL.pixelLabel, GOLD).setOrigin(0.5, 0);
  }
}

/** A book pulled from a shelf: its cover, title and a short description. */
export class BookView extends PeruView {
  open(book: BookDefinition): void {
    this.close();
    this.veil(0.7);
    const g = this.add(this.scene.add.graphics());
    g.fillStyle(0x2e2a33, 1).fillRect(46, 34, 308, 150);
    g.fillStyle(0xefe6cf, 1).fillRect(48, 36, 304, 146);
    this.add(
      this.scene.add
        .image(98, 108, UNESP_SHEETS.covers.key, COVER_FRAMES.indexOf(book.cover))
        .setScale(2),
      UI_DEPTH - 3,
    );
    this.text(146, 50, book.title, 0x3d6049, 196);
    this.text(146, 92, book.text, 0x4a3a2a, 196);
    this.text(200, 192, 'A/B: fechar', CREAM).setOrigin(0.5, 0);
  }

  press(button: string): boolean {
    return !(button === 'a' || button === 'b');
  }
}

/** The mysterious book, close up: dark cover, no title, a slowly pulsing green symbol. */
/**
 * The Enchiridion's six stones on tome.png (64×80), in book pixels (the centre of each 3×3
 * stone; game-design/generator/library_fx.py `tome()` places them on a ring). The green one
 * on the right is dark on the image: the view lights it.
 */
const TOME_STONES = [
  { x: 23, y: 27, color: 0xf2d34a },
  { x: 39, y: 26, color: 0x7fd8e6 },
  { x: 17, y: 37, color: 0xe05aa8 },
  { x: 47, y: 37, color: 0x4fd16a },
  { x: 19, y: 49, color: 0x4fbf5e },
  { x: 45, y: 49, color: 0x8a4fc0 },
] as const;
const GREEN_STONE = 3;

/** What the close-up shows (unesp/enchiridion.ts decides which). */
export interface TomeState {
  /** The sheet in the back cover: not found yet (outside Chapter VI), erased, or restored. */
  sheet: 'none' | 'erased' | 'whole';
  /** The green stone lit (the drawing restored). */
  lit: boolean;
  /** Written under the sheet. */
  inscription?: string;
}

/**
 * The mysterious book (the Enchiridion), close up: its cover, and from Chapter VI the sheet
 * pinned inside its back cover beside it. `restore()` plays the restoration (docs/unesp-
 * library.md, "O desenho que antecedeu a descoberta"); with reduced motion every step is
 * instant. A or B close.
 */
export class TomeView extends PeruView {
  private pulses: Phaser.Tweens.Tween[] = [];
  /** The lit stones' paint and glow, hidden once the cover opens. */
  private stoneMarks: Phaser.GameObjects.Shape[] = [];
  private coverAt = { x: 200, y: 104 };
  private sheetAt = { x: 284, y: 98 };
  private reduced = false;

  open(state: TomeState = { sheet: 'none', lit: false }, reducedMotion = false): void {
    this.close();
    this.reduced = reducedMotion;
    this.veil(0.85);
    this.coverAt = { x: state.sheet === 'none' ? 200 : 116, y: 104 };
    this.add(
      this.scene.add.image(this.coverAt.x, this.coverAt.y, UNESP_IMAGES.tome.key).setScale(2),
      UI_DEPTH - 3,
    );
    if (state.lit) this.lightStones(TOME_STONES.map((_, i) => i));
    if (state.sheet !== 'none') {
      const key = state.sheet === 'whole' ? UNESP_IMAGES.tomeSheet : UNESP_IMAGES.tomeSheetErased;
      this.add(
        this.scene.add.image(this.sheetAt.x, this.sheetAt.y, key.key).setScale(2),
        UI_DEPTH - 3,
      );
    }
    if (state.inscription) this.showInscription(state.inscription);
    this.text(200, 222, 'A/B: fechar', MUTED).setOrigin(0.5, 0);
  }

  press(button: string): boolean {
    return !(button === 'a' || button === 'b');
  }

  /**
   * The restoration, over an open view with the erased sheet: green motes rise from the
   * sheet, the drawing fills in from the top, the green stone lights, the six glow together,
   * the cover opens on a handwritten line. `play` gets the sound cues.
   */
  async restore(options: {
    inscription: string;
    play: (cue: 'chime' | 'page') => void;
  }): Promise<void> {
    const { play } = options;
    const reduced = this.reduced;
    const wait = (ms: number) =>
      reduced
        ? Promise.resolve()
        : new Promise<void>((resolve) => this.scene.time.delayedCall(ms, () => resolve()));
    play('chime');
    // 1. the drawing fills in, row by row, under a few rising green motes
    const sheet = this.add(
      this.scene.add.image(this.sheetAt.x, this.sheetAt.y, UNESP_IMAGES.tomeSheet.key).setScale(2),
      UI_DEPTH - 2,
    );
    if (!reduced) {
      this.motes(this.sheetAt.x, this.sheetAt.y, 18);
      sheet.setCrop(0, 0, 64, 0);
      await this.tweenValue(0, 80, 1800, (v) => sheet.setCrop(0, 0, 64, Math.round(v)));
    }
    // 2. the green stone lights, then 3. the six glow together
    this.lightStones([GREEN_STONE]);
    await wait(500);
    this.lightStones(TOME_STONES.map((_, i) => i).filter((i) => i !== GREEN_STONE));
    await wait(700);
    // 4. the cover opens (a flip), 5. a handwritten line on the first page
    play('page');
    const cover = this.objects.find(
      (o): o is Phaser.GameObjects.Image =>
        o instanceof Phaser.GameObjects.Image && o.texture.key === UNESP_IMAGES.tome.key,
    );
    if (cover && !reduced) await this.tweenValue(2, 0, 260, (v) => cover.setScale(v, 2));
    this.clearPulses();
    cover?.setVisible(false);
    for (const m of this.stoneMarks) m.setVisible(false);
    this.openPages(options.inscription);
    if (!reduced) {
      const pages = this.objects.slice(-2);
      for (const o of pages) (o as unknown as Phaser.GameObjects.Components.Alpha).setAlpha(0);
      await this.tweenValue(0, 1, 400, (v) => {
        for (const o of pages) (o as unknown as Phaser.GameObjects.Components.Alpha).setAlpha(v);
      });
    }
  }

  override close(): void {
    this.clearPulses();
    this.stoneMarks = [];
    super.close();
  }

  private clearPulses(): void {
    for (const p of this.pulses) p.remove();
    this.pulses = [];
  }

  /** The screen point of a stone (book pixel → 2× on screen, the cover centred at coverAt). */
  private stoneAt(i: number): { x: number; y: number } {
    const s = TOME_STONES[i] ?? TOME_STONES[0];
    return { x: this.coverAt.x - 64 + s.x * 2 + 1, y: this.coverAt.y - 80 + s.y * 2 + 1 };
  }

  /** Lit stones: the green one painted in (it is dark on the image), a soft glow on each. */
  private lightStones(indices: readonly number[]): void {
    for (const i of indices) {
      const s = TOME_STONES[i];
      if (!s) continue;
      const p = this.stoneAt(i);
      if (i === GREEN_STONE) {
        this.stoneMarks.push(
          this.add(this.scene.add.rectangle(p.x, p.y, 6, 6, s.color), UI_DEPTH - 2),
          this.add(this.scene.add.rectangle(p.x - 2, p.y - 2, 2, 2, 0xffffff), UI_DEPTH - 2),
        );
      }
      const glow = this.add(
        this.scene.add.circle(p.x, p.y, 7, s.color, 0.35).setBlendMode(Phaser.BlendModes.ADD),
        UI_DEPTH - 1,
      );
      this.stoneMarks.push(glow);
      if (this.reduced) continue;
      this.pulses.push(
        this.scene.tweens.add({
          targets: glow,
          alpha: { from: 0.15, to: 0.5 },
          duration: 1400,
          yoyo: true,
          repeat: -1,
          ease: 'Sine.InOut',
        }),
      );
    }
  }

  /** The open book where the cover was: two pages, the line on the right one. */
  private openPages(line: string): void {
    const { x, y } = this.coverAt;
    const g = this.add(this.scene.add.graphics(), UI_DEPTH - 2);
    g.fillStyle(0x2e2a33, 1).fillRect(x - 74, y - 58, 148, 116);
    g.fillStyle(0xefe0bd, 1).fillRect(x - 72, y - 56, 70, 112);
    g.fillStyle(0xf7ecd2, 1).fillRect(x + 2, y - 56, 70, 112);
    g.fillStyle(0xb39470, 1).fillRect(x - 2, y - 56, 4, 112);
    for (let ly = y - 40; ly < y + 44; ly += 8) {
      g.fillStyle(0xd8c39a, 1).fillRect(x - 64, ly, 54, 1);
    }
    this.add(
      bitmapText(this.scene, x + 37, y - 40, line)
        .setTint(0x3b2a20)
        .setMaxWidth(60)
        .setOrigin(0.5, 0),
      DEPTH_TEXT,
    );
  }

  private showInscription(line: string): void {
    this.text(200, 186, line, CREAM, 360).setOrigin(0.5, 0);
  }

  /** A few green motes rising from around (x, y). */
  private motes(x: number, y: number, count: number): void {
    for (let i = 0; i < count; i++) {
      const m = this.add(
        this.scene.add.rectangle(
          x + Phaser.Math.Between(-56, 56),
          y + Phaser.Math.Between(-60, 60),
          2,
          2,
          GLOW,
        ),
        UI_DEPTH - 1,
      );
      m.setAlpha(0);
      this.scene.tweens.add({
        targets: m,
        alpha: { from: 0.9, to: 0 },
        y: m.y - Phaser.Math.Between(14, 30),
        delay: i * 90,
        duration: 1100,
        ease: 'Sine.Out',
      });
    }
  }

  private tweenValue(
    from: number,
    to: number,
    duration: number,
    onUpdate: (v: number) => void,
  ): Promise<void> {
    return new Promise((resolve) => {
      this.scene.tweens.addCounter({
        from,
        to,
        duration,
        ease: 'Sine.InOut',
        onUpdate: (tw) => onUpdate(tw.getValue() ?? to),
        onComplete: () => {
          onUpdate(to);
          resolve();
        },
      });
    });
  }
}

/** Loads one image on demand (the overworld does not preload the mural). */
export function loadTexture(scene: Phaser.Scene, key: string, url: string): Promise<void> {
  if (scene.textures.exists(key)) return Promise.resolve();
  return new Promise((resolve) => {
    scene.load.image(key, url);
    scene.load.once(Phaser.Loader.Events.COMPLETE, () => resolve());
    scene.load.start();
  });
}
