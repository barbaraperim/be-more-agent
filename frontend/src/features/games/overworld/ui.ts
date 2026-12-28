import Phaser from 'phaser';
import { menuItemLabel, moveCursor, outfitMenuItems } from '../characters/outfitMenu';
import { animationKey } from '../characters/spritesheet';
import type { Character } from '../entities/Character';
import { PALETTE, UI_FONT } from './config';
import { PORTRAIT_SHEETS, PORTRAIT_SIZE } from '../portraits/content';
import { portraitFor, type PortraitPick } from '../portraits/model';
import { paginate } from './world';

export const UI_DEPTH = 1000;

/** The portrait's square: its margin inside the dialogue box, and where the text starts. */
const PORTRAIT_INSET = 4;
const PORTRAIT_TEXT_X = PORTRAIT_INSET + PORTRAIT_SIZE + 4 + 6;

/** Crisp pixel frame made of filled rectangles (strokes can blur when scaled). */
export function drawPanel(
  g: Phaser.GameObjects.Graphics,
  x: number,
  y: number,
  w: number,
  h: number,
  fill: number = PALETTE.paper,
): void {
  g.fillStyle(PALETTE.ink, 1)
    .fillRect(x + 1, y, w - 2, h)
    .fillRect(x, y + 1, w, h - 2);
  g.fillStyle(fill, 1).fillRect(x + 1, y + 1, w - 2, h - 2);
  g.fillStyle(PALETTE.paperShade, 1).fillRect(x + 2, y + h - 3, w - 4, 1);
}

export function bitmapText(
  scene: Phaser.Scene,
  x: number,
  y: number,
  text = '',
): Phaser.GameObjects.BitmapText {
  return scene.add.bitmapText(x, y, UI_FONT.key, text, UI_FONT.size).setTint(PALETTE.ink);
}

/**
 * Bottom-of-screen dialogue box with a name tab, typewriter text and a "next" arrow.
 * Long pages are re-wrapped and split so they always fit in three lines. Babi, Luís and BMO
 * get a portrait on the left (portraits/), its face following each line.
 */
export class DialogueBox {
  private readonly container: Phaser.GameObjects.Container;
  private readonly panel: Phaser.GameObjects.Graphics;
  private readonly body: Phaser.GameObjects.BitmapText;
  private readonly name: Phaser.GameObjects.BitmapText;
  private readonly arrow: Phaser.GameObjects.BitmapText;
  private readonly portrait: Phaser.GameObjects.Image;
  private pages: string[] = [];
  /** The portrait of each page (null: none), parallel to `pages`. */
  private faces: (PortraitPick | null)[] = [];
  /** Luís's outfit now, for his portrait (scenes with a hero set it). */
  luisOutfit: () => string | null = () => null;
  private page = 0;
  private shown = 0;
  /** Typewriter speed (the settings' text speed sets it). */
  charsPerSecond = 55;
  private readonly box: { x: number; y: number; w: number; h: number };

  constructor(private readonly scene: Phaser.Scene) {
    const { width, height } = scene.scale;
    this.box = { x: 6, y: height - 50, w: width - 12, h: 44 };
    this.panel = scene.add.graphics();
    this.body = bitmapText(scene, this.box.x + 8, this.box.y + 6);
    this.name = bitmapText(scene, this.box.x + 10, this.box.y - 11).setTint(PALETTE.paper);
    this.arrow = bitmapText(scene, this.box.x + this.box.w - 12, this.box.y + this.box.h - 13, '▼');
    this.portrait = scene.add
      .image(this.box.x + PORTRAIT_INSET + 2, this.box.y + PORTRAIT_INSET + 2, '__DEFAULT')
      .setOrigin(0)
      .setVisible(false);
    this.container = scene.add
      .container(0, 0, [this.panel, this.portrait, this.body, this.name, this.arrow])
      .setScrollFactor(0)
      .setDepth(UI_DEPTH)
      .setVisible(false);
    scene.tweens.add({ targets: this.arrow, y: '+=2', yoyo: true, repeat: -1, duration: 350 });
  }

  get isOpen(): boolean {
    return this.container.visible;
  }

  /** Draws above another overlay (the Cartografia) while it is open; no depth: back to normal. */
  setLayer(depth: number = UI_DEPTH): void {
    this.container.setDepth(depth);
  }

