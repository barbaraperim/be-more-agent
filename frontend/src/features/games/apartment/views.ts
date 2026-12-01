import Phaser from 'phaser';
import { PALETTE, UI_FONT } from '../overworld/config';
import { UI_DEPTH, bitmapText, drawPanel } from '../overworld/ui';
import {
  APARTMENT_SHEETS,
  FRIDGE_ITEMS,
  FRIDGE_ITEM_IDS,
  MIRROR_FRAME,
  TV_PROGRAMS,
  fxFrame,
  tvFrame,
  type TvProgramId,
} from './content';
import type { Fx } from './fx';

const OVERLAY_DEPTH = UI_DEPTH - 5;

export interface CloseupConfig {
  /** Pixel-art frame drawn around the photo (transparent hole in the middle). */
  frameKey: string;
  /** Size of the hole where the photo goes. */
  hole: { w: number; h: number };
  /** Round hole (mirror) or rectangular (fan, record cover). */
  round: boolean;
  /** Colour behind the photo while it appears. */
  glass: number;
  ariaLabel: string;
  /** Shown in the hole when the photo is missing: an image key, or a short text. */
  placeholderKey?: string;
  placeholderText?: string;
  /** Particles around the frame: hearts and sparkles (mirror) or golden sparkles (fan). */
  particles: { frames: readonly ('heart' | 'sparkle' | 'star')[]; tint?: number };
  centerY?: number;
}

/**
 * Close-up of a personal photo inside a pixel-art frame (the round mirror, the Klimt fan, the
 * Cabaret cover). The real photo is an HTML <img> layered over the canvas, so it keeps its
 * full resolution and original look (it is not turned into pixel art). Without a photo, a
 * placeholder explains where to put it.
 */
export class PhotoCloseup {
  private objects: Phaser.GameObjects.GameObject[] = [];
  private dom: Phaser.GameObjects.DOMElement | null = null;
  private stopFx: (() => void)[] = [];

  constructor(
    protected readonly scene: Phaser.Scene,
    private readonly fx: Fx,
    private readonly config: CloseupConfig,
  ) {}

  get center(): { x: number; y: number } {
    return { x: this.scene.scale.width / 2, y: this.config.centerY ?? 104 };
  }

  /** Fades in the frame, then slowly reveals the photo. Resolves once it is fully visible. */
  open(photo: HTMLImageElement | null): Promise<void> {
    const { width, height } = this.scene.scale;
    const { x, y } = this.center;
    const { hole } = this.config;
    const veil = this.scene.add
      .rectangle(0, 0, width, height, 0x1a1420, 1)
      .setOrigin(0)
      .setScrollFactor(0)
      .setDepth(OVERLAY_DEPTH)
      .setAlpha(0);
    const glass = (
      this.config.round
        ? this.scene.add.ellipse(x, y, hole.w + 2, hole.h + 2, this.config.glass)
        : this.scene.add.rectangle(x, y, hole.w + 2, hole.h + 2, this.config.glass)
    )
      .setScrollFactor(0)
      .setDepth(OVERLAY_DEPTH + 1)
      .setAlpha(0);
    const frame = this.scene.add
      .image(x, y, this.config.frameKey)
      .setScrollFactor(0)
      .setDepth(OVERLAY_DEPTH + 3)
      .setAlpha(0);
    this.objects.push(veil, glass, frame);

    if (
      !photo &&
      this.config.placeholderKey &&
      this.scene.textures.exists(this.config.placeholderKey)
    ) {
      this.objects.push(
        this.scene.add
          .image(x, y, this.config.placeholderKey)
          .setScrollFactor(0)
          .setDepth(OVERLAY_DEPTH + 2)
          .setAlpha(0),
      );
    } else if (!photo) {
      const lines = this.scene.add
        .bitmapText(
          x,
          y - 8,
          UI_FONT.key,
          this.config.placeholderText ?? 'Uma lembrança\nainda vai\naparecer aqui ♥',
          UI_FONT.size,
        )
        .setCenterAlign()
        .setOrigin(0.5)
        .setTint(PALETTE.muted)
        .setScrollFactor(0)
        .setDepth(OVERLAY_DEPTH + 2)
        .setAlpha(0);
      this.objects.push(lines);
    }

    return new Promise((resolve) => {
      this.scene.tweens.add({ targets: veil, alpha: 0.88, duration: 450 });
      this.scene.tweens.add({
        targets: [glass, frame, ...this.objects.slice(3)],
        alpha: 1,
        duration: 600,
        delay: 250,
        onComplete: () => {
          if (photo) this.revealPhoto(photo, resolve);
          else resolve();
        },
      });
      this.startParticles();
    });
  }

