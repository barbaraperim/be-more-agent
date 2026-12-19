import Phaser from 'phaser';
import { PALETTE } from './config';
import { BMO_ICONS, BMO_MENU_COLS as COLS, moveInGrid, type BmoIconId } from './bmoMenuData';
import { UI_DEPTH, bitmapText } from './ui';

/**
 * BMO's menu drawn as BMO himself: a teal console with a light green screen showing one pixel
 * icon per item, and his buttons below. Arrows move, A opens, B or START close; SELECT (handled
 * by the scene) goes straight to the map. Icons can also be tapped / clicked.
 *
 * Icons are 12 × 12 pixel grids (bmoMenuData.ts) drawn into textures, shown at 2x. Always
 * three columns; when there are more than two rows, the screen shows two at a time and scrolls
 * with the cursor (a scroll bar and ▲ ▼ on the screen's edge say there is more).
 */

export type { BmoIconId };

const ICON_COLORS: Readonly<Record<string, number>> = {
  O: 0x1e3b33,
  W: 0xfbf6ea,
  w: 0xe8dfc9,
  y: 0xf3dfa2,
  v: 0xd9bf78,
  G: 0x3f9a5a,
  g: 0x9bd34a,
  B: 0x2f6fd0,
  b: 0x8fc3f0,
  R: 0xd6453a,
  Y: 0xf2c14e,
  P: 0xf2a7c6,
  C: 0xe39a4f,
  K: 0x2e2a33,
};

const COLORS = {
  body: 0x63c5b5,
  bodyLight: 0x86d6c8,
  bodyDark: 0x4aa597,
  screen: 0xd2f5dc,
  screenShade: 0xb5e8c4,
  selected: 0x9fdcbc,
  text: 0x1e4d40,
  ink: PALETTE.ink,
  yellow: 0xf2c14e,
  red: 0xd6453a,
  green: 0x3f9a5a,
  blue: 0x2f6fd0,
} as const;

const CELL_W = 64;
const CELL_H = 52;
const ICON_SCALE = 2;
/** Two rows of icons fit the 240 px screen with BMO's buttons below; more rows scroll. */
const VISIBLE_ROWS = 2;
/** Room on the screen's right edge for the scroll bar (only when the menu scrolls). */
const SCROLL_W = 10;

export interface BmoMenuItem {
  id: string;
  label: string;
  icon: BmoIconId;
  /** A red dot on the icon (something new inside). */
  news?: boolean;
}

export type BmoMenuResult =
  { type: 'none' } | { type: 'move' } | { type: 'select'; id: string } | { type: 'cancel' };

function iconKey(id: BmoIconId): string {
  return `bmo-icon-${id}`;
}

function ensureIcons(scene: Phaser.Scene): void {
  for (const [id, rows] of Object.entries(BMO_ICONS) as [BmoIconId, readonly string[]][]) {
    const key = iconKey(id);
    if (scene.textures.exists(key)) continue;
    const g = scene.make.graphics({}, false);
    rows.forEach((row, y) => {
      [...row].forEach((ch, x) => {
        const color = ICON_COLORS[ch];
        if (color !== undefined) g.fillStyle(color, 1).fillRect(x, y, 1, 1);
      });
    });
    g.generateTexture(key, 12, 12);
    g.destroy();
  }
}

export class BmoMenuView {
  private readonly container: Phaser.GameObjects.Container;
  private readonly cursorBox: Phaser.GameObjects.Graphics;
  private readonly cells: { x: number; row: number; parts: Phaser.GameObjects.GameObject[] }[] = [];
  private cursor = 0;
  private readonly cols = COLS;
  private readonly rows: number;
  /** First visible row. */
  private top = 0;
  private readonly gridY: number;
  private readonly scrollBar: Phaser.GameObjects.Graphics;
  private readonly arrowUp: Phaser.GameObjects.BitmapText;
  private readonly arrowDown: Phaser.GameObjects.BitmapText;
  private readonly track: { x: number; y: number; h: number };