  open(title: string, pages: string[]): void {
    const ctx = { luisOutfit: this.luisOutfit() };
    const picks = pages.map((p) => this.loaded(portraitFor(title, p, ctx)));
    const withPortrait = picks.some((f) => f !== null);
    const textX = this.box.x + (withPortrait ? PORTRAIT_TEXT_X : 8);
    this.pages = [];
    this.faces = [];
    pages.forEach((p, i) => {
      for (const part of this.wrap(p, this.box.x + this.box.w - 14 - textX)) {
        this.pages.push(part);
        this.faces.push(picks[i] ?? null);
      }
    });
    this.page = 0;
    this.shown = 0;
    this.name.setText(title);
    this.body.setX(textX);
    const tabW = this.name.width + 12;
    this.panel.clear();
    drawPanel(this.panel, this.box.x, this.box.y, this.box.w, this.box.h);
    drawPanel(this.panel, this.box.x + 4, this.box.y - 13, tabW, 14, PALETTE.accent);
    const first = picks.find((f) => f !== null);
    if (first) {
      const at = PORTRAIT_INSET;
      const size = PORTRAIT_SIZE + 4;
      this.panel
        .fillStyle(PALETTE.ink, 1)
        .fillRect(this.box.x + at - 1, this.box.y + at - 1, size + 2, size + 2);
      this.panel
        .fillStyle(PORTRAIT_SHEETS[first.sheet].tint, 1)
        .fillRect(this.box.x + at, this.box.y + at, size, size);
    }
    this.showFace();
    this.body.setText('');
    this.arrow.setVisible(false);
    this.container.setVisible(true);
  }

  /** The pick, if its sheet is loaded (a scene that did not preload it shows no portrait). */
  private loaded(pick: PortraitPick | null): PortraitPick | null {
    return pick && this.scene.textures.exists(PORTRAIT_SHEETS[pick.sheet].key) ? pick : null;
  }

  private showFace(): void {
    const face = this.faces[this.page] ?? null;
    if (!face) {
      this.portrait.setVisible(false);
      return;
    }
    this.portrait.setTexture(PORTRAIT_SHEETS[face.sheet].key, face.frame).setVisible(true);
  }

  /** A pressed: finish the page, go to the next one, or close. Returns false once closed. */
  advance(): boolean {
    const text = this.pages[this.page] ?? '';
    if (this.shown < text.length) {
      this.shown = text.length;
      return true;
    }
    this.page += 1;
    this.shown = 0;
    if (this.page >= this.pages.length) {
      this.close();
      return false;
    }
    this.showFace();
    return true;
  }

  close(): void {
    this.container.setVisible(false);
  }

  update(deltaMs: number): void {
    if (!this.isOpen) return;
    const text = this.pages[this.page] ?? '';
    if (this.shown < text.length) {
      this.shown = Math.min(text.length, this.shown + (deltaMs / 1000) * this.charsPerSecond + 0.5);
    }
    const visible = text.slice(0, Math.floor(this.shown));
    if (this.body.text !== visible) this.body.setText(visible);
    this.arrow.setVisible(this.shown >= text.length);
  }

  /** Word-wrap with the real glyph widths, then split into pages of three lines. */
  private wrap(text: string, maxWidth: number): string[] {
    const measure = bitmapText(this.scene, 0, 0).setVisible(false);
    const lines: string[] = [];
    for (const paragraph of text.split('\n')) {
      let line = '';
      for (const word of paragraph.split(/\s+/)) {
        const candidate = line ? `${line} ${word}` : word;
        measure.setText(candidate);
        if (measure.width > maxWidth && line) {
          lines.push(line);
          line = word;
        } else {
          line = candidate;
        }
      }
      lines.push(line);
    }
    measure.destroy();
    return paginate(lines, 3);
  }
}

/** Slides a location name (and optional subtitle) in from the top of the screen. */
export class LocationBanner {
  private readonly container: Phaser.GameObjects.Container;
  private readonly panel: Phaser.GameObjects.Graphics;
  private readonly title: Phaser.GameObjects.BitmapText;
  private readonly subtitle: Phaser.GameObjects.BitmapText;
  private tween?: Phaser.Tweens.Tween;
  private hideTimer?: Phaser.Time.TimerEvent;

