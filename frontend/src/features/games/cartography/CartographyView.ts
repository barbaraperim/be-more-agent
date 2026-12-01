import Phaser from 'phaser';
import { bitmapText, drawPanel, UI_DEPTH } from '../overworld/ui';
import { PALETTE } from '../overworld/config';
import type { SaveData } from '../state/save';
import {
  CARTOGRAPHY_TEXT,
  CATEGORY_LABELS,
  CONNECTION_LABELS,
  type NodeCategory,
  type NodeDefinition,
  type NodeLink,
} from './content';
import {
  connectionsOf,
  discoveredNodes,
  isNodeViewed,
  isObservationViewed,
  markNodeViewed,
  markObservationViewed,
  neighborInDirection,
  nodeById,
  nodeLabel,
  nodeList,
  nodeTitle,
  projectTitle,
  stage,
  unlockedObservations,
  visibleConnections,
  type Direction,
} from './model';

const DEPTH = UI_DEPTH + 20;
const W = 400;
const H = 240;
/** The visible window onto the sheet (the sheet itself is 480 × 300). */
const VIEW = { x: 4, y: 20, w: 392, h: 172 };
const SHEET = { w: 480, h: 300 };

const BG = 0x222d32;
const GRID = 0x2c393f;
const TEXT = 0xe0e7df;
const DIM = 0x8fa3a8;
const LINE_DASHED = 0x799eaa;
const LINE_SOLID = 0xb5cba5;
const LINE_FOCUS = 0xf2d58a;
const NEW_DOT = 0xd6453a;

/** Node colours by kind (also used by the Lich's Rede de Afetos reveal). */
export const NODE_COLORS: Readonly<Record<NodeCategory, number>> = {
  pessoa: 0x91b6d0,
  gato: 0xb1bd89,
  lugar: 0x9db7b1,
  memoria: 0xd6a69d,
  musica: 0xb9a0cb,
  arte: 0xc9b180,
  objeto: 0xc9b180,
  experiencia: 0xe0b07a,
  atividade: 0xa9c48f,
};

type Mode =
  | { kind: 'graph' }
  | { kind: 'list'; cursor: number }
  | { kind: 'observations'; cursor: number }
  | { kind: 'detail'; id: string; cursor: number; back: 'graph' | 'list' };

/** What `press` asks the scene to do. */
export type CartographyResult = 'open' | 'closed' | { link: NodeLink; focus: string };

interface DetailItem {
  label: string;
  /** Follow a connection to this node... */
  go?: string;
  /** ...or open a memory / Catedex page. */
  link?: NodeLink;
}

/**
 * The Projeto Cartografia screen. A dark "lab sheet" with a faint grid; discovered nodes sit
 * at fixed places (stable layout), connections are dashed (stage 2) or solid (stage 3+).
 * Buttons only: D-pad moves to the neighbour in that direction, A opens a node's page,
 * SELECT cycles sheet → list → BMO's hypotheses, B goes back / closes.
 */
export class CartographyView {
  private objects: Phaser.GameObjects.GameObject[] = [];
  private mode: Mode = { kind: 'graph' };
  private focus: string | null = null;

  constructor(
    private readonly scene: Phaser.Scene,
    private readonly data: () => Readonly<SaveData>,
    private readonly mutate: (change: (d: SaveData) => boolean) => void,
    /** Current main objective, shown at the top of the sheet (null: none). */
    private readonly objective: () => string | null,
  ) {}

  get isOpen(): boolean {
    return this.objects.length > 0;
  }

  /** Opens on the sheet, focused on `focus` (or on its page, with `detail`). */
  open(focus?: string, detail = false): void {
    const nodes = discoveredNodes(this.data());
    this.focus = (focus && nodes.some((n) => n.id === focus) ? focus : nodes[0]?.id) ?? null;
    this.mode = { kind: 'graph' };
    if (detail && this.focus) this.openDetail(this.focus, 'graph');
    this.render();
  }

  close(): void {
    this.objects.forEach((o) => o.destroy());
    this.objects = [];
  }

