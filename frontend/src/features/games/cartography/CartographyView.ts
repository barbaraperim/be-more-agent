import Phaser from 'phaser';
import { bitmapText, drawPanel, UI_DEPTH } from '../overworld/ui';
import { PALETTE } from '../overworld/config';
import { ANOMALY_GREEN, flickerOn, fragments } from '../anomalies/fx';
import type { SaveData } from '../state/save';
import {
  CARTOGRAPHY_TEXT,
  CATEGORY_LABELS,
  CONNECTION_LABELS,
  type NodeCategory,
  type NodeDefinition,
  type NodeLink,
} from './content';
import { HYPOTHESIS_TEXT } from './hypothesisContent';
import {
  authoredConnections,
  authoredOf,
  canConnect,
  canDrawFreely,
  interpretation,
} from './hypotheses';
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
/** Dialogue and menus shown over the sheet (BMO's readings, the hypothesis menus). */
export const CARTOGRAPHY_OVERLAY_DEPTH = DEPTH + 10;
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
/** Luís's own connections (also used by the Lich's arena and reveal: the same language). */
export const LINE_HYPOTHESIS = 0xe79bb0;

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

/** Picking two records to connect (a hypothesis, or free drawing from a record's page). */
interface PickState {
  /** The nodes Luís may pick (null: every discovered one). */
  candidates: string[] | null;
  first: string | null;
  second: string | null;
  /** Shown at the top right ("Hipótese I") and in the footer (the question). */
  label: string;
  question: string;
  /** Free drawing: B with nothing picked goes back to this record's page. */
  from: string | null;
  back: 'graph' | 'list';
  /** A line just drawn: what it touches stays lit until the next press. */
  bridge: [string, string] | null;
  /** A short note in the footer ("Essa hipótese já está na Cartografia."). */
  message: string | null;
}

type Mode =
  | { kind: 'graph' }
  | { kind: 'list'; cursor: number }
  | { kind: 'observations'; cursor: number }
  | { kind: 'detail'; id: string; cursor: number; back: 'graph' | 'list' }
  | { kind: 'pick'; pick: PickState }
  | { kind: 'authored'; a: string; b: string; from: string; back: 'graph' | 'list' };

/** What `press` asks the scene to do. */
export type CartographyResult =
  | 'open'
  | 'closed'
  | { link: NodeLink; focus: string }
  /** Luís confirmed a new connection: the scene saves it and BMO reads it. */
  | { connect: [string, string] }
  /** B with nothing picked, during a hypothesis (it stays waiting). */
  | 'pickCancelled'
  /** "Apagar esta hipótese" (the scene asks first). */
  | { remove: [string, string] };

interface DetailItem {
  label: string;
  /** Follow a connection to this node... */
  go?: string;
  /** ...or open a memory / Catedex page... */
  link?: NodeLink;
  /** ...or one of Luís's connections (its page)... */
  authored?: string;
  /** ...or start drawing a connection from this record. */
  draw?: true;
}

/**
 * The Projeto Cartografia screen. A dark "lab sheet" with a faint grid; discovered nodes sit
 * at fixed places (stable layout), connections are dashed (stage 2) or solid (stage 3+), and
 * Luís's own connections (Hipóteses Cartográficas) are pink.
 * Buttons only: D-pad moves to the neighbour in that direction, A opens a node's page,
 * SELECT cycles sheet → list → BMO's hypotheses, B goes back / closes.
 *
 * Picking (`startPick`): the other records dim, the ones Luís may pick pulse softly (steady
 * with reduced motion); A picks a first one, then a second (a dashed line follows the cursor),
 * A again confirms; B undoes the last pick, then leaves.
 */
export class CartographyView {
  private objects: Phaser.GameObjects.GameObject[] = [];
  private mode: Mode = { kind: 'graph' };
  private focus: string | null = null;
  private pulse: Phaser.Tweens.Tween | null = null;
  /** The sheet's pan, from the last draw (the connection animation uses it). */
  private offset = { x: 0, y: 0 };

  constructor(
    private readonly scene: Phaser.Scene,
    private readonly data: () => Readonly<SaveData>,
    private readonly mutate: (change: (d: SaveData) => boolean) => void,
    /** Current main objective, shown at the top of the sheet (null: none). */
    private readonly objective: () => string | null,
    private readonly reducedMotion: () => boolean = () => false,
  ) {}

  get isOpen(): boolean {
    return this.objects.length > 0;
  }

  get isPicking(): boolean {
    return this.mode.kind === 'pick';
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
    this.pulse?.remove();
    this.pulse = null;
    this.objects.forEach((o) => o.destroy());
    this.objects = [];
  }