  constructor(private readonly scene: Phaser.Scene) {
    this.panel = scene.add.graphics();
    this.title = bitmapText(scene, 0, 4);
    this.subtitle = bitmapText(scene, 0, 16).setTint(PALETTE.muted);
    this.container = scene.add
      .container(0, -40, [this.panel, this.title, this.subtitle])
      .setScrollFactor(0)
      .setDepth(UI_DEPTH - 1);
  }

  show(title: string, subtitle = '', big = true): void {
    const { width } = this.scene.scale;
    this.title.setText(title).setFontSize(big ? UI_FONT.size * 2 : UI_FONT.size);
    this.subtitle.setText(subtitle).setVisible(subtitle !== '');
    this.title.setY(big ? 3 : 4);
    this.subtitle.setY(big ? 24 : 16);
    const w = Math.max(this.title.width, subtitle ? this.subtitle.width : 0) + 20;
    const h = big ? (subtitle ? 38 : 26) : subtitle ? 28 : 16;
    const x = Math.round((width - w) / 2);
    this.title.setX(x + Math.round((w - this.title.width) / 2));
    this.subtitle.setX(x + Math.round((w - this.subtitle.width) / 2));
    this.panel.clear();
    drawPanel(this.panel, x, 0, w, h);

    this.tween?.stop();
    this.hideTimer?.remove();
    this.container.setY(-h - 2);
    this.tween = this.scene.tweens.add({
      targets: this.container,
      y: 6,
      duration: 260,
      ease: 'Back.Out',
    });
    this.hideTimer = this.scene.time.delayedCall(big ? 2400 : 1800, () => {
      this.tween = this.scene.tweens.add({
        targets: this.container,
        y: -h - 2,
        duration: 260,
        ease: 'Quad.In',
      });
    });
  }
}

/** Small bouncing "A" bubble above the player when something can be interacted with. */
export class InteractPrompt {
  private readonly container: Phaser.GameObjects.Container;

  constructor(scene: Phaser.Scene, depth: number) {
    const g = scene.add.graphics();
    drawPanel(g, -6, -12, 13, 14);
    g.fillStyle(PALETTE.ink, 1).fillRect(-1, 2, 3, 1).fillRect(0, 3, 1, 1);
    const label = bitmapText(scene, -2, -12, 'A').setTint(PALETTE.accent);
    this.container = scene.add.container(0, 0, [g, label]).setDepth(depth).setVisible(false);
    scene.tweens.add({ targets: [g, label], y: '-=1', yoyo: true, repeat: -1, duration: 300 });
  }

  showAt(x: number, y: number): void {
    this.container.setPosition(Math.round(x), Math.round(y)).setVisible(true);
  }

  hide(): void {
    this.container.setVisible(false);
  }
}

/**
 * START menu for changing Luís's clothes. Up/down move, A applies, START closes.
 * (B is reserved by the game host: it always exits back to BMO's face.)
 */
export interface ChoiceItem {
  id: string;
  label: string;
}

/** Where a menu sits on screen. `dialogue`: bottom-right, just above the dialogue box. */
export type MenuPlacement = 'top-right' | 'dialogue' | 'center';

export type MenuResult =
  | { type: 'none' }
  | { type: 'move'; item: ChoiceItem }
  | { type: 'select'; item: ChoiceItem }
  | { type: 'cancel' };

/**
 * A vertical list menu driven by buttons: up/down move (with wrap-around), A selects,
 * B or START cancel. Used for every choice in the game (dialogue options, TV, outfits...).
 */
export class ChoiceMenu {
  private readonly container: Phaser.GameObjects.Container;
  private readonly panel: Phaser.GameObjects.Graphics;
  private readonly title: Phaser.GameObjects.BitmapText;
  private readonly rows: Phaser.GameObjects.BitmapText[] = [];
  private items: ChoiceItem[] = [];
  private cursor = 0;
  private placement: MenuPlacement = 'dialogue';
  /** Panel rectangle in screen pixels (for previews drawn next to the menu). */
  bounds = { x: 0, y: 0, width: 0, height: 0 };

