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
export class TomeView extends PeruView {
  private pulse: Phaser.Tweens.Tween | null = null;

  open(): void {
    this.close();
    this.veil(0.85);
    this.add(this.scene.add.image(200, 104, UNESP_IMAGES.tome.key).setScale(2), UI_DEPTH - 3);
    // over the green stone on the right of the ring (tome.png: x 47, y 37 of 64x80, at 2x)
    const glow = this.add(
      this.scene.add.circle(230, 98, 9, GLOW, 0.12).setBlendMode(Phaser.BlendModes.ADD),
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
