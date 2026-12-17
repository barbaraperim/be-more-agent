import Phaser from 'phaser';
import { drawNode } from '../cartography/CartographyView';
import { bitmapText, UI_DEPTH } from '../overworld/ui';
import {
  MEANING_OBJECTS,
  MEANING_RECORDS,
  MEANING_STAGES,
  MEANING_TEXT,
  RUNE_ART,
  type AlternativeId,
  type Links,
  type MeaningStage,
  type ObjectId,
  type StageId,
} from './meaning';

/**
 * Drawing for O Significado Perdido (unesp/meaning.ts): the screen where Luís picks an
 * interpretation, the screen where he links objects to records (the Cartografia's nodes and
 * lines), and the room itself (the rune circle, the seal, the book). Buttons only; the scene
 * passes each press and acts on the result. Both screens sit under the dialogue box, so BMO
 * can answer over them.
 */

const DEPTH = UI_DEPTH - 6;
const W = 400;
const H = 240;
const BG = 0x182226;
const TEXT = 0xe0e7df;
const DIM = 0x8fa3a8;
const FOCUS = 0xf2d58a;
const LINE = 0xb5cba5;
const RUNE_DIM = 0x3f6e52;
const RUNE_LIT = 0x8dffae;

function letter(id: AlternativeId): string {
  return id.toUpperCase();
}

// --- the interpretation ------------------------------------------------------------------------

export type QuestionResult =
  { kind: 'none' } | { kind: 'pick'; id: AlternativeId } | { kind: 'cancel' };

/** The inscription and its four interpretations. Up/down move, A picks, B goes back. */
export class QuestionView {
  private objects: Phaser.GameObjects.GameObject[] = [];
  private rows: { marker: Phaser.GameObjects.BitmapText; text: Phaser.GameObjects.BitmapText }[] =
    [];
  private cursor = 0;
  private stage: MeaningStage | null = null;

  constructor(private readonly scene: Phaser.Scene) {}

  get isOpen(): boolean {
    return this.objects.length > 0;
  }

  open(stage: MeaningStage): void {
    this.close();
    this.stage = stage;
    this.cursor = 0;
    const s = this.scene;
    const add = <T extends Phaser.GameObjects.GameObject>(o: T): T => {
      (o as unknown as Phaser.GameObjects.Components.ScrollFactor).setScrollFactor(0);
      (o as unknown as Phaser.GameObjects.Components.Depth).setDepth(DEPTH + 1);
      this.objects.push(o);
      return o;
    };
    const bg = s.add.graphics().setScrollFactor(0).setDepth(DEPTH);
    bg.fillStyle(BG, 0.96).fillRect(0, 0, W, H);
    bg.fillStyle(RUNE_DIM, 1).fillRect(8, 20, W - 16, 1);
    this.objects.push(bg);
    const n = MEANING_STAGES.indexOf(stage) + 1;
    add(bitmapText(s, 12, 6, MEANING_TEXT.question.stage(n, stage.title)).setTint(DIM));
    const question = add(
      bitmapText(s, 12, 26, stage.question.at(-1) ?? '')
        .setMaxWidth(W - 24)
        .setTint(TEXT),
    );
    let y = 26 + question.height + 12;
    this.rows = stage.alternatives.map((alt) => {
      const marker = add(bitmapText(s, 12, y, '').setTint(FOCUS));
      const text = add(bitmapText(s, 34, y, `${letter(alt.id)}. ${alt.text}`).setMaxWidth(W - 46));
      y += text.height + 6;
      return { marker, text };
    });
    add(bitmapText(s, 12, H - 14, MEANING_TEXT.question.hint).setTint(DIM));
    this.refresh();
  }

  press(button: string): QuestionResult {
    const stage = this.stage;
    if (!stage) return { kind: 'cancel' };
    const count = stage.alternatives.length;
    if (button === 'up') this.cursor = (this.cursor + count - 1) % count;
    else if (button === 'down') this.cursor = (this.cursor + 1) % count;
    else if (button === 'a') {
      const alt = stage.alternatives[this.cursor];
      return alt ? { kind: 'pick', id: alt.id } : { kind: 'none' };
    } else if (button === 'b' || button === 'start') return { kind: 'cancel' };
    this.refresh();
    return { kind: 'none' };
  }

  close(): void {
    this.objects.forEach((o) => o.destroy());
    this.objects = [];
    this.rows = [];
  }