  press(button: string): CartographyResult {
    const m = this.mode;
    if (m.kind === 'graph') {
      if (button === 'b' || button === 'start') return this.finish();
      if (button === 'select') this.mode = { kind: 'list', cursor: this.listIndex() };
      else if (button === 'a' && this.focus) this.openDetail(this.focus, 'graph');
      else if (isDirection(button) && this.focus) {
        const next = neighborInDirection(discoveredNodes(this.data()), this.focus, button);
        if (next) this.focus = next.id;
      }
    } else if (m.kind === 'list') {
      const list = nodeList(this.data());
      if (button === 'b' || button === 'start') return this.finish();
      if (button === 'select') this.mode = { kind: 'observations', cursor: 0 };
      else if (button === 'up') m.cursor = Math.max(0, m.cursor - 1);
      else if (button === 'down') m.cursor = Math.min(list.length - 1, m.cursor + 1);
      else if (button === 'a') {
        const picked = list[m.cursor];
        if (picked) this.openDetail(picked.id, 'list');
      }
    } else if (m.kind === 'observations') {
      const obs = unlockedObservations(this.data());
      if (button === 'b' || button === 'start') return this.finish();
      if (button === 'select') this.mode = { kind: 'graph' };
      else if (button === 'up') m.cursor = Math.max(0, m.cursor - 1);
      else if (button === 'down') m.cursor = Math.min(Math.max(0, obs.length - 1), m.cursor + 1);
    } else {
      const items = this.detailItems(m.id);
      if (button === 'b' || button === 'start') {
        this.focus = m.id;
        this.mode =
          m.back === 'list' ? { kind: 'list', cursor: this.listIndex() } : { kind: 'graph' };
      } else if (button === 'up') m.cursor = Math.max(0, m.cursor - 1);
      else if (button === 'down') m.cursor = Math.min(Math.max(0, items.length - 1), m.cursor + 1);
      else if (button === 'a') {
        const item = items[m.cursor];
        if (item?.link) return { link: item.link, focus: m.id };
        if (item?.go) this.openDetail(item.go, m.back);
      }
    }
    this.render();
    return 'open';
  }

  private finish(): 'closed' {
    this.close();
    return 'closed';
  }

  private listIndex(): number {
    return Math.max(
      0,
      nodeList(this.data()).findIndex((n) => n.id === this.focus),
    );
  }

  private openDetail(id: string, back: 'graph' | 'list'): void {
    this.focus = id;
    this.mode = { kind: 'detail', id, cursor: 0, back };
    this.mutate((d) => markNodeViewed(d, id));
  }

  // --- drawing ---------------------------------------------------------------------------

  private render(): void {
    this.close();
    const g = this.add(this.scene.add.graphics());
    g.fillStyle(BG, 1).fillRect(0, 0, W, H);
    const d = this.data();
    this.text(6, 4, projectTitle(d).toUpperCase(), TEXT);
    const label = CARTOGRAPHY_TEXT.stageLabels[stage(d)];
    const right = this.text(0, 4, label, DIM);
    right.setX(W - 6 - right.width);

    const m = this.mode;
    if (m.kind === 'graph') this.drawGraph(g);
    else if (m.kind === 'list') this.drawList(m.cursor);
    else if (m.kind === 'observations') this.drawObservations(m.cursor);
    else this.drawDetail(m.id, m.cursor);
  }