  /** Starts picking two records (a hypothesis: `candidates`; free drawing: `from`). */
  startPick(options: {
    candidates: string[] | null;
    label: string;
    question: string;
    first?: string;
    from?: string;
  }): void {
    const back = this.mode.kind === 'detail' ? this.mode.back : 'graph';
    const pick: PickState = {
      candidates: options.candidates,
      first: options.first ?? null,
      second: null,
      label: options.label,
      question: options.question,
      from: options.from ?? null,
      back,
      bridge: null,
      message: null,
    };
    this.mode = { kind: 'pick', pick };
    const nodes = this.pickable(pick);
    const keep = this.focus && nodes.some((n) => n.id === this.focus) && !options.first;
    if (!keep) {
      this.focus = nodes.find((n) => n.id !== pick.first)?.id ?? nodes[0]?.id ?? this.focus;
    }
    this.render();
  }

  /** Back to the sheet (or to the record it started from), focused on `focus`. */
  endPick(focus?: string): void {
    const m = this.mode;
    if (m.kind === 'pick' && m.pick.from) {
      this.openDetail(m.pick.from, m.pick.back);
    } else {
      if (focus) this.focus = focus;
      this.mode = { kind: 'graph' };
    }
    this.render();
  }

  /** After the scene removed one of Luís's connections: back to the record's page. */
  afterRemove(): void {
    const m = this.mode;
    if (m.kind === 'authored') this.openDetail(m.from, m.back);
    this.render();
  }