  /** The chosen row: a ">" marker and a brighter colour (never colour alone). */
  private refresh(): void {
    this.rows.forEach((row, i) => {
      const on = i === this.cursor;
      row.marker.setText(on ? '>' : '');
      row.text.setTint(on ? FOCUS : TEXT);
    });
  }
}

// --- objects and records -----------------------------------------------------------------------

type Side = 'object' | 'record';

export type LinksResult =
  | { kind: 'none' }
  | { kind: 'close' }
  | { kind: 'link'; object: ObjectId; record: string }
  | { kind: 'taken' };

/** Objects on the left (labels before them), records on the right (labels after). */
const COLUMNS: Readonly<Record<Side, { node: number; label: number }>> = {
  object: { node: 130, label: 116 },
  record: { node: 270, label: 284 },
};
const ROW_Y = [52, 80, 108];
const TEXT_Y = 128;

/**
 * Three objects (left, diamonds) and three records (right, triangles), as nodes on a dark
 * sheet like the Projeto Cartografia. The focused node's text shows below. A picks a node,
 * then A on one across links them (the scene checks); B drops the pick, or closes.
 */
export class LinksView {
  private objects: Phaser.GameObjects.GameObject[] = [];
  private graphics: Phaser.GameObjects.Graphics | null = null;
  private labels: Phaser.GameObjects.BitmapText[] = [];
  private body: Phaser.GameObjects.BitmapText | null = null;
  private status: Phaser.GameObjects.BitmapText | null = null;
  private side: Side = 'object';
  private row = 0;
  private picked: { side: Side; row: number } | null = null;
  private links: Links = {};

  constructor(private readonly scene: Phaser.Scene) {}

  get isOpen(): boolean {
    return this.objects.length > 0;
  }

  open(links: Links): void {
    this.close();
    this.links = links;
    this.side = 'object';
    this.row = 0;
    this.picked = null;
    const s = this.scene;
    const keep = <T extends Phaser.GameObjects.GameObject>(o: T, depth = DEPTH + 1): T => {
      (o as unknown as Phaser.GameObjects.Components.ScrollFactor).setScrollFactor(0);
      (o as unknown as Phaser.GameObjects.Components.Depth).setDepth(depth);
      this.objects.push(o);
      return o;
    };
    const bg = keep(s.add.graphics(), DEPTH);
    bg.fillStyle(BG, 0.96).fillRect(0, 0, W, H);
    // The Cartografia's faint grid.
    bg.fillStyle(0x223036, 1);
    for (let x = 8; x < W; x += 24) bg.fillRect(x, 22, 1, TEXT_Y - 30);
    for (let y = 22; y < TEXT_Y - 8; y += 24) bg.fillRect(8, y, W - 16, 1);
    bg.fillStyle(RUNE_DIM, 1).fillRect(8, TEXT_Y - 6, W - 16, 1);
    keep(bitmapText(s, 12, 6, MEANING_TEXT.links.title).setTint(DIM));
    this.graphics = keep(s.add.graphics());
    this.labels = [
      ...MEANING_OBJECTS.map((o, i) =>
        keep(bitmapText(s, COLUMNS.object.label, (ROW_Y[i] ?? 0) - 6, o.name).setOrigin(1, 0)),
      ),
      ...MEANING_RECORDS.map((r, i) =>
        keep(bitmapText(s, COLUMNS.record.label, (ROW_Y[i] ?? 0) - 6, r.label)),
      ),
    ];
    this.body = keep(bitmapText(s, 12, TEXT_Y, '').setMaxWidth(W - 24));
    this.status = keep(bitmapText(s, 12, H - 14, '').setTint(DIM));
    this.render();
  }

  setLinks(links: Links): void {
    this.links = links;
    this.picked = null;
    this.render();
  }

  close(): void {
    this.objects.forEach((o) => o.destroy());
    this.objects = [];
    this.labels = [];
    this.graphics = null;
    this.body = null;
    this.status = null;
  }

  press(button: string): LinksResult {
    if (button === 'up') this.row = (this.row + 2) % 3;
    else if (button === 'down') this.row = (this.row + 1) % 3;
    else if (button === 'left' || button === 'right')
      this.side = button === 'left' ? 'object' : 'record';
    else if (button === 'b' || button === 'start') {
      if (button === 'b' && this.picked) this.picked = null;
      else return { kind: 'close' };
    } else if (button === 'a') {
      const result = this.choose();
      if (result.kind !== 'none') return result;
    }
    this.render();
    return { kind: 'none' };
  }