  private drawGraph(g: Phaser.GameObjects.Graphics): void {
    const d = this.data();
    const nodes = discoveredNodes(d);
    // The faint lab grid.
    g.fillStyle(GRID, 1);
    for (let x = VIEW.x; x < VIEW.x + VIEW.w; x += 30) g.fillRect(x, VIEW.y, 1, VIEW.h);
    for (let y = VIEW.y; y < VIEW.y + VIEW.h; y += 30) g.fillRect(VIEW.x, y, VIEW.w, 1);

    if (!nodes.length) {
      const t = this.text(W / 2, VIEW.y + VIEW.h / 2, CARTOGRAPHY_TEXT.empty, DIM).setOrigin(0.5);
      t.setMaxWidth(300);
      this.footer(null);
      return;
    }

    const focus = nodeById(this.focus ?? '') ?? nodes[0];
    if (!focus) return;
    // Pan so the focused node is in view, never past the sheet's edges.
    const ox = clamp(focus.at.x - VIEW.w / 2, 0, SHEET.w - VIEW.w) - VIEW.x;
    const oy = clamp(focus.at.y - VIEW.h / 2, 0, SHEET.h - VIEW.h) - VIEW.y;
    const at = (n: NodeDefinition) => ({ x: n.at.x - ox, y: n.at.y - oy });

    const solid = stage(d) >= 3;
    for (const c of visibleConnections(d, nodes)) {
      const a = nodeById(c.a);
      const b = nodeById(c.b);
      if (!a || !b) continue;
      const touches = c.a === focus.id || c.b === focus.id;
      const color = touches ? LINE_FOCUS : solid ? LINE_SOLID : LINE_DASHED;
      drawLine(g, at(a), at(b), color, !solid && !touches);
    }

    for (const n of nodes) {
      const p = at(n);
      if (!inside(p, 8)) continue;
      drawNode(g, p.x, p.y, n.category, n.id === focus.id);
      if (!isNodeViewed(d, n.id)) g.fillStyle(NEW_DOT, 1).fillRect(p.x + 6, p.y - 9, 3, 3);
    }

    // The focused node's name, on a little dark tag that stays inside the window.
    const p = at(focus);
    const name = this.text(0, 0, nodeLabel(d, focus), TEXT);
    const tx = clamp(p.x - name.width / 2, VIEW.x + 2, VIEW.x + VIEW.w - name.width - 2);
    const ty = p.y + 12 + 12 > VIEW.y + VIEW.h ? p.y - 24 : p.y + 12;
    g.fillStyle(0x10171a, 0.85).fillRect(tx - 2, ty - 1, name.width + 4, 12);
    name.setPosition(tx, ty);
    this.footer(focus);
  }

  private footer(focus: NodeDefinition | null): void {
    const d = this.data();
    const g = this.add(this.scene.add.graphics());
    g.fillStyle(0x1a2327, 1).fillRect(0, VIEW.y + VIEW.h + 2, W, H - VIEW.y - VIEW.h - 2);
    const y = VIEW.y + VIEW.h + 5;
    const objective = this.objective();
    if (focus) {
      const links = connectionsOf(d, focus.id).length;
      this.text(6, y, ellipsis(nodeTitle(focus), 64), TEXT);
      this.text(
        6,
        y + 13,
        `${CATEGORY_LABELS[focus.category]} · ${links} ${links === 1 ? 'conexão' : 'conexões'}`,
        DIM,
      );
    } else if (objective) {
      this.text(6, y, `${CARTOGRAPHY_TEXT.mission}: ${objective}`, DIM).setMaxWidth(W - 12);
    }
    this.text(6, H - 13, CARTOGRAPHY_TEXT.hintGraph, DIM);
  }

  private drawList(cursor: number): void {
    const d = this.data();
    const list = nodeList(d);
    const rows = 13;
    const start = clamp(cursor - Math.floor(rows / 2), 0, Math.max(0, list.length - rows));
    list.slice(start, start + rows).forEach((n, i) => {
      const y = VIEW.y + 2 + i * 13;
      const selected = start + i === cursor;
      const g = this.add(this.scene.add.graphics());
      if (selected) g.fillStyle(0x34454c, 1).fillRect(4, y - 1, W - 8, 13);
      drawNode(g, 14, y + 5, n.category, false, 0.6);
      if (!isNodeViewed(d, n.id)) g.fillStyle(NEW_DOT, 1).fillRect(20, y, 3, 3);
      this.text(26, y, ellipsis(nodeTitle(n), 40), selected ? LINE_FOCUS : TEXT);
      const cat = this.text(0, y, CATEGORY_LABELS[n.category], DIM);
      cat.setX(W - 8 - cat.width);
    });
    if (!list.length) this.text(8, VIEW.y + 4, CARTOGRAPHY_TEXT.empty, DIM).setMaxWidth(W - 16);
    this.text(6, H - 13, CARTOGRAPHY_TEXT.hintList, DIM);
  }

