import Phaser from 'phaser';
import { loadImage } from '../apartment/media';
import { UI_DEPTH } from '../overworld/ui';
import { PeruView } from '../peru/views';
import { COVER_FRAMES, MURAL, UNESP_IMAGES, UNESP_SHEETS, type BookDefinition } from './content';

const GOLD = 0xf2c14e;
const CREAM = 0xf6ecd6;
const MUTED = 0xc9b48e;
const GLOW = 0x8de08a;

/**
 * The 40s mural, close up: the game's pixel version (mural.png) and, when the owner keeps a
 * photo of the real artwork in `public/personal/`, the photo too (SELECT switches). The photo
 * is an HTML image over the canvas with `contain`: never cropped, never uploaded.
 *
 * Buttons: SELECT/START switch pixel art ↔ photo (when there is one), A or B close.
 */
export class MuralView extends PeruView {
  private photo: HTMLImageElement | null = null;
  private showingPhoto = false;
  private dom: Phaser.GameObjects.DOMElement | null = null;
  private label: Phaser.GameObjects.BitmapText | null = null;
  private art: Phaser.GameObjects.Image | null = null;

  /** Loads the close-up (and looks for the photo) and opens it. */
  async open(): Promise<void> {
    this.close();
    await loadTexture(this.scene, UNESP_IMAGES.mural.key, UNESP_IMAGES.mural.url);
    this.photo = await loadImage(MURAL.photoUrl);
    this.veil(0.85);
    const g = this.add(this.scene.add.graphics());
    g.fillStyle(0x2e2a33, 1).fillRect(98, 10, 204, 180);
    g.fillStyle(0x8a8478, 1).fillRect(100, 12, 200, 176);
    this.art = this.add(
      this.scene.add.image(200, 100, UNESP_IMAGES.mural.key).setScale(1.5),
      UI_DEPTH - 3,
    );
    this.label = this.text(200, 196, MURAL.pixelLabel, GOLD).setOrigin(0.5, 0);
    this.text(200, 222, this.photo ? MURAL.viewHintPhoto : MURAL.viewHint, MUTED).setOrigin(0.5, 0);
  }

  /** False when the view should close. */
  press(button: string): boolean {
    if (button === 'a' || button === 'b') return false;
    if ((button === 'select' || button === 'start') && this.photo) this.toggle();
    return true;
  }

  override close(): void {
    this.dom?.destroy();
    this.dom = null;
    this.showingPhoto = false;
    this.label = null;
    this.art = null;
    super.close();
  }

  private toggle(): void {
    this.showingPhoto = !this.showingPhoto;
    this.art?.setVisible(!this.showingPhoto);
    this.label?.setText(this.showingPhoto ? MURAL.photoLabel : MURAL.pixelLabel);
    if (!this.showingPhoto || !this.photo) {
      this.dom?.setVisible(false);
      return;
    }
    if (!this.dom) {
      const el = document.createElement('div');
      Object.assign(el.style, {
        width: '200px',
        height: '176px',
        backgroundImage: `url("${this.photo.src}")`,
        backgroundSize: 'contain',
        backgroundPosition: 'center',
        backgroundRepeat: 'no-repeat',
        pointerEvents: 'none',
      } satisfies Partial<CSSStyleDeclaration>);
      el.setAttribute('aria-label', MURAL.photoLabel);
      this.dom = this.scene.add
        .dom(200, 100, el)
        .setScrollFactor(0)
        .setDepth(UI_DEPTH - 2);
    }
    this.dom.setVisible(true);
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
export class TomeView extends PeruView {
  private pulse: Phaser.Tweens.Tween | null = null;

  open(): void {
    this.close();
    this.veil(0.85);
    this.add(this.scene.add.image(200, 104, UNESP_IMAGES.tome.key).setScale(2), UI_DEPTH - 3);
    const glow = this.add(
      this.scene.add.circle(202, 104, 30, GLOW, 0.12).setBlendMode(Phaser.BlendModes.ADD),
      UI_DEPTH - 2,
    );
    this.pulse = this.scene.tweens.add({
      targets: glow,
      alpha: { from: 0.05, to: 0.6 },
      duration: 1400,
      yoyo: true,
      repeat: -1,
      ease: 'Sine.InOut',
    });
    this.text(200, 222, 'A/B: fechar', MUTED).setOrigin(0.5, 0);
  }

  press(button: string): boolean {
    return !(button === 'a' || button === 'b');
  }

  override close(): void {
    this.pulse?.remove();
    this.pulse = null;
    super.close();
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