  private choose(): LinksResult {
    if (this.isLinked(this.side, this.row)) return { kind: 'taken' };
    const picked = this.picked;
    if (!picked || picked.side === this.side) {
      this.picked = { side: this.side, row: this.row };
      return { kind: 'none' };
    }
    const objectRow = this.side === 'object' ? this.row : picked.row;
    const recordRow = this.side === 'record' ? this.row : picked.row;
    const object = MEANING_OBJECTS[objectRow];
    const record = MEANING_RECORDS[recordRow];
    this.picked = null;
    this.render();
    return object && record
      ? { kind: 'link', object: object.id, record: record.id }
      : { kind: 'none' };
  }

  private isLinked(side: Side, row: number): boolean {
    if (side === 'record') return Boolean(this.links[MEANING_RECORDS[row]?.id ?? '']);
    const id = MEANING_OBJECTS[row]?.id;
    return Object.values(this.links).includes(id as ObjectId);
  }

  private at(side: Side, row: number): { x: number; y: number } {
    return { x: COLUMNS[side].node, y: ROW_Y[row] ?? 0 };
  }

  private render(): void {
    const g = this.graphics;
    if (!g) return;
    g.clear();
    // Lines first, under the nodes.
    for (const [recordId, objectId] of Object.entries(this.links)) {
      const r = MEANING_RECORDS.findIndex((x) => x.id === recordId);
      const o = MEANING_OBJECTS.findIndex((x) => x.id === objectId);
      if (r < 0 || o < 0) continue;
      const a = this.at('object', o);
      const b = this.at('record', r);
      g.lineStyle(2, LINE, 1).lineBetween(a.x + 8, a.y, b.x - 8, b.y);
    }
    for (const side of ['object', 'record'] as const) {
      for (let row = 0; row < 3; row++) {
        const { x, y } = this.at(side, row);
        const focused = side === this.side && row === this.row;
        const picked = this.picked?.side === side && this.picked.row === row;
        if (picked) g.lineStyle(1, FOCUS, 1).strokeCircle(x, y, 13);
        drawNode(g, x, y, side === 'object' ? 'objeto' : 'experiencia', focused);
        if (this.isLinked(side, row)) g.fillStyle(0x10171a, 1).fillCircle(x, y, 1.5);
      }
    }
    const labelIndex = (this.side === 'object' ? 0 : 3) + this.row;
    this.labels.forEach((l, i) => l.setTint(i === labelIndex ? FOCUS : TEXT));
    const focusText =
      this.side === 'object'
        ? `${MEANING_OBJECTS[this.row]?.name ?? ''}: ${MEANING_OBJECTS[this.row]?.physical ?? ''}`
        : `${MEANING_RECORDS[this.row]?.label ?? ''}: ${MEANING_RECORDS[this.row]?.text ?? ''}`;
    this.body?.setText(focusText).setTint(TEXT);
    const picked = this.picked;
    const pickedName =
      picked &&
      (picked.side === 'object'
        ? MEANING_OBJECTS[picked.row]?.name
        : MEANING_RECORDS[picked.row]?.label);
    this.status?.setText(
      pickedName ? MEANING_TEXT.links.chosen(pickedName) : MEANING_TEXT.links.controls,
    );
  }
}

// --- the room: the rune circle, the seal, the book ----------------------------------------------

export interface MeaningRoomLayout {
  /** Centre of the rune circle on the floor (world pixels). */
  circle: { x: number; y: number };
  /** The sealed passage (world pixels, its rectangle). */
  seal: { x: number; y: number; width: number; height: number };
  /** Top of the pedestal where the open book lies (world pixels). */
  book: { x: number; y: number };
  floorDepth: number;
  /** Under the characters (like the gates' bars). */
  sealDepth: number;
  glowDepth: number;
  /** The baked glow texture (UNESP_LIGHT) and its size. */
  light: { key: string; size: number };
}

/** The three runes' places in the circle (a small triangle, like three nodes). */
const RUNE_OFFSETS: readonly { x: number; y: number }[] = [
  { x: 0, y: -8 },
  { x: -10, y: 6 },
  { x: 10, y: 6 },
];
const SEAL_OFFSETS: readonly { x: number; y: number }[] = [
  { x: 0, y: -3 },
  { x: -6, y: 3 },
  { x: 6, y: 3 },
];

/**
 * The gallery's mechanism. Runes on the floor circle and on the seal (dim until their stage is
 * solved, then green with a glow), the book on the pedestal (a line of ink per stage, a glow
 * once the last page is written), the network of light between the runes, and the seal that
 * slides away. With reduced motion everything is shown at once: no particles, no fades.
 */