  private drawObservations(cursor: number): void {
    const obs = unlockedObservations(this.data());
    this.text(6, VIEW.y, CARTOGRAPHY_TEXT.observationsTitle, LINE_FOCUS);
    const o = obs[clamp(cursor, 0, obs.length - 1)];
    if (!o) {
      this.text(8, VIEW.y + 18, CARTOGRAPHY_TEXT.observationsEmpty, DIM).setMaxWidth(W - 16);
    } else {
      if (!isObservationViewed(this.data(), o.id)) {
        // Rendering after the mutation: the "new" mark disappears on the next draw.
        this.mutate((d) => markObservationViewed(d, o.id));
      }
      const page = this.text(10, VIEW.y + 20, o.lines.join('\n'), TEXT).setMaxWidth(W - 20);
      page.setLineSpacing(2);
      this.text(6, H - 28, `${cursor + 1}/${obs.length}  (cima/baixo)`, DIM);
    }
    this.text(6, H - 13, CARTOGRAPHY_TEXT.hintObservations, DIM);
  }

  private detailItems(id: string): DetailItem[] {
    const node = nodeById(id);
    if (!node) return [];
    const items: DetailItem[] = [];
    if (node.link) {
      items.push({
        label:
          node.link.kind === 'memory' ? CARTOGRAPHY_TEXT.openMemory : CARTOGRAPHY_TEXT.openCatedex,
        link: node.link,
      });
    }
    for (const { connection, other } of connectionsOf(this.data(), id)) {
      items.push({
        label: `${CONNECTION_LABELS[connection.label]}: ${nodeTitle(other)}`,
        go: other.id,
      });
    }
    return items;
  }

  private drawDetail(id: string, cursor: number): void {
    const node = nodeById(id);
    if (!node) return;
    const g = this.add(this.scene.add.graphics());
    drawPanel(g, 4, 18, W - 8, H - 34);
    const ink = PALETTE.ink;
    const title = this.text(12, 24, nodeTitle(node), ink).setMaxWidth(W - 60);
    const cat = this.text(0, 24, CATEGORY_LABELS[node.category], PALETTE.muted);
    cat.setX(W - 12 - cat.width);
    let y = 24 + title.height + 4;
    const desc = this.text(12, y, node.description, ink).setMaxWidth(W - 24);
    y += desc.height + 6;
    const note = this.text(
      12,
      y,
      `${CARTOGRAPHY_TEXT.bmoNote}: ${node.bmo.join(' ')}`,
      PALETTE.muted,
    );
    note.setMaxWidth(W - 24);
    y += note.height + 8;

    const items = this.detailItems(id);
    if (!items.length) {
      this.text(12, y, CARTOGRAPHY_TEXT.noConnections, PALETTE.muted);
    } else {
      const rows = Math.max(1, Math.floor((H - 26 - y) / 12));
      const start = clamp(cursor - Math.floor(rows / 2), 0, Math.max(0, items.length - rows));
      items.slice(start, start + rows).forEach((item, i) => {
        const selected = start + i === cursor;
        const row = y + i * 12;
        if (selected) g.fillStyle(PALETTE.paperShade, 1).fillRect(8, row - 1, W - 16, 12);
        this.text(
          14,
          row,
          `${selected ? '> ' : '  '}${ellipsis(item.label, 56)}`,
          selected ? PALETTE.accent : ink,
        );
      });
    }
    this.text(6, H - 13, CARTOGRAPHY_TEXT.hintDetail, DIM);
  }

  // --- helpers ---------------------------------------------------------------------------

  private add<T extends Phaser.GameObjects.GameObject>(o: T): T {
    (o as unknown as Phaser.GameObjects.Components.ScrollFactor).setScrollFactor?.(0);
    (o as unknown as Phaser.GameObjects.Components.Depth).setDepth?.(DEPTH);
    this.objects.push(o);
    return o;
  }

  private text(x: number, y: number, s: string, tint: number): Phaser.GameObjects.BitmapText {
    return this.add(bitmapText(this.scene, Math.round(x), Math.round(y), s).setTint(tint));
  }
}

