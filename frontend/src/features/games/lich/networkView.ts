import Phaser from 'phaser';
import { LINE_HYPOTHESIS, NODE_COLORS, drawNode } from '../cartography/CartographyView';
import type { NodeCategory } from '../cartography/content';
import { UI_DEPTH, bitmapText } from '../overworld/ui';
import { flickerOn } from '../anomalies/fx';
import {
  linkState,
  organicLayout,
  sheetPosition,
  warmth,
  type ArenaNode,
  type Box,
  type NetworkState,
  type Point,
} from './network';

/**
 * Phase III drawing (docs/lich.md).
 *
 * - `NetworkRevealView`: the Projeto Cartografia over the arena, as saved: its nodes on the
 *   geographic grid, the connections drawn one by one, the grid fading while the nodes relax
 *   into an organic network, and the title becoming "Rede de Afetos".
 * - `ArenaNetworkView`: the glowing nodes on the arena floor, their lines, and the room warming
 *   as the network wakes.
 *
 * One Graphics each, redrawn only while something moves (cheap on the Pi). Reduced motion: no
 * tweens or flicker; each step appears at once.
 */

const BG = 0x222d32;
const GRID = 0x2c393f;
const TITLE = 0xe0e7df;
const TITLE_NEW = 0xf2d58a;
const LINE = 0xb5cba5;
const LINE_WARM = 0xf2d58a;
const HIGHLIGHT = 0xf2d58a;
const DIM = 0x5b6466;

/** Above the arena and its HUD, below the dialogue box (UI_DEPTH). */
const REVEAL_DEPTH = UI_DEPTH - 2;
const REVEAL = { x: 0, y: 0, w: 400, h: 186 } as const;
const SHEET_BOX: Box = { x: 10, y: 24, w: 380, h: 156 };

export interface RevealNode {
  id: string;
  category: NodeCategory;
  at: Point;
}

function tween(scene: Phaser.Scene, ms: number, onUpdate: (t: number) => void): Promise<void> {
  return new Promise((resolve) => {
    scene.tweens.addCounter({
      from: 0,
      to: 1,
      duration: ms,
      ease: 'Sine.InOut',
      onUpdate: (tw) => onUpdate(tw.getValue() ?? 1),
      onComplete: () => {
        onUpdate(1);
        resolve();
      },
    });
  });
}

function wait(scene: Phaser.Scene, ms: number): Promise<void> {
  return new Promise((resolve) => scene.time.delayedCall(ms, resolve));
}

export class NetworkRevealView {
  private readonly container: Phaser.GameObjects.Container;
  private readonly g: Phaser.GameObjects.Graphics;
  private readonly title: Phaser.GameObjects.BitmapText;
  private readonly geo: Point[];
  private readonly organic: Point[];
  private positions: Point[];
  private shownLinks = 0;
  private gridAlpha = 1;
  private highlighted = new Set<number>();
  private warm = false;

  constructor(
    private readonly scene: Phaser.Scene,
    private readonly reduced: boolean,
    private readonly nodes: readonly RevealNode[],
    private readonly links: readonly [number, number][],
    oldTitle: string,
    /** Which of `links` Luís drew himself (Hipóteses Cartográficas): drawn in their colour. */
    private readonly authored: ReadonlySet<number> = new Set(),
  ) {
    this.geo = nodes.map((n) => sheetPosition(n.at, SHEET_BOX));
    this.organic = organicLayout(this.geo, links, SHEET_BOX);
    this.positions = this.geo.map((p) => ({ ...p }));
    this.g = scene.add.graphics();
    this.title = bitmapText(scene, 0, 6, oldTitle).setTint(TITLE);
    this.centerTitle();
    this.container = scene.add
      .container(0, 0, [this.g, this.title])
      .setDepth(REVEAL_DEPTH)
      .setAlpha(0);
    this.draw();
  }

  async open(): Promise<void> {
    if (this.reduced) {
      this.container.setAlpha(1);
      return;
    }
    await tween(this.scene, 600, (t) => this.container.setAlpha(t));
  }

  /** Rings around the nodes BMO is talking about. */
  highlight(ids: readonly string[]): void {
    this.highlighted = new Set(
      ids.map((id) => this.nodes.findIndex((n) => n.id === id)).filter((i) => i >= 0),
    );
    this.draw();
  }