export class MeaningRoom {
  private runes: Phaser.GameObjects.Image[] = [];
  private sealRunes: Phaser.GameObjects.Image[] = [];
  private glows: (Phaser.GameObjects.Image | null)[] = [null, null, null];
  private lines: Phaser.GameObjects.Graphics | null = null;
  private seal: Phaser.GameObjects.Graphics | null = null;
  private book: Phaser.GameObjects.Graphics | null = null;
  private objects: Phaser.GameObjects.GameObject[] = [];

  constructor(
    private readonly scene: Phaser.Scene,
    private readonly layout: MeaningRoomLayout,
    private readonly reducedMotion: boolean,
  ) {}

  /** Draws the room as saved: lit runes, the book's lines, the network and the seal. */
  create(lit: readonly boolean[], solved: boolean): void {
    const s = this.scene;
    const { circle, floorDepth, glowDepth } = this.layout;
    const ring = s.add.graphics().setDepth(floorDepth);
    ring.lineStyle(1, 0x2f4a36, 1).strokeEllipse(circle.x, circle.y, 34, 26);
    ring.lineStyle(1, 0x24382a, 1).strokeEllipse(circle.x, circle.y, 28, 20);
    this.objects.push(ring);
    this.lines = s.add.graphics().setDepth(glowDepth);
    this.objects.push(this.lines);
    MEANING_STAGES.forEach((stage, i) => {
      const at = RUNE_OFFSETS[i] ?? { x: 0, y: 0 };
      const key = runeTexture(s, stage.id);
      const rune = s.add
        .image(circle.x + at.x, circle.y + at.y, key)
        .setDepth(glowDepth + 1)
        .setTint(RUNE_DIM);
      this.runes.push(rune);
      this.objects.push(rune);
    });
    if (!solved) this.drawSeal();
    this.drawBook(lit.filter(Boolean).length, solved);
    lit.forEach((on, i) => {
      if (on) this.lightRune(i, false);
    });
    if (solved) this.drawNetwork(1);
  }

  destroy(): void {
    this.objects.forEach((o) => o.destroy());
    this.objects = [];
    this.runes = [];
    this.sealRunes = [];
    this.glows = [null, null, null];
  }

  /** A rune lights (on the floor and on the seal), with a few rising specks. */
  lightRune(index: number, animate = true): void {
    const rune = this.runes[index];
    if (!rune) return;
    rune.setTint(RUNE_LIT);
    this.sealRunes[index]?.setTint(RUNE_LIT);
    if (!this.glows[index]) {
      const { light, glowDepth } = this.layout;
      const glow = this.scene.add
        .image(rune.x, rune.y, light.key)
        .setScale(18 / light.size)
        .setTint(RUNE_LIT)
        .setAlpha(0.55)
        .setBlendMode(Phaser.BlendModes.ADD)
        .setDepth(glowDepth);
      this.glows[index] = glow;
      this.objects.push(glow);
    }
    if (animate && !this.reducedMotion) this.specks(rune.x, rune.y);
  }

  /** The book: one line of ink per solved stage; the last page glows once the riddle is solved. */
  drawBook(lines: number, solved: boolean): void {
    this.book?.destroy();
    const { book: at, glowDepth } = this.layout;
    const g = this.scene.add.graphics().setDepth(glowDepth + 1);
    // Cover, two pages and the spine between them.
    g.fillStyle(0x2e2442, 1).fillRect(at.x - 7, at.y - 1, 15, 8);
    g.fillStyle(0xd8ccb0, 1).fillRect(at.x - 6, at.y, 6, 6);
    g.fillStyle(solved ? 0xf3ead2 : 0xe8dfc9, 1).fillRect(at.x + 1, at.y, 6, 6);
    // The left page is written; the last page (right) gets a line per stage solved.
    g.fillStyle(0x8a7a5a, 1);
    for (let k = 0; k < 3; k++) g.fillRect(at.x - 5, at.y + 1 + k * 2, 4, 1);
    g.fillStyle(solved ? 0x2f6b3f : 0x5a4a3a, 1);
    for (let k = 0; k < Math.min(lines, 3); k++) g.fillRect(at.x + 2, at.y + 1 + k * 2, 4, 1);
    this.book = g;
    this.objects.push(g);
  }