  constructor(
    private readonly scene: Phaser.Scene,
    private readonly depth = UI_DEPTH + 1,
  ) {
    this.panel = scene.add.graphics();
    this.title = bitmapText(scene, 0, 0).setTint(PALETTE.paper);
    this.container = scene.add
      .container(0, 0, [this.panel, this.title])
      .setScrollFactor(0)
      .setDepth(depth)
      .setVisible(false);
  }

  /** Draws above another overlay (the Cartografia) while it is open; no depth: back to normal. */
  setLayer(depth: number = this.depth): void {
    this.container.setDepth(depth);
  }

  get isOpen(): boolean {
    return this.container.visible;
  }

  get cursorIndex(): number {
    return this.cursor;
  }

  get current(): ChoiceItem | undefined {
    return this.items[this.cursor];
  }

  open(
    items: ChoiceItem[],
    options: { title?: string; placement?: MenuPlacement; cursor?: number } = {},
  ): void {
    this.items = items;
    this.placement = options.placement ?? 'dialogue';
    this.title.setText(options.title ?? '');
    this.cursor = Math.max(0, Math.min(options.cursor ?? 0, items.length - 1));
    this.refresh();
    this.container.setVisible(true);
  }

  /** Replace the rows while open (e.g. "Boné: sim" → "Boné: não"), keeping the cursor. */
  setItems(items: ChoiceItem[]): void {
    this.items = items;
    this.cursor = Math.max(0, Math.min(this.cursor, items.length - 1));
    this.refresh();
  }

  close(): void {
    this.container.setVisible(false);
  }

  press(button: string): MenuResult {
    if (!this.isOpen || this.items.length === 0) return { type: 'none' };
    if (button === 'up' || button === 'down') {
      this.cursor = moveCursor(this.cursor, button === 'up' ? -1 : 1, this.items.length);
      this.refresh();
      return { type: 'move', item: this.items[this.cursor] as ChoiceItem };
    }
    if (button === 'a') return { type: 'select', item: this.items[this.cursor] as ChoiceItem };
    if (button === 'b' || button === 'start') return { type: 'cancel' };
    return { type: 'none' };
  }

  private refresh(): void {
    while (this.rows.length < this.items.length) {
      const row = bitmapText(this.scene, 0, 0);
      this.rows.push(row);
      this.container.add(row);
    }
    this.rows.forEach((row, i) => {
      const item = this.items[i];
      row.setVisible(Boolean(item));
      if (!item) return;
      const selected = i === this.cursor;
      row
        .setText(`${selected ? '> ' : '  '}${item.label}`)
        .setTint(selected ? PALETTE.accent : PALETTE.ink);
    });

    const { width: sw, height: sh } = this.scene.scale;
    const visible = this.rows.filter((r) => r.visible);
    const hasTitle = this.title.text !== '';
    // Wide enough for its title too (its tab would run off the screen).
    const titleWidth = hasTitle ? this.title.width + 8 : 0;
    const width = Math.min(sw - 12, Math.max(...visible.map((r) => r.width), titleWidth, 60) + 16);
    const height = this.items.length * UI_FONT.lineHeight + 12;
    const x =
      this.placement === 'center' ? Math.round((sw - width) / 2) : Math.round(sw - width - 8);
    const y =
      this.placement === 'top-right'
        ? 18
        : this.placement === 'center'
          ? Math.round((sh - height) / 2)
          : sh - 50 - height - (hasTitle ? 16 : 6);
    this.bounds = { x, y, width, height };
    this.panel.clear();
    drawPanel(this.panel, x, y, width, height);
    if (hasTitle) drawPanel(this.panel, x + 4, y - 13, this.title.width + 12, 14, PALETTE.accent);
    this.title.setPosition(x + 10, y - 11).setVisible(hasTitle);
    this.rows.forEach((row, i) => row.setPosition(x + 8, y + 6 + i * UI_FONT.lineHeight));
  }
}

/**
 * The outfit menu (START, or the wardrobe): outfits, the accessories of the current outfit,
 * then "Fechar". A applies right away and keeps the menu open; B/START close it.
 * With `preview`, a panel next to the menu shows the highlighted outfit walking.
 */
export class OutfitMenu {
  private readonly menu: ChoiceMenu;
  private readonly preview?: {
    panel: Phaser.GameObjects.Graphics;
    sprites: Phaser.GameObjects.Sprite[];
    container: Phaser.GameObjects.Container;
  };

