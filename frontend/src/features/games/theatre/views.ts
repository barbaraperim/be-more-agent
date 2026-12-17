import Phaser from 'phaser';
import { PALETTE, UI_FONT } from '../overworld/config';
import { UI_DEPTH, bitmapText, drawPanel } from '../overworld/ui';
import { ITEM_ICONS, THEATRE_IMAGES } from './assets';
import { EVIDENCE, TRIAL_UI, type EvidenceId } from './content';

/**
 * The theatre's screens, drawn over the map with the bitmap font (400×240, D-pad/A/B only):
 * the case file, an item card, the mission's title, the end card, Louis's portrait, the hero's
 * nameplate and the "CONTRADIÇÃO!" burst. Each one is created, waits and is destroyed.
 */

const SCREEN = { w: 400, h: 240 } as const;
const VELVET = 0x62101a;
const GOLD = 0xe8c46a;

function layer(scene: Phaser.Scene, depth = UI_DEPTH + 20): Phaser.GameObjects.Container {
  return scene.add.container(0, 0).setScrollFactor(0).setDepth(depth);
}

/** BitmapText wrapped to `width`. */
function wrapped(
  scene: Phaser.Scene,
  x: number,
  y: number,
  text: string,
  width: number,
): Phaser.GameObjects.BitmapText {
  return bitmapText(scene, x, y, text).setMaxWidth(width);
}

/**
 * The case file: the evidence found in this visit, with icon and description. Up/down moves,
 * A picks (resolves the id), B goes back (null). `title` is shown in the header.
 */
export class CaseFileView {
  private readonly root: Phaser.GameObjects.Container;
  private readonly rows: Phaser.GameObjects.BitmapText[] = [];
  private readonly icon: Phaser.GameObjects.Image;
  private readonly name: Phaser.GameObjects.BitmapText;
  private readonly description: Phaser.GameObjects.BitmapText;
  private readonly cursor: Phaser.GameObjects.BitmapText;
  private index = 0;

  constructor(
    scene: Phaser.Scene,
    private readonly items: readonly EvidenceId[],
    title: string = TRIAL_UI.caseFile,
    hint: string = TRIAL_UI.hint,
  ) {
    this.root = layer(scene);
    const g = scene.add.graphics();
    const x = 12;
    const y = 14;
    const w = SCREEN.w - 24;
    const h = 164;
    // The list on the left (one line per name), the selected piece on the right.
    const split = 190;
    drawPanel(g, x, y, w, h);
    g.fillStyle(VELVET, 1).fillRect(x + 2, y + 2, w - 4, 14);
    g.fillStyle(PALETTE.paperShade, 1).fillRect(x + split, y + 20, 1, h - 40);
    this.root.add(g);
    this.root.add(bitmapText(scene, x + 8, y + 3, title).setTint(GOLD));
    this.cursor = bitmapText(scene, x + 6, 0, '>').setTint(PALETTE.accent);
    this.root.add(this.cursor);
    items.forEach((id, i) => {
      const row = bitmapText(scene, x + 30, y + 22 + i * 15, EVIDENCE[id].name);
      const ic = scene.add.image(x + 21, y + 28 + i * 15, ITEM_ICONS.key, EVIDENCE[id].icon);
      this.root.add([ic, row]);
      this.rows.push(row);
    });
    if (items.length === 0) {
      this.root.add(wrapped(scene, x + 12, y + 26, TRIAL_UI.emptyCaseFile, 150));
    }
    this.icon = scene.add.image(x + split + 20, y + 36, ITEM_ICONS.key, 0).setScale(2);
    this.name = wrapped(scene, x + split + 38, y + 24, '', w - split - 44).setTint(PALETTE.accent);
    this.description = wrapped(scene, x + split + 8, y + 58, '', w - split - 14);
    this.root.add([this.icon, this.name, this.description]);
    this.root.add(bitmapText(scene, x + 8, y + h - 14, hint).setTint(PALETTE.muted));
    this.refresh();
  }