  constructor(
    scene: Phaser.Scene,
    private readonly items: readonly BmoMenuItem[],
    onTap: (id: string) => void,
    title = 'BMO',
    hint = 'A: abrir   B: voltar',
  ) {
    ensureIcons(scene);
    const { width } = scene.scale;
    this.rows = Math.max(1, Math.ceil(items.length / this.cols));
    const scrolls = this.rows > VISIBLE_ROWS;
    const screenW = this.cols * CELL_W + 16 + (scrolls ? SCROLL_W : 0);
    const screenH = Math.min(this.rows, VISIBLE_ROWS) * CELL_H + 24;
    const bodyW = screenW + 28;
    const bodyX = Math.round((width - bodyW) / 2);
    const bodyY = 8;
    const screenX = bodyX + 14;
    const screenY = bodyY + 12;
    const bodyH = screenH + 80;

    const g = scene.add.graphics();
    // BMO's body: outline, teal, a lighter edge on the left, darker bottom.
    g.fillStyle(COLORS.ink, 1)
      .fillRect(bodyX + 2, bodyY, bodyW - 4, bodyH)
      .fillRect(bodyX, bodyY + 2, bodyW, bodyH - 4)
      .fillRect(bodyX + 1, bodyY + 1, bodyW - 2, bodyH - 2);
    g.fillStyle(COLORS.body, 1).fillRect(bodyX + 2, bodyY + 2, bodyW - 4, bodyH - 4);
    g.fillStyle(COLORS.bodyLight, 1).fillRect(bodyX + 3, bodyY + 3, 2, bodyH - 8);
    g.fillStyle(COLORS.bodyDark, 1).fillRect(bodyX + 3, bodyY + bodyH - 6, bodyW - 6, 3);
    // The screen.
    g.fillStyle(COLORS.ink, 1).fillRect(screenX - 2, screenY - 2, screenW + 4, screenH + 4);
    g.fillStyle(COLORS.screen, 1).fillRect(screenX, screenY, screenW, screenH);
    g.fillStyle(COLORS.screenShade, 1).fillRect(screenX, screenY + screenH - 2, screenW, 2);
    // Below the screen: the cartridge slot, the D-pad and the buttons.
    const by = screenY + screenH + 30;
    g.fillStyle(COLORS.bodyDark, 1).fillRect(bodyX + 22, screenY + screenH + 8, 60, 3);
    g.fillStyle(COLORS.ink, 1)
      .fillRect(bodyX + 30, by - 9, 8, 26)
      .fillRect(bodyX + 21, by, 26, 8);
    g.fillStyle(COLORS.yellow, 1)
      .fillRect(bodyX + 31, by - 8, 6, 24)
      .fillRect(bodyX + 22, by + 1, 24, 6);
    const rx = bodyX + bodyW - 34;
    g.fillStyle(COLORS.ink, 1).fillCircle(rx, by - 2, 9);
    g.fillStyle(COLORS.red, 1).fillCircle(rx, by - 2, 8);
    g.fillStyle(COLORS.ink, 1).fillTriangle(rx - 30, by + 18, rx - 20, by + 1, rx - 10, by + 18);
    g.fillStyle(COLORS.green, 1).fillTriangle(rx - 28, by + 17, rx - 20, by + 3, rx - 12, by + 17);
    g.fillStyle(COLORS.ink, 1).fillCircle(rx + 8, by + 16, 5);
    g.fillStyle(COLORS.blue, 1).fillCircle(rx + 8, by + 16, 4);

    const header = bitmapText(scene, 0, screenY + 4, title).setTint(COLORS.text);
    header.setX(Math.round(screenX + (screenW - header.width) / 2));
    const hintText = bitmapText(scene, 0, screenY + screenH + 14, hint).setTint(COLORS.text);
    hintText.setX(Math.round(bodyX + (bodyW - hintText.width) / 2));

    this.cursorBox = scene.add.graphics();
    this.gridY = screenY + 18;
    // The scroll bar: a track on the screen's right edge, ▲ / ▼ when there is more that way.
    this.track = { x: screenX + screenW - 7, y: this.gridY + 10, h: VISIBLE_ROWS * CELL_H - 24 };
    this.scrollBar = scene.add.graphics().setVisible(scrolls);
    this.arrowUp = bitmapText(scene, screenX + screenW - 9, this.gridY - 4, '▲')
      .setTint(COLORS.text)
      .setVisible(false);
    this.arrowDown = bitmapText(
      scene,
      screenX + screenW - 9,
      this.gridY + VISIBLE_ROWS * CELL_H - 14,
      '▼',
    )
      .setTint(COLORS.text)
      .setVisible(false);
    const parts: Phaser.GameObjects.GameObject[] = [
      g,
      this.cursorBox,
      header,
      hintText,
      this.scrollBar,
      this.arrowUp,
      this.arrowDown,
    ];
    items.forEach((item, i) => {
      const col = i % this.cols;
      const row = Math.floor(i / this.cols);
      const x = screenX + 8 + col * CELL_W;
      // Placed at y 0 of its row; layout() moves the visible rows into place.
      const y = 0;
      const cellParts: Phaser.GameObjects.GameObject[] = [];
      this.cells.push({ x, row, parts: cellParts });
      const icon = scene.add
        .image(x + CELL_W / 2, y + 16, iconKey(item.icon))
        .setScale(ICON_SCALE)
        .setInteractive({ useHandCursor: true });
      icon.on(Phaser.Input.Events.GAMEOBJECT_POINTER_DOWN, () => {
        this.cursor = i;
        this.refresh();
        onTap(item.id);
      });
      cellParts.push(icon);
      if (item.news) {
        const dot = scene.add.graphics();
        const dx = x + CELL_W / 2 + 12;
        const dy = y + 4;
        dot.fillStyle(COLORS.ink, 1).fillRect(dx - 1, dy - 1, 7, 7);
        dot.fillStyle(COLORS.red, 1).fillRect(dx, dy, 5, 5);
        cellParts.push(dot);
      }
      const label = bitmapText(scene, 0, y + 33, item.label).setTint(COLORS.text);
      label.setX(Math.round(x + (CELL_W - label.width) / 2));
      cellParts.push(label);
      parts.push(scene.add.container(0, 0, cellParts));
    });

    this.container = scene.add
      .container(0, 0, parts)
      .setScrollFactor(0)
      // Above the notices (toasts), below the screens it opens.
      .setDepth(UI_DEPTH + 5);
    this.refresh();
  }