function isDirection(b: string): b is Direction {
  return b === 'up' || b === 'down' || b === 'left' || b === 'right';
}

function clamp(v: number, min: number, max: number): number {
  return Math.min(Math.max(v, min), Math.max(min, max));
}

function inside(p: { x: number; y: number }, margin = 0): boolean {
  return (
    p.x >= VIEW.x - margin &&
    p.x <= VIEW.x + VIEW.w + margin &&
    p.y >= VIEW.y - margin &&
    p.y <= VIEW.y + VIEW.h + margin
  );
}

function ellipsis(s: string, max: number): string {
  return s.length > max ? `${s.slice(0, max - 1)}…` : s;
}

/** A node's shape says its kind: circle (people, cats, music), square (places), diamond
 * (memories, art, objects), triangle (experiences, activities). */
export function drawNode(
  g: Phaser.GameObjects.Graphics,
  x: number,
  y: number,
  category: NodeCategory,
  focused: boolean,
  scale = 1,
): void {
  const r = (focused ? 8 : 6) * scale;
  const color = NODE_COLORS[category];
  if (focused) g.fillStyle(LINE_FOCUS, 1).fillCircle(x, y, r + 3);
  g.fillStyle(0x10171a, 1).fillCircle(x, y, r + 1.5);
  g.fillStyle(color, 1);
  if (category === 'lugar') g.fillRect(x - r, y - r, r * 2, r * 2);
  else if (category === 'memoria' || category === 'arte' || category === 'objeto') {
    g.fillTriangle(x, y - r - 1, x + r + 1, y, x, y + r + 1);
    g.fillTriangle(x, y - r - 1, x - r - 1, y, x, y + r + 1);
  } else if (category === 'experiencia' || category === 'atividade') {
    g.fillTriangle(x, y - r - 1, x + r + 1, y + r, x - r - 1, y + r);
  } else {
    g.fillCircle(x, y, r);
    if (category === 'gato') {
      g.fillTriangle(x - r, y - r + 2, x - r + 3, y - r - 3, x - 1, y - r + 1);
      g.fillTriangle(x + r, y - r + 2, x + r - 3, y - r - 3, x + 1, y - r + 1);
    }
  }
}

/** A line clipped to the window; dashed lines are drawn as short segments. */
function drawLine(
  g: Phaser.GameObjects.Graphics,
  a: { x: number; y: number },
  b: { x: number; y: number },
  color: number,
  dashed: boolean,
): void {
  const clipped = clip(a, b);
  if (!clipped) return;
  const [p, q] = clipped;
  g.lineStyle(1, color, 1);
  if (!dashed) {
    g.lineBetween(p.x, p.y, q.x, q.y);
    return;
  }
  const len = Math.hypot(q.x - p.x, q.y - p.y);
  const ux = (q.x - p.x) / len;
  const uy = (q.y - p.y) / len;
  for (let s = 0; s < len; s += 8) {
    const e = Math.min(len, s + 4);
    g.lineBetween(p.x + ux * s, p.y + uy * s, p.x + ux * e, p.y + uy * e);
  }
}

/** Liang–Barsky clipping to the sheet window. */
function clip(
  a: { x: number; y: number },
  b: { x: number; y: number },
): [{ x: number; y: number }, { x: number; y: number }] | null {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  let t0 = 0;
  let t1 = 1;
  const edges: [number, number][] = [
    [-dx, a.x - VIEW.x],
    [dx, VIEW.x + VIEW.w - a.x],
    [-dy, a.y - VIEW.y],
    [dy, VIEW.y + VIEW.h - a.y],
  ];
  for (const [p, q] of edges) {
    if (p === 0) {
      if (q < 0) return null;
      continue;
    }
    const t = q / p;
    if (p < 0) t0 = Math.max(t0, t);
    else t1 = Math.min(t1, t);
    if (t0 > t1) return null;
  }
  return [
    { x: a.x + t0 * dx, y: a.y + t0 * dy },
    { x: a.x + t1 * dx, y: a.y + t1 * dy },
  ];
}