  /**
   * The line just confirmed turns from dashed to solid (instantly with reduced motion), then
   * what it touches stays lit: two parts of the sheet now meet there.
   */
  async showConnection(a: string, b: string): Promise<void> {
    const m = this.mode;
    if (m.kind === 'pick') {
      m.pick.first = null;
      m.pick.second = null;
      m.pick.bridge = [a, b];
      m.pick.message = null;
    }
    this.render();
    const na = nodeById(a);
    const nb = nodeById(b);
    if (!na || !nb || this.reducedMotion()) return;
    const g = this.add(this.scene.add.graphics());
    const p = { x: na.at.x - this.offset.x, y: na.at.y - this.offset.y };
    const q = { x: nb.at.x - this.offset.x, y: nb.at.y - this.offset.y };
    await new Promise<void>((resolve) => {
      this.scene.tweens.addCounter({
        from: 0,
        to: 1,
        duration: 700,
        ease: 'Sine.easeInOut',
        onUpdate: (tw) => {
          if (!g.scene) return; // closed meanwhile (the scene shut down)
          const t = tw.getValue() ?? 1;
          g.clear();
          // The dashed hypothesis underneath, the permanent line growing over it.
          drawLine(g, p, q, LINE_HYPOTHESIS, true);
          drawLine(
            g,
            p,
            { x: p.x + (q.x - p.x) * t, y: p.y + (q.y - p.y) * t },
            LINE_FOCUS,
            false,
            2,
          );
        },
        onComplete: () => resolve(),
      });
    });
    g.destroy();
    this.objects = this.objects.filter((o) => o !== g);
    this.render();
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
    } else if (m.kind === 'pick') {
      const result = this.pressPick(m.pick, button);
      if (result !== 'open') return result;
    } else if (m.kind === 'authored') {
      if (button === 'b' || button === 'start') this.openDetail(m.from, m.back);
      else if (button === 'a') return { remove: [m.a, m.b] };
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
        else if (item?.authored) {
          this.mode = { kind: 'authored', a: m.id, b: item.authored, from: m.id, back: m.back };
        } else if (item?.draw) {
          this.startPick({
            candidates: null,
            label: HYPOTHESIS_TEXT.authored,
            question: HYPOTHESIS_TEXT.freeQuestion,
            first: m.id,
            from: m.id,
          });
          return 'open';
        }
      }
    }
    this.render();
    return 'open';
  }

  /** A picks, B undoes the last pick (then leaves), the D-pad moves among the pickable. */
  private pressPick(p: PickState, button: string): CartographyResult {
    p.bridge = null;
    p.message = null;
    if (button === 'b' || button === 'start') {
      if (p.second) p.second = null;
      else if (p.first && !p.from) p.first = null;
      else if (p.from) {
        this.openDetail(p.from, p.back);
      } else return 'pickCancelled';
      return 'open';
    }
    if (isDirection(button) && this.focus) {
      const next = neighborInDirection(this.pickable(p), this.focus, button);
      if (next) {
        this.focus = next.id;
        p.second = null;
      }
      return 'open';
    }
    if (button !== 'a' || !this.focus) return 'open';
    if (p.first && p.second) return { connect: [p.first, p.second] };
    if (!p.first) {
      p.first = this.focus;
      return 'open';
    }
    if (this.focus === p.first) {
      // A on the first pick again: let go of it (free drawing keeps its record).
      if (!p.from) p.first = null;
      return 'open';
    }
    const check = canConnect(this.data(), p.first, this.focus);
    if (check === 'ok') p.second = this.focus;
    else if (check === 'duplicate') p.message = HYPOTHESIS_TEXT.duplicate;
    return 'open';
  }

  private pickable(p: PickState): NodeDefinition[] {
    const nodes = discoveredNodes(this.data());
    return p.candidates ? nodes.filter((n) => p.candidates?.includes(n.id)) : nodes;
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

  /**
   * Anomalias Cartográficas (anomalies/): for `ms`, the middle of these lines goes missing,
   * blinking like a node the Lich dims (steady with reduced motion), with a few green
   * fragments where it broke. The nodes stay. Presentation only: nothing in the save changes,
   * and the sheet is drawn again, whole, at the end. `dashed`: the lines blink as dashes.
   */
  async interfere(
    pairs: readonly (readonly [string, string])[],
    options: { ms: number; intensity: number; dashed?: boolean },
  ): Promise<void> {
    const first = pairs[0];
    if (!first || !this.isOpen) return;
    if (this.mode.kind === 'graph') {
      this.focus = first[0];
      this.render();
    }
    const reduced = this.reducedMotion();
    const segments = pairs.flatMap(([a, b]) => {
      const na = nodeById(a);
      const nb = nodeById(b);
      if (!na || !nb) return [];
      const p = { x: na.at.x - this.offset.x, y: na.at.y - this.offset.y };
      const q = { x: nb.at.x - this.offset.x, y: nb.at.y - this.offset.y };
      return [{ p, q }];
    });
    const g = this.add(this.scene.add.graphics());
    g.setDepth(DEPTH + 1);
    for (const { p, q } of segments) {
      const mid = { x: (p.x + q.x) / 2, y: (p.y + q.y) / 2 };
      if (inside(mid)) {
        fragments(this.scene, mid.x, mid.y, {
          intensity: options.intensity,
          reduced,
          spread: 14,
          depth: DEPTH + 2,
        });
      }
    }
    const start = this.scene.time.now;
    await new Promise<void>((resolve) => {
      const tick = () => {
        if (!g.scene) return resolve(); // closed meanwhile
        const t = this.scene.time.now - start;
        g.clear();
        if (t >= options.ms) return resolve();
        if (flickerOn(t, reduced)) {
          for (const { p, q } of segments) {
            // The middle 40% of the line, painted over with the sheet's own background.
            const a = { x: p.x + (q.x - p.x) * 0.3, y: p.y + (q.y - p.y) * 0.3 };
            const b = { x: p.x + (q.x - p.x) * 0.7, y: p.y + (q.y - p.y) * 0.7 };
            drawLine(g, a, b, BG, false, 4);
            if (options.dashed) drawLine(g, a, b, ANOMALY_GREEN, true, 1, 0.6);
            else {
              g.fillStyle(ANOMALY_GREEN, 0.7);
              if (inside(a)) g.fillRect(Math.round(a.x) - 1, Math.round(a.y) - 1, 2, 2);
              if (inside(b)) g.fillRect(Math.round(b.x) - 1, Math.round(b.y) - 1, 2, 2);
            }
          }
        }
        this.scene.time.delayedCall(30, tick);
      };
      tick();
    });
    g.destroy();
    this.objects = this.objects.filter((o) => o !== g);
    if (this.isOpen) this.render();
  }

  private render(): void {
    this.close();
    const g = this.add(this.scene.add.graphics());
    g.fillStyle(BG, 1).fillRect(0, 0, W, H);
    const d = this.data();
    this.text(6, 4, projectTitle(d).toUpperCase(), TEXT);
    const m = this.mode;
    const label = m.kind === 'pick' ? m.pick.label : CARTOGRAPHY_TEXT.stageLabels[stage(d)];
    const right = this.text(0, 4, label, m.kind === 'pick' ? LINE_HYPOTHESIS : DIM);
    right.setX(W - 6 - right.width);

    if (m.kind === 'graph') this.drawGraph(g, null);
    else if (m.kind === 'pick') this.drawGraph(g, m.pick);
    else if (m.kind === 'list') this.drawList(m.cursor);
    else if (m.kind === 'observations') this.drawObservations(m.cursor);
    else if (m.kind === 'authored') this.drawAuthored(m.a, m.b);
    else this.drawDetail(m.id, m.cursor);
  }

  private drawGraph(g: Phaser.GameObjects.Graphics, pick: PickState | null): void {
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
    this.offset = { x: ox, y: oy };
    const at = (n: NodeDefinition) => ({ x: n.at.x - ox, y: n.at.y - oy });
    const pickable = pick ? new Set(this.pickable(pick).map((n) => n.id)) : null;
    const bridge = new Set(pick?.bridge ?? []);

    const solid = stage(d) >= 3;
    for (const c of visibleConnections(d, nodes)) {
      const a = nodeById(c.a);
      const b = nodeById(c.b);
      if (!a || !b) continue;
      const touches = pick
        ? bridge.has(c.a) || bridge.has(c.b)
        : c.a === focus.id || c.b === focus.id;
      const color = touches ? LINE_FOCUS : solid ? LINE_SOLID : LINE_DASHED;
      drawLine(g, at(a), at(b), color, !solid && !touches, 1, pick && !touches ? 0.45 : 1);
    }
    // Luís's own lines, always solid: they were drawn on purpose.
    for (const c of authoredConnections(d)) {
      const a = nodeById(c.a);
      const b = nodeById(c.b);
      if (!a || !b) continue;
      const touches = pick
        ? bridge.has(c.a) || bridge.has(c.b)
        : c.a === focus.id || c.b === focus.id;
      drawLine(g, at(a), at(b), touches ? LINE_FOCUS : LINE_HYPOTHESIS, false, touches ? 2 : 1);
    }
    // The hypothesis being drawn: a dashed line from the first pick to the cursor.
    if (pick?.first) {
      const a = nodeById(pick.first);
      const b = nodeById(pick.second ?? focus.id);
      if (a && b && a.id !== b.id) drawLine(g, at(a), at(b), LINE_HYPOTHESIS, true, 2);
    }

    // Only a hypothesis rings its few records; free drawing (every record) stays calm.
    const rings = pick?.candidates ? this.add(this.scene.add.graphics()) : null;
    for (const n of nodes) {
      const p = at(n);
      if (!inside(p, 8)) continue;
      const dim = pickable !== null && !pickable.has(n.id) && !bridge.has(n.id);
      drawNode(g, p.x, p.y, n.category, n.id === focus.id, 1, dim);
      if (!dim && !isNodeViewed(d, n.id)) g.fillStyle(NEW_DOT, 1).fillRect(p.x + 6, p.y - 9, 3, 3);
      if (!pick) continue;
      if (n.id === pick.first) g.lineStyle(2, LINE_FOCUS, 1).strokeCircle(p.x, p.y, 12);
      else if (n.id === pick.second) g.lineStyle(2, LINE_HYPOTHESIS, 1).strokeCircle(p.x, p.y, 12);
      else if (pickable?.has(n.id))
        rings?.lineStyle(1, LINE_HYPOTHESIS, 1).strokeCircle(p.x, p.y, 11);
    }
    if (rings) {
      if (this.reducedMotion()) rings.setAlpha(0.8);
      else {
        rings.setAlpha(0.35);
        this.pulse = this.scene.tweens.add({
          targets: rings,
          alpha: 1,
          duration: 700,
          yoyo: true,
          repeat: -1,
          ease: 'Sine.easeInOut',
        });
      }
    }

    // The focused node's name, on a little dark tag that stays inside the window.
    const p = at(focus);
    const name = this.text(0, 0, nodeLabel(d, focus), TEXT);
    const tx = clamp(p.x - name.width / 2, VIEW.x + 2, VIEW.x + VIEW.w - name.width - 2);
    const ty = p.y + 12 + 12 > VIEW.y + VIEW.h ? p.y - 24 : p.y + 12;
    g.fillStyle(0x10171a, 0.85).fillRect(tx - 2, ty - 1, name.width + 4, 12);
    name.setPosition(tx, ty);
    if (pick) this.pickFooter(pick, focus);
    else this.footer(focus);
  }

  private footer(focus: NodeDefinition | null): void {
    const d = this.data();
    const g = this.add(this.scene.add.graphics());
    g.fillStyle(0x1a2327, 1).fillRect(0, VIEW.y + VIEW.h + 2, W, H - VIEW.y - VIEW.h - 2);
    const y = VIEW.y + VIEW.h + 5;
    const objective = this.objective();
    if (focus) {
      const links = connectionsOf(d, focus.id).length + authoredOf(d, focus.id).length;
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

  /** While picking: the question, what is picked so far, and what A and B do now. */
  private pickFooter(p: PickState, focus: NodeDefinition): void {
    const d = this.data();
    const g = this.add(this.scene.add.graphics());
    g.fillStyle(0x1a2327, 1).fillRect(0, VIEW.y + VIEW.h + 2, W, H - VIEW.y - VIEW.h - 2);
    const y = VIEW.y + VIEW.h + 5;
    this.text(6, y, ellipsis(p.question, 64), LINE_HYPOTHESIS);
    const first = p.first ? nodeById(p.first) : undefined;
    const other = nodeById(p.second ?? focus.id);
    const names =
      first && other && first.id !== other.id
        ? HYPOTHESIS_TEXT.pair(nodeLabel(d, first), nodeLabel(d, other))
        : nodeLabel(d, focus);
    this.text(6, y + 13, ellipsis(p.message ?? names, 64), p.message ? NEW_DOT : TEXT);
    const hint = p.second
      ? HYPOTHESIS_TEXT.hintConfirm
      : p.first
        ? HYPOTHESIS_TEXT.hintPickSecond
        : HYPOTHESIS_TEXT.hintPickFirst;
    this.text(6, H - 13, hint, DIM);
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
    const d = this.data();
    const items: DetailItem[] = [];
    if (node.link) {
      items.push({
        label:
          node.link.kind === 'memory' ? CARTOGRAPHY_TEXT.openMemory : CARTOGRAPHY_TEXT.openCatedex,
        link: node.link,
      });
    }
    if (canDrawFreely(d)) items.push({ label: HYPOTHESIS_TEXT.draw, draw: true });
    for (const { other } of authoredOf(d, id)) {
      const o = nodeById(other);
      if (o) items.push({ label: `${HYPOTHESIS_TEXT.authored}: ${nodeTitle(o)}`, authored: other });
    }
    for (const { connection, other } of connectionsOf(d, id)) {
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

  /** One of Luís's connections: the pair and BMO's reading of it, as it was registered. */
  private drawAuthored(a: string, b: string): void {
    const na = nodeById(a);
    const nb = nodeById(b);
    if (!na || !nb) return;
    const g = this.add(this.scene.add.graphics());
    drawPanel(g, 4, 18, W - 8, H - 34);
    const ink = PALETTE.ink;
    this.text(12, 24, HYPOTHESIS_TEXT.authored, PALETTE.accent);
    // The two records, joined by Luís's line.
    const y = 44;
    drawNode(g, 20, y + 5, na.category, false, 0.7);
    const left = this.text(30, y, ellipsis(nodeTitle(na), 24), ink);
    const lx = 30 + left.width + 8;
    g.lineStyle(2, LINE_HYPOTHESIS, 1).lineBetween(lx, y + 5, lx + 24, y + 5);
    drawNode(g, lx + 34, y + 5, nb.category, false, 0.7);
    this.text(lx + 44, y, ellipsis(nodeTitle(nb), 24), ink);
    const quote = this.text(12, y + 22, `"${interpretation(a, b).join(' ')}"`, PALETTE.muted);
    quote.setMaxWidth(W - 24);
    const row = H - 34;
    g.fillStyle(PALETTE.paperShade, 1).fillRect(8, row - 1, W - 16, 12);
    this.text(14, row, `> ${HYPOTHESIS_TEXT.remove}`, PALETTE.accent);
    this.text(6, H - 13, HYPOTHESIS_TEXT.hintDetail, DIM);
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
 * (memories, art, objects), triangle (experiences, activities). Dimmed: out of the question
 * being asked (a hypothesis). */
export function drawNode(
  g: Phaser.GameObjects.Graphics,
  x: number,
  y: number,
  category: NodeCategory,
  focused: boolean,
  scale = 1,
  dimmed = false,
): void {
  const r = (focused ? 8 : 6) * scale;
  const color = NODE_COLORS[category];
  const alpha = dimmed ? 0.3 : 1;
  if (focused) g.fillStyle(LINE_FOCUS, 1).fillCircle(x, y, r + 3);
  g.fillStyle(0x10171a, 1).fillCircle(x, y, r + 1.5);
  g.fillStyle(color, alpha);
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
  width = 1,
  alpha = 1,
): void {
  const clipped = clip(a, b);
  if (!clipped) return;
  const [p, q] = clipped;
  g.lineStyle(width, color, alpha);
  if (!dashed) {
    g.lineBetween(p.x, p.y, q.x, q.y);
    return;
  }
  const len = Math.hypot(q.x - p.x, q.y - p.y);
  if (len < 0.5) return;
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
