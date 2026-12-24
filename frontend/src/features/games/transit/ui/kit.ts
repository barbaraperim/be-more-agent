import Phaser from 'phaser';
import type { ButtonName } from '../../../../protocol/events';
import { UI_FONT } from '../../overworld/config';
import { UI_DEPTH } from '../../overworld/ui';
import type { SaveData } from '../../state/save';

/**
 * BMO Transit's small UI kit: colours, text, panels and the button queue the async screens
 * await. Everything is drawn with Graphics and the game's bitmap font, at 400x240, sized for
 * the BMO's 5" screen (11 px text, generous focus outlines, nothing under 1 px).
 */

export const DEPTH = UI_DEPTH + 30;

export const C = {
  /** BMO's teal body, for the header. */
  bmo: 0x63c5b5,
  bmoDark: 0x3e9384,
  bmoScreen: 0xd2f5dc,
  /** Retro railway signage. */
  night: 0x1d2433,
  nightLight: 0x2b3448,
  panel: 0xf6f0e2,
  panelShade: 0xe2d8c2,
  ink: 0x2e2a33,
  muted: 0x7a6f62,
  cream: 0xf6f0e2,
  focus: 0xf2c14e,
  red: 0xd6453a,
  green: 0x3f9a5a,
  /** The schematic map. */
  map: 0xf4efe4,
  mapGrid: 0xe9e2d2,
  river: 0xcfe3ec,
  park: 0xdfe8cf,
  woods: 0xd3e0c2,
  campus: 0xece5d3,
  road: 0xe2d9c6,
  disabled: 0xb3aa9c,
} as const;

export const SCREEN = { w: 400, h: 240, header: 20, footer: 14 } as const;
export const CONTENT = {
  x: 0,
  y: SCREEN.header,
  w: SCREEN.w,
  h: SCREEN.h - SCREEN.header - SCREEN.footer,
} as const;

export function text(
  scene: Phaser.Scene,
  x: number,
  y: number,
  value: string,
  color: number = C.ink,
): Phaser.GameObjects.BitmapText {
  return scene.add
    .bitmapText(Math.round(x), Math.round(y), UI_FONT.key, value, UI_FONT.size)
    .setTint(color);
}

/** Truncates to fit `max` px, with an ellipsis. */
export function fit(scene: Phaser.Scene, value: string, max: number): string {
  const probe = scene.make.bitmapText(
    { x: 0, y: 0, font: UI_FONT.key, text: value, size: UI_FONT.size },
    false,
  );
  let s = value;
  while (s.length > 1 && probe.setText(s).width > max) s = s.slice(0, -2) + '…';
  probe.destroy();
  return s;
}

export function textWidth(scene: Phaser.Scene, value: string): number {
  const probe = scene.make.bitmapText(
    { x: 0, y: 0, font: UI_FONT.key, text: value, size: UI_FONT.size },
    false,
  );
  const w = probe.width;
  probe.destroy();
  return w;
}

export function panel(
  g: Phaser.GameObjects.Graphics,
  x: number,
  y: number,
  w: number,
  h: number,
  fill: number = C.panel,
  border: number = C.ink,
): void {
  g.fillStyle(border, 1);
  g.fillRoundedRect(x, y, w, h, 4);
  g.fillStyle(fill, 1);
  g.fillRoundedRect(x + 1, y + 1, w - 2, h - 2, 3);
}

/** The round line badge ("1" in the line's colour), as on station signs. */
export function lineBadge(
  scene: Phaser.Scene,
  layer: Phaser.GameObjects.Container,
  x: number,
  y: number,
  number: number,
  color: number,
  dim = false,
): void {
  const g = scene.add.graphics();
  g.fillStyle(C.ink, dim ? 0.4 : 1);
  g.fillCircle(x, y, 7);
  g.fillStyle(color, dim ? 0.4 : 1);
  g.fillCircle(x, y, 6);
  layer.add(g);
  const label = String(number);
  const t = text(scene, x - textWidth(scene, label) / 2, y - 6, label, 0xffffff).setAlpha(
    dim ? 0.6 : 1,
  );
  layer.add(t);
}

/** A container at the transit depth, fixed to the screen. */
export function layer(scene: Phaser.Scene, depth = DEPTH): Phaser.GameObjects.Container {
  return scene.add.container(0, 0).setDepth(depth).setScrollFactor(0);
}

export function clear(c: Phaser.GameObjects.Container): void {
  c.removeAll(true);
}

/** Buttons arrive from the scene (`press`); screens `await next()`. */
export class ButtonQueue {
  private queue: ButtonName[] = [];
  private waiter: ((b: ButtonName) => void) | null = null;

  push(b: ButtonName): void {
    if (this.waiter) {
      const w = this.waiter;
      this.waiter = null;
      w(b);
    } else if (this.queue.length < 4) {
      this.queue.push(b);
    }
  }

  next(): Promise<ButtonName> {
    const b = this.queue.shift();
    if (b) return Promise.resolve(b);
    return new Promise((resolve) => (this.waiter = resolve));
  }

  /** Resolves with the next button, or null after `ms` (animations that end on their own). */
  nextOr(scene: Phaser.Scene, ms: number): Promise<ButtonName | null> {
    const b = this.queue.shift();
    if (b) return Promise.resolve(b);
    return new Promise((resolve) => {
      const timer = scene.time.delayedCall(ms, () => {
        if (this.waiter === done) this.waiter = null;
        resolve(null);
      });
      const done = (button: ButtonName) => {
        timer.remove();
        resolve(button);
      };
      this.waiter = done;
    });
  }
}

/** What the app needs from the game (ExplorationScene implements it). */
export interface TransitHost {
  data(): Readonly<SaveData>;
  update(change: (d: SaveData) => void, reason: string, important?: boolean): void;
  /** The station where Luís is now, or null (always null inside a place). */
  here(): string | null;
  /** Luís is inside a place (no trains there: they only run on the outside map). */
  indoors(): boolean;
  /** Fast-travel rules for arriving at this station's place (scene exists, not busy...). */
  canArrive(stationId: string): boolean;
  playSound(key: string, volume?: number): void;
  reducedMotion(): boolean;
}

/** Shared by the tabs: the scene, the save, the buttons and the three layers. */
export interface AppContext {
  scene: Phaser.Scene;
  host: TransitHost;
  input: ButtonQueue;
  /** Tab content (cleared when switching). */
  content: Phaser.GameObjects.Container;
  /** Popups, keyboards, BMO's lines (above the content). */
  overlay: Phaser.GameObjects.Container;
  /** The controls legend at the bottom. */
  legend(value: string): void;
  data(): Readonly<SaveData>;
  update(change: (d: SaveData) => void, reason: string, important?: boolean): void;
  /** Called every frame while the app is open (animations). Returns an unsubscribe. */
  onFrame(cb: (dt: number, t: number) => void): () => void;
}