  get current(): BmoMenuItem | undefined {
    return this.items[this.cursor];
  }

  press(button: string): BmoMenuResult {
    if (this.items.length === 0) return { type: 'cancel' };
    if (button === 'up' || button === 'down' || button === 'left' || button === 'right') {
      const next = moveInGrid(this.cursor, button, this.items.length, this.cols);
      if (next !== this.cursor) {
        this.cursor = next;
        this.refresh();
      }
      return { type: 'move' };
    }
    if (button === 'a') {
      const item = this.items[this.cursor];
      return item ? { type: 'select', id: item.id } : { type: 'none' };
    }
    if (button === 'b' || button === 'start') return { type: 'cancel' };
    return { type: 'none' };
  }

  setCursor(index: number): void {
    this.cursor = Phaser.Math.Clamp(index, 0, Math.max(0, this.items.length - 1));
    this.refresh();
  }

  get cursorIndex(): number {
    return this.cursor;
  }

  destroy(): void {
    this.container.destroy();
  }

  /** Scrolls so the cursor's row is visible, then shows only the visible rows. */
  private layout(): void {
    const row = Math.floor(this.cursor / this.cols);
    if (row < this.top) this.top = row;
    if (row >= this.top + VISIBLE_ROWS) this.top = row - VISIBLE_ROWS + 1;
    this.top = Phaser.Math.Clamp(this.top, 0, Math.max(0, this.rows - VISIBLE_ROWS));
    for (const cell of this.cells) {
      const visible = cell.row >= this.top && cell.row < this.top + VISIBLE_ROWS;
      const box = cell.parts[0]?.parentContainer;
      box?.setVisible(visible).setY(this.gridY + (cell.row - this.top) * CELL_H);
      // Hidden icons must not catch taps.
      for (const part of cell.parts) {
        if (part instanceof Phaser.GameObjects.Image && part.input) part.input.enabled = visible;
      }
    }
    if (this.rows <= VISIBLE_ROWS) return;
    const { x, y, h } = this.track;
    const thumbH = Math.max(8, Math.round((h * VISIBLE_ROWS) / this.rows));
    const thumbY = y + Math.round(((h - thumbH) * this.top) / (this.rows - VISIBLE_ROWS));
    this.scrollBar
      .clear()
      .fillStyle(COLORS.screenShade, 1)
      .fillRect(x, y, 3, h)
      .fillStyle(COLORS.text, 1)
      .fillRect(x, thumbY, 3, thumbH);
    this.arrowUp.setVisible(this.top > 0);
    this.arrowDown.setVisible(this.top + VISIBLE_ROWS < this.rows);
  }

  private refresh(): void {
    this.layout();
    const cell = this.cells[this.cursor];
    const g = this.cursorBox.clear();
    if (!cell) return;
    const x = cell.x + 2;
    const y = this.gridY + (cell.row - this.top) * CELL_H - 2;
    const w = CELL_W - 4;
    const h = CELL_H - 4;
    g.fillStyle(COLORS.text, 1)
      .fillRect(x + 1, y, w - 2, h)
      .fillRect(x, y + 1, w, h - 2);
    g.fillStyle(COLORS.selected, 1).fillRect(x + 1, y + 1, w - 2, h - 2);
  }
}