  /** The photo condenses out of the mist: blur and brightness fade away. */
  private revealPhoto(photo: HTMLImageElement, done: () => void): void {
    const { x, y } = this.center;
    const { hole, round } = this.config;
    const el = document.createElement('div');
    el.setAttribute('aria-label', this.config.ariaLabel);
    Object.assign(el.style, {
      width: `${hole.w}px`,
      height: `${hole.h}px`,
      borderRadius: round ? '50%' : '1px',
      overflow: 'hidden',
      backgroundImage: `url("${photo.src}")`,
      backgroundSize: 'cover',
      backgroundPosition: 'center',
      imageRendering: 'auto',
      opacity: '0',
      filter: 'blur(6px) brightness(1.6) saturate(0.4)',
      transition: 'opacity 2.4s ease, filter 3.2s ease',
      pointerEvents: 'none',
    } satisfies Partial<CSSStyleDeclaration>);
    this.dom = this.scene.add
      .dom(x, y, el)
      .setScrollFactor(0)
      .setDepth(OVERLAY_DEPTH + 2);
    // Next frame, so the transition runs from the initial style.
    requestAnimationFrame(() =>
      requestAnimationFrame(() => {
        el.style.opacity = '1';
        el.style.filter = 'blur(0px) brightness(1) saturate(1)';
      }),
    );
    this.scene.time.delayedCall(2600, done);
  }

  /** Particles rising from around the frame (an ellipse that hugs it). */
  private startParticles(): void {
    const { x, y } = this.center;
    const rx = this.config.hole.w / 2 + 16;
    const ry = this.config.hole.h / 2 + 16;
    const { frames, tint } = this.config.particles;
    const spawn = (frame: 'heart' | 'sparkle' | 'star', angle: number) => {
      const px = x + Math.cos(angle) * rx;
      const py = y + Math.sin(angle) * ry;
      const sprite = this.scene.add
        .sprite(px, py, APARTMENT_SHEETS.fx.key, fxFrame(frame))
        .setScrollFactor(0)
        .setDepth(OVERLAY_DEPTH + 4)
        .setAlpha(0);
      if (tint !== undefined && frame !== 'heart') sprite.setTint(tint);
      this.scene.tweens.add({
        targets: sprite,
        y: py - 18,
        alpha: { from: 0.95, to: 0 },
        duration: 1600,
        ease: 'Sine.Out',
        onComplete: () => sprite.destroy(),
      });
    };
    let i = 0;
    this.stopFx.push(
      this.fx.loop(420, () => {
        const angle = Phaser.Math.FloatBetween(-Math.PI, Math.PI);
        spawn(frames[i++ % frames.length] ?? 'sparkle', angle);
      }),
    );
  }

  close(): Promise<void> {
    this.stopFx.forEach((stop) => stop());
    this.stopFx = [];
    const objects = this.objects;
    this.objects = [];
    const dom = this.dom;
    this.dom = null;
    if (dom) {
      const el = dom.node as HTMLElement;
      el.style.transition = 'opacity 0.4s ease';
      el.style.opacity = '0';
    }
    return new Promise((resolve) => {
      this.scene.tweens.add({
        targets: objects,
        alpha: 0,
        duration: 400,
        onComplete: () => {
          objects.forEach((o) => o.destroy());
          dom?.destroy();
          resolve();
        },
      });
    });
  }