  /** Waits for a choice. */
  async choose(next: (buttons: readonly string[]) => Promise<string>): Promise<EvidenceId | null> {
    try {
      for (;;) {
        const b = await next(['up', 'down', 'a', 'b', 'start']);
        if (b === 'b' || b === 'start') return null;
        if (b === 'a') {
          const id = this.items[this.index];
          if (id) return id;
          return null;
        }
        if (this.items.length > 0) {
          const step = b === 'up' ? -1 : 1;
          this.index = (this.index + step + this.items.length) % this.items.length;
          this.refresh();
        }
      }
    } finally {
      this.root.destroy();
    }
  }

  private refresh(): void {
    const id = this.items[this.index];
    this.cursor.setVisible(id !== undefined).setY(14 + 22 + this.index * 15);
    this.rows.forEach((r, i) => r.setTint(i === this.index ? PALETTE.accent : PALETTE.ink));
    if (!id) {
      this.icon.setVisible(false);
      return;
    }
    const e = EVIDENCE[id];
    this.icon.setVisible(true).setFrame(e.icon);
    this.name.setText(e.name);
    this.description.setText(e.description);
  }
}

/** "Evidência encontrada": a card with the icon, the name and the description (A closes). */
export function itemCard(
  scene: Phaser.Scene,
  header: string,
  frame: number,
  name: string,
  description: string,
): Phaser.GameObjects.Container {
  const root = layer(scene);
  const g = scene.add.graphics();
  const w = 260;
  const h = 96;
  const x = (SCREEN.w - w) / 2;
  const y = 40;
  drawPanel(g, x, y, w, h);
  g.fillStyle(VELVET, 1).fillRect(x + 2, y + 2, w - 4, 14);
  root.add(g);
  root.add(bitmapText(scene, x + 8, y + 3, header).setTint(GOLD));
  root.add(scene.add.image(x + 26, y + 42, ITEM_ICONS.key, frame).setScale(2));
  root.add(wrapped(scene, x + 48, y + 22, name, w - 56).setTint(PALETTE.accent));
  root.add(wrapped(scene, x + 48, y + 38, description, w - 56));
  root.setAlpha(0);
  scene.tweens.add({ targets: root, alpha: 1, duration: 180 });
  return root;
}

/** The mission's title over the dark: big gold title, subtitle under it. */
export function titleCard(
  scene: Phaser.Scene,
  title: string,
  subtitle: string,
): Phaser.GameObjects.Container {
  const root = layer(scene, UI_DEPTH + 30);
  const veil = scene.add.rectangle(0, 0, SCREEN.w, SCREEN.h, 0x0b0408, 0.88).setOrigin(0);
  const t = scene.add
    .bitmapText(SCREEN.w / 2, 96, UI_FONT.key, title, UI_FONT.size)
    .setOrigin(0.5)
    .setScale(2)
    .setTint(GOLD)
    .setMaxWidth(190)
    .setCenterAlign();
  const s = scene.add
    .bitmapText(SCREEN.w / 2, 140, UI_FONT.key, subtitle, UI_FONT.size)
    .setOrigin(0.5)
    .setTint(0xe9dcc4);
  const line = scene.add.rectangle(SCREEN.w / 2, 124, 160, 1, GOLD).setOrigin(0.5);
  root.add([veil, t, line, s]);
  root.setAlpha(0);
  scene.tweens.add({ targets: root, alpha: 1, duration: 600 });
  return root;
}

/** "FIM DO ESPETÁCULO", the ending's name and caption, over black. */
export function endCard(
  scene: Phaser.Scene,
  heading: string,
  name: string,
  caption: string,
): Phaser.GameObjects.Container {
  const root = layer(scene, UI_DEPTH + 40);
  const black = scene.add.rectangle(0, 0, SCREEN.w, SCREEN.h, 0x000000, 1).setOrigin(0);
  const t = scene.add
    .bitmapText(SCREEN.w / 2, 88, UI_FONT.key, heading, UI_FONT.size)
    .setOrigin(0.5)
    .setScale(2)
    .setTint(GOLD);
  const n = scene.add
    .bitmapText(SCREEN.w / 2, 124, UI_FONT.key, name, UI_FONT.size)
    .setOrigin(0.5)
    .setTint(0xf0e6d2);
  const c = scene.add
    .bitmapText(SCREEN.w / 2, 142, UI_FONT.key, caption, UI_FONT.size)
    .setOrigin(0.5)
    .setTint(0xb9a98f)
    .setMaxWidth(320)
    .setCenterAlign();
  root.add([black, t, n, c]);
  for (const [i, o] of [t, n, c].entries()) {
    o.setAlpha(0);
    scene.tweens.add({ targets: o, alpha: 1, delay: 300 + i * 500, duration: 600 });
  }
  return root;
}