  /** The saved connections appear one by one (about two seconds in all). */
  async connect(onLine?: (i: number) => void): Promise<void> {
    const total = this.links.length;
    if (this.reduced || total === 0) {
      this.shownLinks = total;
      this.draw();
      await wait(this.scene, 400);
      return;
    }
    const each = Math.max(40, Math.min(160, 2200 / total));
    for (let i = 1; i <= total; i++) {
      this.shownLinks = i;
      this.draw();
      onLine?.(i);
      await wait(this.scene, each);
    }
  }

  /** The grid fades; the nodes move from where they are on the map to where they belong. */
  async dissolve(): Promise<void> {
    this.highlighted.clear();
    if (this.reduced) {
      this.gridAlpha = 0;
      this.positions = this.organic.map((p) => ({ ...p }));
      this.draw();
      return;
    }
    await tween(this.scene, 1800, (t) => {
      this.gridAlpha = 1 - t;
      this.positions = this.geo.map((p, i) => {
        const q = this.organic[i] ?? p;
        return { x: p.x + (q.x - p.x) * t, y: p.y + (q.y - p.y) * t };
      });
      this.draw();
    });
  }

  /** "Projeto Cartografia" becomes "Rede de Afetos"; the lines warm up. */
  async rename(newTitle: string): Promise<void> {
    if (!this.reduced) await tween(this.scene, 300, (t) => this.title.setAlpha(1 - t));
    this.title.setText(newTitle).setTint(TITLE_NEW);
    this.centerTitle();
    this.warm = true;
    this.draw();
    if (!this.reduced) await tween(this.scene, 500, (t) => this.title.setAlpha(t));
    else this.title.setAlpha(1);
  }

  async close(): Promise<void> {
    if (!this.reduced) await tween(this.scene, 500, (t) => this.container.setAlpha(1 - t));
    this.container.destroy();
  }

  destroy(): void {
    this.container.destroy();
  }

  private centerTitle(): void {
    this.title.setX(Math.round((REVEAL.w - this.title.width) / 2));
  }

  private draw(): void {
    const g = this.g.clear();
    g.fillStyle(BG, 0.96).fillRect(REVEAL.x, REVEAL.y, REVEAL.w, REVEAL.h);
    g.fillStyle(0x10171a, 1).fillRect(REVEAL.x, REVEAL.h - 2, REVEAL.w, 2);
    if (this.gridAlpha > 0) {
      g.lineStyle(1, GRID, this.gridAlpha);
      for (let x = SHEET_BOX.x; x <= SHEET_BOX.x + SHEET_BOX.w; x += 20) {
        g.lineBetween(x, SHEET_BOX.y, x, SHEET_BOX.y + SHEET_BOX.h);
      }
      for (let y = SHEET_BOX.y; y <= SHEET_BOX.y + SHEET_BOX.h; y += 20) {
        g.lineBetween(SHEET_BOX.x, y, SHEET_BOX.x + SHEET_BOX.w, y);
      }
    }
    for (let i = 0; i < this.shownLinks; i++) {
      const link = this.links[i];
      const a = link && this.positions[link[0]];
      const b = link && this.positions[link[1]];
      if (!a || !b) continue;
      const color = this.authored.has(i) ? LINE_HYPOTHESIS : this.warm ? LINE_WARM : LINE;
      g.lineStyle(this.warm ? 2 : 1, color, this.warm ? 0.9 : 0.8);
      g.lineBetween(a.x, a.y, b.x, b.y);
    }
    this.nodes.forEach((n, i) => {
      const p = this.positions[i];
      if (!p) return;
      if (this.highlighted.has(i)) g.fillStyle(HIGHLIGHT, 0.5).fillCircle(p.x, p.y, 8);
      drawNode(g, p.x, p.y, n.category, false, 0.6);
    });
  }
}

// --- the arena ---------------------------------------------------------------------------

const WARM = 0xffb070;
/** Over the room (0–5), under the Lich and Luís (10+). */
const SHADE_DEPTH = 6;
const NODES_DEPTH = 7;

export class ArenaNetworkView {
  private readonly shade: Phaser.GameObjects.Rectangle;
  private readonly warmLight: Phaser.GameObjects.Rectangle;
  private readonly g: Phaser.GameObjects.Graphics;
  private readonly label: Phaser.GameObjects.BitmapText;
  private readonly rings: { x: number; y: number; t: number; color: number }[] = [];