  constructor(
    private readonly scene: Phaser.Scene,
    private readonly character: Character,
    private readonly options: {
      title?: string;
      preview?: boolean;
      placement?: MenuPlacement;
      onChange?: () => void;
      /** Only these outfits are offered (the save's unlocked ones). */
      unlocked?: () => readonly string[];
    } = {},
  ) {
    this.menu = new ChoiceMenu(scene);
    if (options.preview) {
      const panel = scene.add.graphics();
      const container = scene.add
        .container(0, 0, [panel])
        .setScrollFactor(0)
        .setDepth(UI_DEPTH + 1)
        .setVisible(false);
      this.preview = { panel, sprites: [], container };
    }
  }

  get isOpen(): boolean {
    return this.menu.isOpen;
  }

  open(): void {
    this.menu.open(this.items(), {
      title: this.options.title ?? 'Roupas',
      placement: this.options.placement ?? 'top-right',
    });
    this.refreshPreview();
  }

  close(): void {
    this.menu.close();
    this.preview?.container.setVisible(false);
  }

  /** Handles a button while open. Returns false once the menu closed. */
  press(button: string): boolean {
    const result = this.menu.press(button);
    if (result.type === 'cancel') this.close();
    if (result.type === 'select') {
      const [kind, id] = result.item.id.split(':');
      if (kind === 'close') this.close();
      else if (kind === 'outfit') this.character.setOutfit(id as never);
      else if (kind === 'accessory') this.character.toggleAccessory(id as never);
      if (kind !== 'close') this.options.onChange?.();
      if (this.isOpen) this.menu.setItems(this.items());
    }
    if (this.isOpen) this.refreshPreview();
    return this.isOpen;
  }

  private items(): ChoiceItem[] {
    return outfitMenuItems(this.character.definition, {
      outfit: this.character.outfit.id,
      isAccessoryVisible: (id) => this.character.isAccessoryVisible(id),
      unlocked: this.options.unlocked?.(),
    }).map((item) => ({
      id:
        item.kind === 'outfit'
          ? `outfit:${item.outfitId}`
          : item.kind === 'accessory'
            ? `accessory:${item.accessoryId}`
            : 'close',
      label: menuItemLabel(item),
    }));
  }

  /** The highlighted outfit (or the current one), with the accessories it would wear. */
  private refreshPreview(): void {
    const p = this.preview;
    if (!p) return;
    const def = this.character.definition;
    const [kind, id] = (this.menu.current?.id ?? '').split(':');
    const outfit =
      def.outfits.find((o) => kind === 'outfit' && o.id === id) ?? this.character.outfit;
    p.sprites.forEach((s) => s.destroy());
    const isCurrent = outfit.id === this.character.outfit.id;
    const sheets = [
      outfit.sheet.key,
      ...outfit.accessories
        .filter((a) => (isCurrent ? this.character.isAccessoryVisible(a.id) : a.visibleByDefault))
        .map((a) => a.sheet.key),
    ];
    const scale = 3;
    const w = def.frameWidth * scale + 16;
    const h = def.frameHeight * scale + 16;
    const { x, y } = this.menu.bounds;
    const px = x - w - 6;
    const py = y;
    p.panel.clear();
    drawPanel(p.panel, px, py, w, h);
    p.sprites = sheets.map((key) => {
      const sprite = this.scene.add
        .sprite(px + w / 2, py + h - 8, key, 0)
        .setOrigin(0.5, 1)
        .setScale(scale);
      sprite.play(animationKey(key, 'walk', 'down'));
      return sprite;
    });
    p.container.add(p.sprites);
    p.container.setVisible(true);
  }
}

interface ToastItem {
  title: string;
  subtitle: string;
  sparkle?: () => void;
}

/**
 * Celebration banner ("Memória descoberta!", achievements). Slides in at the top, sparkles,
 * and leaves on its own. Several toasts queue up, and wait while a full-screen card is up.
 */
export class Toast {
  private readonly container: Phaser.GameObjects.Container;
  private readonly panel: Phaser.GameObjects.Graphics;
  private readonly title: Phaser.GameObjects.BitmapText;
  private readonly subtitle: Phaser.GameObjects.BitmapText;
  private readonly queue: ToastItem[] = [];
  private showing = false;
  /** Full-screen cards up (a chapter's title card): nothing shows under them. */
  private holds = 0;
  private current: ToastItem | null = null;
  private timer: Phaser.Time.TimerEvent | null = null;