  /** The runes join with lines of light, one after another (all at once with reduced motion). */
  async connect(): Promise<void> {
    if (this.reducedMotion) {
      this.drawNetwork(1);
      return;
    }
    await new Promise<void>((resolve) => {
      const state = { t: 0 };
      this.scene.tweens.add({
        targets: state,
        t: 1,
        duration: 1400,
        ease: 'Sine.InOut',
        onUpdate: () => this.drawNetwork(state.t),
        onComplete: () => resolve(),
      });
    });
    this.runes.forEach((r) => this.specks(r.x, r.y));
  }

  /** The seal slides away (fades out); immediate with reduced motion. */
  async openSeal(): Promise<void> {
    const seal = this.seal;
    const parts = [seal, ...this.sealRunes].filter(
      (p): p is Phaser.GameObjects.Graphics | Phaser.GameObjects.Image => p !== null,
    );
    this.seal = null;
    this.sealRunes = [];
    if (this.reducedMotion || !parts.length) {
      parts.forEach((p) => p.destroy());
      return;
    }
    await new Promise<void>((resolve) => {
      this.scene.tweens.add({
        targets: parts,
        alpha: 0,
        y: '-=6',
        duration: 900,
        onComplete: () => {
          parts.forEach((p) => p.destroy());
          resolve();
        },
      });
    });
  }

  /** Lines between the three runes, drawn up to `t` (0–1) of the way round. */
  private drawNetwork(t: number): void {
    const g = this.lines;
    if (!g) return;
    g.clear();
    const pts = this.runes.map((r) => ({ x: r.x, y: r.y }));
    const edges: [number, number][] = [
      [0, 1],
      [1, 2],
      [2, 0],
    ];
    edges.forEach(([i, j], k) => {
      const a = pts[i];
      const b = pts[j];
      if (!a || !b) return;
      const part = Math.max(0, Math.min(1, t * edges.length - k));
      if (part <= 0) return;
      g.lineStyle(1, RUNE_LIT, 0.9).lineBetween(
        a.x,
        a.y,
        a.x + (b.x - a.x) * part,
        a.y + (b.y - a.y) * part,
      );
    });
  }

  private drawSeal(): void {
    const s = this.scene;
    const { seal, glowDepth, sealDepth } = this.layout;
    const g = s.add.graphics().setDepth(sealDepth);
    g.fillStyle(0x1e1f24, 1).fillRect(seal.x, seal.y, seal.width, seal.height);
    g.fillStyle(0x4a4e54, 1).fillRect(seal.x + 1, seal.y + 1, seal.width - 2, seal.height - 2);
    g.fillStyle(0x3a3d42, 1).fillRect(seal.x + 2, seal.y + seal.height - 4, seal.width - 4, 2);
    g.fillStyle(0x2c2e33, 1).fillRect(seal.x + seal.width / 2, seal.y + 1, 1, seal.height - 2);
    this.seal = g;
    this.objects.push(g);
    const cx = seal.x + seal.width / 2;
    const cy = seal.y + seal.height / 2;
    MEANING_STAGES.forEach((stage, i) => {
      const at = SEAL_OFFSETS[i] ?? { x: 0, y: 0 };
      const rune = s.add
        .image(cx + at.x, cy + at.y, runeTexture(s, stage.id))
        .setDepth(glowDepth)
        .setTint(RUNE_DIM);
      this.sealRunes.push(rune);
      this.objects.push(rune);
    });
  }

  /** A handful of green specks rising and fading (only without reduced motion). */
  private specks(x: number, y: number): void {
    for (let k = 0; k < 6; k++) {
      const dot = this.scene.add
        .rectangle(x + (k - 2.5) * 2, y, 1, 1, RUNE_LIT)
        .setDepth(this.layout.glowDepth + 2);
      this.scene.tweens.add({
        targets: dot,
        y: y - 10 - (k % 3) * 4,
        alpha: 0,
        duration: 700 + k * 90,
        onComplete: () => dot.destroy(),
      });
    }
  }
}

/** A 5 × 5 white rune texture (tinted where used), made once. */
function runeTexture(scene: Phaser.Scene, id: StageId): string {
  const key = `meaning-rune-${id}`;
  if (scene.textures.exists(key)) return key;
  const g = scene.make.graphics({}, false);
  g.fillStyle(0xffffff, 1);
  RUNE_ART[id].forEach((row, y) =>
    [...row].forEach((ch, x) => {
      if (ch === '#') g.fillRect(x, y, 1, 1);
    }),
  );
  g.generateTexture(key, 5, 5);
  g.destroy();
  return key;
}