  constructor(
    scene: Phaser.Scene,
    private readonly reduced: boolean,
    startDark = 0.55,
  ) {
    const { width, height } = scene.scale;
    this.shade = scene.add
      .rectangle(0, 0, width, height, 0x05060a, startDark)
      .setOrigin(0)
      .setDepth(SHADE_DEPTH);
    this.warmLight = scene.add
      .rectangle(0, 0, width, height, WARM, 0)
      .setOrigin(0)
      .setDepth(SHADE_DEPTH);
    this.g = scene.add.graphics().setDepth(NODES_DEPTH);
    this.label = bitmapText(scene, 0, 0)
      .setTint(0xfff2c0)
      .setDepth(UI_DEPTH - 8)
      .setVisible(false);
  }

  /** BMO lights every connection (Phase IV): no shade, the warmest light, thicker lines. */
  bright = false;

  /** A burst of light where a node woke (none with reduced motion). */
  burst(node: ArenaNode): void {
    if (this.reduced) return;
    this.rings.push({ x: node.x, y: node.y, t: 0, color: NODE_COLORS[node.category] });
  }

  render(s: NetworkState, timeMs: number, deltaMs: number, focus: ArenaNode | null): void {
    const w = warmth(s);
    // The room warms as the network wakes: less dark, a little golden.
    this.shade.setFillStyle(0x05060a, this.bright ? 0 : 0.55 * (1 - w) + 0.05);
    this.warmLight.setFillStyle(WARM, this.bright ? 0.22 : 0.14 * w);

    const g = this.g.clear();
    const at = (id: string) => s.nodes.find((n) => n.id === id);
    for (const l of s.links) {
      const st = linkState(s, l);
      const a = at(l.a);
      const b = at(l.b);
      if (st === 'hidden' || !a || !b) continue;
      if (st === 'lit') {
        g.lineStyle(this.bright ? 5 : 3, WARM, this.bright ? 0.5 : 0.35).lineBetween(
          a.x,
          a.y,
          b.x,
          b.y,
        );
        g.lineStyle(1, l.authored ? LINE_HYPOTHESIS : LINE_WARM, 1).lineBetween(a.x, a.y, b.x, b.y);
      } else {
        // Dimmed by the Lich: Luís's own lines fade too, still in their colour.
        if (l.authored) g.lineStyle(1, LINE_HYPOTHESIS, 0.35).lineBetween(a.x, a.y, b.x, b.y);
        else g.lineStyle(1, DIM, 0.7).lineBetween(a.x, a.y, b.x, b.y);
      }
    }
    for (const n of s.nodes) {
      const pulse = this.reduced ? 0.5 : 0.5 + 0.5 * Math.sin(timeMs / 300 + n.x);
      if (n.state === 'awake') {
        g.fillStyle(NODE_COLORS[n.category], 0.25).fillCircle(n.x, n.y, 11);
        drawNode(g, n.x, n.y, n.category, false, 1);
      } else if (n.state === 'dimmed') {
        // Flickers grey: the Lich's doing (the same beat as the early anomalies, anomalies/fx.ts).
        // Steady with reduced motion.
        const on = flickerOn(timeMs, this.reduced);
        g.fillStyle(0x6fdc8c, 0.18).fillCircle(n.x, n.y, 10);
        if (on) drawNodeGrey(g, n.x, n.y);
      } else {
        // Dormant: a soft glow inviting Luís to come closer.
        g.fillStyle(0xfff2c0, 0.12 + 0.18 * pulse).fillCircle(n.x, n.y, 8 + 2 * pulse);
        g.fillStyle(0xfff2c0, 0.8).fillCircle(n.x, n.y, 2);
      }
    }
    for (let i = this.rings.length - 1; i >= 0; i--) {
      const r = this.rings[i];
      if (!r) continue;
      r.t += deltaMs / 600;
      if (r.t >= 1) {
        this.rings.splice(i, 1);
        continue;
      }
      g.lineStyle(2, r.color, 1 - r.t).strokeCircle(r.x, r.y, 6 + 22 * r.t);
    }
    if (focus) {
      this.label.setText(`A: ${focus.title}`).setVisible(true);
      this.label.setPosition(
        Math.round(Math.max(2, Math.min(398 - this.label.width, focus.x - this.label.width / 2))),
        Math.round(focus.y - 22),
      );
    } else {
      this.label.setVisible(false);
    }
  }

  destroy(): void {
    this.shade.destroy();
    this.warmLight.destroy();
    this.g.destroy();
    this.label.destroy();
  }
}

function drawNodeGrey(g: Phaser.GameObjects.Graphics, x: number, y: number): void {
  g.fillStyle(0x10171a, 1).fillCircle(x, y, 7.5);
  g.fillStyle(DIM, 1).fillCircle(x, y, 6);
}