  /** Immediate cleanup (scene shutting down). */
  destroy(): void {
    this.stopFx.forEach((stop) => stop());
    this.objects.forEach((o) => o.destroy());
    this.dom?.destroy();
    this.objects = [];
    this.dom = null;
  }
}

/** Close-up of Luís's round mirror (the mirror photo). */
export class MirrorView extends PhotoCloseup {
  constructor(scene: Phaser.Scene, fx: Fx) {
    super(scene, fx, {
      frameKey: MIRROR_FRAME.key,
      hole: { w: MIRROR_FRAME.hole, h: MIRROR_FRAME.hole },
      round: true,
      glass: 0xc9dde3,
      ariaLabel: 'Foto de Luís e Babi no espelho',
      particles: { frames: ['heart', 'sparkle', 'sparkle'] },
    });
  }
}

/** The programme on screen, in a TV-shaped panel at the top of the screen. */
export class TvView {
  private readonly container: Phaser.GameObjects.Container;
  private readonly screen: Phaser.GameObjects.Sprite;
  private readonly caption: Phaser.GameObjects.BitmapText;
  private readonly panel: Phaser.GameObjects.Graphics;
  private timer?: Phaser.Time.TimerEvent;

  constructor(private readonly scene: Phaser.Scene) {
    const { width } = scene.scale;
    const sw = APARTMENT_SHEETS.tv.frameWidth * 2;
    const sh = APARTMENT_SHEETS.tv.frameHeight * 2;
    const x = Math.round((width - sw) / 2);
    const y = 18;
    const bezel = scene.add.graphics();
    bezel.fillStyle(PALETTE.ink, 1).fillRect(x - 6, y - 6, sw + 12, sh + 12);
    bezel.fillStyle(0x3a3640, 1).fillRect(x - 5, y - 5, sw + 10, sh + 10);
    bezel.fillStyle(PALETTE.ink, 1).fillRect(x + sw / 2 - 10, y + sh + 6, 20, 4);
    this.screen = scene.add.sprite(x, y, APARTMENT_SHEETS.tv.key, 0).setOrigin(0).setScale(2);
    this.caption = bitmapText(scene, width / 2, y + sh + 12).setOrigin(0.5, 0);
    const panel = scene.add.graphics();
    this.container = scene.add
      .container(0, 0, [panel, bezel, this.screen, this.caption])
      .setScrollFactor(0)
      .setDepth(OVERLAY_DEPTH)
      .setVisible(false);
    this.panel = panel;
  }

  get isOpen(): boolean {
    return this.container.visible;
  }

  show(program: TvProgramId): void {
    const p = TV_PROGRAMS[program];
    const [a, b] = p.frames;
    let flip = false;
    this.screen.setFrame(tvFrame('static'));
    this.caption.setText(p.title);
    const w = this.caption.width + 12;
    this.panel.clear();
    drawPanel(
      this.panel,
      Math.round(this.scene.scale.width / 2 - w / 2),
      this.caption.y - 2,
      w,
      14,
    );
    this.timer?.remove();
    this.scene.time.delayedCall(250, () => this.screen.setFrame(tvFrame(a)));
    this.timer = this.scene.time.addEvent({
      delay: 420,
      loop: true,
      startAt: 0,
      callback: () => {
        flip = !flip;
        this.screen.setFrame(tvFrame(flip ? b : a));
      },
    });
    this.container.setVisible(true).setAlpha(0);
    this.scene.tweens.add({ targets: this.container, alpha: 1, duration: 200 });
  }

  hide(): void {
    this.timer?.remove();
    this.timer = undefined;
    this.container.setVisible(false);
  }
}

export interface FridgeEntry {
  id: string;
  name: string;
  description: string;
  reaction: string;
}

export interface FridgeConfig {
  title: string;
  items: readonly FridgeEntry[];
  /** Spritesheet with one 16x16 icon per item, in the same order. */
  sheetKey: string;
}