  constructor(private readonly scene: Phaser.Scene) {
    this.panel = scene.add.graphics();
    this.title = bitmapText(scene, 0, 4).setTint(PALETTE.accent);
    // Long subtitles (a mission) wrap instead of running off the screen.
    this.subtitle = bitmapText(scene, 0, 16)
      .setMaxWidth(scene.scale.width - 44)
      .setCenterAlign();
    this.container = scene.add
      .container(0, -40, [this.panel, this.title, this.subtitle])
      .setScrollFactor(0)
      .setDepth(UI_DEPTH + 3);
  }

  show(title: string, subtitle: string, sparkle?: () => void): void {
    this.queue.push({ title, subtitle, sparkle });
    if (!this.showing && this.holds === 0) this.next();
  }

  /**
   * A full-screen card opens: the queue waits, and the toast on screen (it would slide away
   * unseen under the card) goes back to the front of the queue. Pair with `release`.
   */
  hold(): void {
    this.holds += 1;
    if (this.holds > 1 || !this.showing) return;
    this.scene.tweens.killTweensOf(this.container);
    this.timer?.remove();
    this.timer = null;
    if (this.current) this.queue.unshift({ ...this.current, sparkle: undefined });
    this.current = null;
    this.container.setY(-80);
    this.showing = false;
  }

  /** The card closed: the queue goes on (what waited shows now, one at a time). */
  release(): void {
    if (this.holds === 0) return;
    this.holds -= 1;
    if (this.holds === 0 && !this.showing) this.next();
  }

  private next(): void {
    const item = this.holds === 0 ? this.queue.shift() : undefined;
    this.current = item ?? null;
    if (!item) {
      this.showing = false;
      return;
    }
    this.showing = true;
    const { width } = this.scene.scale;
    this.title.setText(`♥ ${item.title} ♥`);
    this.subtitle.setText(item.subtitle);
    const w = Math.max(this.title.width, this.subtitle.width) + 20;
    const x = Math.round((width - w) / 2);
    this.title.setX(x + Math.round((w - this.title.width) / 2));
    this.subtitle.setX(x + Math.round((w - this.subtitle.width) / 2));
    const h = item.subtitle ? 18 + Math.round(this.subtitle.height) : 30;
    this.panel.clear();
    drawPanel(this.panel, x, 0, w, Math.max(30, h));
    const hidden = -Math.max(30, h) - 4;
    this.container.setY(hidden);
    item.sparkle?.();
    this.scene.tweens.add({
      targets: this.container,
      y: 8,
      duration: 280,
      ease: 'Back.Out',
      onComplete: () => {
        this.timer = this.scene.time.delayedCall(2600, () => {
          this.timer = null;
          this.scene.tweens.add({
            targets: this.container,
            y: hidden,
            duration: 240,
            ease: 'Quad.In',
            onComplete: () => this.next(),
          });
        });
      },
    });
  }
}

/** A small hint line at the bottom-right ("A: levantar"), for long interactions. */
export class HintLabel {
  private readonly container: Phaser.GameObjects.Container;
  private readonly panel: Phaser.GameObjects.Graphics;
  private readonly text: Phaser.GameObjects.BitmapText;

  constructor(private readonly scene: Phaser.Scene) {
    this.panel = scene.add.graphics();
    this.text = bitmapText(scene, 0, 0);
    this.container = scene.add
      .container(0, 0, [this.panel, this.text])
      .setScrollFactor(0)
      .setDepth(UI_DEPTH + 2)
      .setVisible(false);
  }

  show(text: string): void {
    const { width, height } = this.scene.scale;
    this.text.setText(text);
    const w = this.text.width + 14;
    const x = width - w - 6;
    const y = height - 22;
    this.panel.clear();
    drawPanel(this.panel, x, y, w, 16);
    this.text.setPosition(x + 7, y + 2);
    this.container.setVisible(true);
  }

  hide(): void {
    this.container.setVisible(false);
  }

  /** The text on screen, or null when hidden. */
  get current(): string | null {
    return this.container.visible ? this.text.text : null;
  }
}