/** Louis's portrait, big, in its gilded frame. */
export function portraitView(scene: Phaser.Scene): Phaser.GameObjects.Container {
  const root = layer(scene);
  const veil = scene.add.rectangle(0, 0, SCREEN.w, SCREEN.h, 0x000000, 0.7).setOrigin(0);
  const img = scene.add.image(SCREEN.w / 2, 92, THEATRE_IMAGES.portrait.key).setScale(2);
  root.add([veil, img]);
  root.setAlpha(0);
  scene.tweens.add({ targets: root, alpha: 1, duration: 250 });
  return root;
}

/** The hero's name in the corner ("Louis" in the theatre; "Luís" again at the very end). */
export class Nameplate {
  private readonly root: Phaser.GameObjects.Container;
  private readonly g: Phaser.GameObjects.Graphics;
  private readonly text: Phaser.GameObjects.BitmapText;

  constructor(
    private readonly scene: Phaser.Scene,
    name: string,
  ) {
    this.root = layer(scene, UI_DEPTH - 5);
    this.g = scene.add.graphics();
    this.text = bitmapText(scene, 12, 25, name);
    this.root.add([this.g, this.text]);
    this.draw();
  }

  set(name: string, flourish = false): void {
    this.text.setText(name);
    this.draw();
    if (flourish) {
      this.root.setScale(1);
      this.scene.tweens.add({
        targets: this.root,
        alpha: 0.2,
        yoyo: true,
        repeat: 2,
        duration: 120,
      });
    }
  }

  destroy(): void {
    this.root.destroy();
  }

  private draw(): void {
    this.g.clear();
    drawPanel(this.g, 6, 22, this.text.width + 12, 16);
    this.g.fillStyle(VELVET, 1).fillRect(7, 23, 2, 14);
  }
}

/** The "CONTRADIÇÃO!" burst: a jagged gold star with the word, shaking. Resolves when gone. */
export function contradictionBurst(scene: Phaser.Scene): Promise<void> {
  const root = layer(scene, UI_DEPTH + 25);
  const g = scene.add.graphics();
  const cx = SCREEN.w / 2;
  const cy = 92;
  const points: Phaser.Math.Vector2[] = [];
  for (let i = 0; i < 28; i++) {
    const r = i % 2 === 0 ? 120 : 82;
    const a = (i / 28) * Math.PI * 2;
    points.push(new Phaser.Math.Vector2(cx + Math.cos(a) * r, cy + Math.sin(a) * r * 0.38));
  }
  g.fillStyle(0x2e0a10, 1).fillPoints(points, true);
  g.fillStyle(0xb02a33, 1).fillPoints(
    points.map((p) => new Phaser.Math.Vector2(cx + (p.x - cx) * 0.9, cy + (p.y - cy) * 0.86)),
    true,
  );
  const t = scene.add
    .bitmapText(cx, cy, UI_FONT.key, TRIAL_UI.contradiction, UI_FONT.size)
    .setOrigin(0.5)
    .setScale(2)
    .setTint(GOLD);
  root.add([g, t]);
  root.setScale(0.2).setPosition(cx * 0.8, cy * 0.8);
  scene.tweens.add({ targets: root, scale: 1, x: 0, y: 0, duration: 160, ease: 'Back.easeOut' });
  scene.cameras.main.shake(220, 0.006);
  return new Promise((resolve) =>
    scene.time.delayedCall(1100, () => {
      scene.tweens.add({
        targets: root,
        alpha: 0,
        duration: 200,
        onComplete: () => {
          root.destroy();
          resolve();
        },
      });
    }),
  );
}