export const LUIS_FRIDGE: FridgeConfig = {
  title: 'Geladeira',
  items: FRIDGE_ITEM_IDS.map((id) => ({ id, ...FRIDGE_ITEMS[id] })),
  sheetKey: APARTMENT_SHEETS.fridge.key,
};

/**
 * Open fridge: an inventory-style grid of what is inside. D-pad moves, A inspects, B/START
 * close. Nothing is taken yet: items carry flags for the future inventory.
 */
export class FridgeView {
  private readonly container: Phaser.GameObjects.Container;
  private readonly cursorBox: Phaser.GameObjects.Graphics;
  private readonly name: Phaser.GameObjects.BitmapText;
  private readonly text: Phaser.GameObjects.BitmapText;
  private cursor = 0;
  private readonly cols = 4;
  private readonly origin: { x: number; y: number };
  private readonly cell = 40;
  private readonly items: readonly FridgeEntry[];

  constructor(scene: Phaser.Scene, config: FridgeConfig = LUIS_FRIDGE) {
    this.items = config.items;
    const { width } = scene.scale;
    const w = this.cols * this.cell + 16;
    const rows = Math.ceil(this.items.length / this.cols);
    const h = rows * this.cell + 64;
    const x = Math.round((width - w) / 2);
    const y = 16;
    this.origin = { x: x + 8, y: y + 8 };
    const panel = scene.add.graphics();
    drawPanel(panel, x, y, w, h, 0xeef3f4);
    const title = bitmapText(scene, x + 10, y - 11, config.title).setTint(PALETTE.paper);
    drawPanel(panel, x + 4, y - 13, title.width + 12, 14, PALETTE.accent);
    const icons = this.items.map((_, i) => {
      const cx = this.origin.x + (i % this.cols) * this.cell + this.cell / 2;
      const cy = this.origin.y + Math.floor(i / this.cols) * this.cell + this.cell / 2;
      return scene.add.sprite(cx, cy, config.sheetKey, i).setScale(2);
    });
    this.cursorBox = scene.add.graphics();
    this.name = bitmapText(scene, x + 10, y + rows * this.cell + 12).setTint(PALETTE.accent);
    this.text = bitmapText(scene, x + 10, y + rows * this.cell + 25);
    this.text.setMaxWidth(w - 20);
    this.container = scene.add
      .container(0, 0, [panel, title, ...icons, this.cursorBox, this.name, this.text])
      .setScrollFactor(0)
      .setDepth(UI_DEPTH + 1)
      .setVisible(false);
  }

  open(): void {
    this.cursor = 0;
    this.refresh();
    this.container.setVisible(true);
  }

  close(): void {
    this.container.setVisible(false);
  }

  /** Id of the item under the cursor. */
  get current(): string {
    return this.items[this.cursor]?.id ?? '';
  }

  /** Returns 'close', 'select' (A on an item) or 'none'. */
  press(button: string): 'close' | 'select' | 'none' {
    const n = this.items.length;
    const move = { left: -1, right: 1, up: -this.cols, down: this.cols }[button];
    if (move !== undefined) {
      this.cursor = (this.cursor + move + n) % n;
      this.refresh();
      return 'none';
    }
    if (button === 'a') {
      this.text.setText(this.items[this.cursor]?.reaction ?? '');
      return 'select';
    }
    if (button === 'b' || button === 'start') return 'close';
    return 'none';
  }

  private refresh(): void {
    const item = this.items[this.cursor];
    const x = this.origin.x + (this.cursor % this.cols) * this.cell;
    const y = this.origin.y + Math.floor(this.cursor / this.cols) * this.cell;
    this.cursorBox.clear();
    this.cursorBox
      .lineStyle(2, PALETTE.accent, 1)
      .strokeRect(x + 3, y + 3, this.cell - 6, this.cell - 6);
    this.name.setText(item?.name ?? '');
    this.text.setText(item?.description ?? '');
  }
}
