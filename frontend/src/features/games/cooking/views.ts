import Phaser from 'phaser';
import { bitmapText } from '../overworld/ui';
import { boardFrameName, type CookingArt } from './assets';
import {
  AddIngredients,
  Assemble,
  Cut,
  DONE_ITEM,
  Flip,
  HeatControl,
  KNOB_NAMES,
  Mash,
  Mix,
  Plate,
  Pour,
  Season,
  SelectIngredients,
  Squeeze,
  type CookingTechnique,
  type TechniqueEvent,
} from './techniques';
import type { CutPattern, TechniqueId } from './types';

/**
 * Phaser views of the techniques: they only DRAW a technique's public state (no rules here)
 * in the main area of the counter (y ≈ 44–206 of the 400x240 screen). Large sprites at
 * integer scales, a few graphics, short tweens; no particles, shaders or per-pixel work.
 * Feedback never relies on colour alone: every gauge also has a word or a mark.
 */

export const AREA = { top: 44, bottom: 206, cx: 200 } as const;
const DEPTH = 10;
const INK = 0x3a2418;
const CREAM = 0xf3e6cc;
const GOLD = 0xf2c14e;
const GREEN = 0x4a8a3a;
const SOFT = 0xc9b48e;

export interface ViewContext {
  scene: Phaser.Scene;
  art: CookingArt;
  name: (id: string) => string;
  reducedMotion: boolean;
  /** Is a button held right now (for holding animations). */
  held: (button: 'a' | 'b') => boolean;
}

export abstract class TechniqueView<T extends CookingTechnique = CookingTechnique> {
  private readonly objects: Phaser.GameObjects.GameObject[] = [];

  constructor(
    protected readonly ctx: ViewContext,
    protected readonly t: T,
  ) {}

  protected get scene(): Phaser.Scene {
    return this.ctx.scene;
  }

  protected add<O extends Phaser.GameObjects.GameObject>(o: O, depth = DEPTH): O {
    (o as unknown as Phaser.GameObjects.Components.Depth).setDepth?.(depth);
    this.objects.push(o);
    return o;
  }

  protected text(x: number, y: number, s: string, tint = INK): Phaser.GameObjects.BitmapText {
    return this.add(bitmapText(this.scene, x, y, s).setTint(tint), DEPTH + 5);
  }

  protected graphics(depth = DEPTH): Phaser.GameObjects.Graphics {
    return this.add(this.scene.add.graphics(), depth);
  }

  /** A short tween (skipped with reduced motion). */
  protected bump(
    target: Phaser.GameObjects.GameObject,
    props: Omit<Phaser.Types.Tweens.TweenBuilderConfig, 'targets'>,
  ): void {
    if (this.ctx.reducedMotion) return;
    this.scene.tweens.add({ ...props, targets: target });
  }

  /** Draws a vertical gauge with its target band and a word under it. */
  protected gauge(
    g: Phaser.GameObjects.Graphics,
    x: number,
    y: number,
    h: number,
    value: number,
    band: readonly [number, number],
  ): void {
    const w = 14;
    g.fillStyle(INK, 1).fillRect(x - 1, y - 1, w + 2, h + 2);
    g.fillStyle(0x6a5444, 1).fillRect(x, y, w, h);
    const by0 = y + h - band[1] * h;
    const by1 = y + h - band[0] * h;
    g.fillStyle(GOLD, 0.45).fillRect(x, by0, w, by1 - by0);
    const fill = Math.max(0, Math.min(1, value)) * h;
    g.fillStyle(CREAM, 1).fillRect(x + 3, y + h - fill, w - 6, fill);
    // band brackets (shape, not only colour)
    g.fillStyle(GOLD, 1)
      .fillRect(x - 5, by0, 4, 1)
      .fillRect(x - 5, by1, 4, 1)
      .fillRect(x - 5, by0, 1, by1 - by0)
      .fillRect(x + w + 1, by0, 4, 1)
      .fillRect(x + w + 1, by1, 4, 1)
      .fillRect(x + w + 4, by0, 1, by1 - by0);
  }

  abstract update(dt: number): void;

  /** Visual reaction to an event (sounds and lines are handled by the scene). */
  onEvent(e: TechniqueEvent): void {
    void e;
  }

  destroy(): void {
    this.scene.tweens.killTweensOf(this.objects);
    for (const o of this.objects) o.destroy();
    this.objects.length = 0;
  }
}

// --- select ingredients -------------------------------------------------------------------------

class SelectView extends TechniqueView<SelectIngredients> {
  private cells: { id: string; img: Phaser.GameObjects.Image; x: number; y: number }[] = [];
  private readonly cursor = this.graphics(DEPTH + 2);
  private readonly checks = this.graphics(DEPTH + 3);
  private readonly label = this.text(AREA.cx, 188, '').setOrigin(0.5, 0);
  private readonly list: {
    id: string;
    img: Phaser.GameObjects.Image;
    mark: Phaser.GameObjects.BitmapText;
  }[] = [];

  constructor(ctx: ViewContext, t: SelectIngredients) {
    super(ctx, t);
    // The note of what to pick (top row, small icons with counts).
    const pick = t.config.pick;
    const x0 = AREA.cx - (pick.length * 36) / 2 + 18;
    pick.forEach((p, i) => {
      const x = x0 + i * 36;
      const img = this.add(ctx.art.icon(x, 58, p.id));
      const mark = this.text(x + 6, 64, '').setTint(INK);
      this.list.push({ id: p.id, img, mark });
    });
    const cols = Math.min(t.columns, t.options.length);
    const cw = 66;
    const sx = AREA.cx - (cols * cw) / 2 + cw / 2;
    t.options.forEach((id, i) => {
      const x = sx + (i % cols) * cw;
      const y = 104 + Math.floor(i / cols) * 54;
      const img = this.add(ctx.art.icon(x, y, id, 2));
      this.cells.push({ id, img, x, y });
    });
    this.update();
  }

  update(): void {
    const t = this.t;
    this.cursor.clear();
    this.checks.clear();
    const cur = this.cells[t.cursor];
    if (cur) {
      this.cursor.lineStyle(2, GOLD, 1).strokeRect(cur.x - 30, cur.y - 26, 60, 52);
      const got = t.picked.get(cur.id) ?? 0;
      const need = t.need(cur.id);
      this.label.setText(
        need > 0 ? `${this.ctx.name(cur.id)}  ${got}/${need}` : this.ctx.name(cur.id),
      );
    }
    for (const c of this.cells) {
      const full = t.need(c.id) > 0 && (t.picked.get(c.id) ?? 0) >= t.need(c.id);
      c.img.setAlpha(full ? 0.35 : 1);
    }
    for (const l of this.list) {
      const got = t.picked.get(l.id) ?? 0;
      const need = t.need(l.id);
      const done = got >= need;
      l.img.setAlpha(done ? 0.5 : 1);
      l.mark.setText(done ? 'ok' : need > 1 ? `${got}/${need}` : '');
      if (done) this.checks.fillStyle(GREEN, 1).fillRect(l.img.x - 12, l.img.y + 12, 24, 2);
    }
  }

  onEvent(e: TechniqueEvent): void {
    const cur = this.cells[this.t.cursor];
    if (!cur) return;
    if (e.kind === 'wrong') {
      this.bump(cur.img, {
        x: cur.x + 3,
        duration: 50,
        yoyo: true,
        repeat: 2,
        onComplete: () => cur.img.setX(cur.x),
      });
    } else if (e.kind === 'pick') {
      this.bump(cur.img, { y: cur.y - 6, duration: 90, yoyo: true });
    }
  }
}

// --- cut -----------------------------------------------------------------------------------------

const FINAL_STAGE: Readonly<Record<CutPattern, 'cubes' | 'strips' | 'pieces' | 'fine'>> = {
  cubes: 'cubes',
  slices: 'strips',
  pieces: 'pieces',
  fine: 'fine',
};

class CutView extends TechniqueView<Cut> {
  private readonly item: Phaser.GameObjects.Image;
  private readonly lines = this.graphics(DEPTH + 2);
  private readonly knife: Phaser.GameObjects.Image;
  private readonly left = AREA.cx - Cut.WIDTH / 2;
  private pass = 0;
  private chopping = false;

  constructor(ctx: ViewContext, t: Cut) {
    super(ctx, t);
    this.add(ctx.scene.add.image(AREA.cx, 130, 'cooking-board'), DEPTH);
    this.item = this.add(
      ctx.art.boardItem(AREA.cx, 124, boardFrameName(t.config.ingredient, 'whole')),
      DEPTH + 1,
    );
    this.knife = this.add(ctx.art.prop(this.left, 72, 'knife'), DEPTH + 4);
    this.update();
  }

  update(): void {
    const t = this.t;
    if (t.pass !== this.pass) {
      this.pass = t.pass;
      this.ctx.art.setBoardFrame(
        this.item,
        boardFrameName(t.config.ingredient, t.complete ? FINAL_STAGE[t.config.pattern] : 'strips'),
      );
    }
    if (t.complete) {
      this.ctx.art.setBoardFrame(
        this.item,
        boardFrameName(t.config.ingredient, FINAL_STAGE[t.config.pattern]),
      );
      this.lines.clear();
      return;
    }
    const g = this.lines.clear();
    const top = 88;
    const bottom = 160;
    const target = t.target;
    t.guides.forEach((guide, i) => {
      const x = Math.round(this.left + guide * Cut.WIDTH);
      const cut = t.cutAt[i];
      if (cut !== null && cut !== undefined) {
        const cx = Math.round(this.left + cut * Cut.WIDTH);
        g.fillStyle(0x6b4530, 1).fillRect(cx, top + 4, 2, bottom - top - 8);
        return;
      }
      const active = i === target;
      g.fillStyle(active ? 0xfff4b5 : 0xb98e79, 1);
      for (let y = top; y < bottom; y += 9) g.fillRect(x - (active ? 1 : 0), y, active ? 3 : 1, 5);
    });
    if (!this.chopping) this.knife.setX(Math.round(this.left + t.knife * Cut.WIDTH));
  }

  onEvent(e: TechniqueEvent): void {
    if (e.kind !== 'cut' && e.kind !== 'perfect') return;
    this.knife.setX(Math.round(this.left + this.t.knife * Cut.WIDTH));
    if (e.kind === 'perfect') {
      const s = this.add(this.ctx.art.prop(this.knife.x + 18, 96, 'sparkle', 0.5), DEPTH + 6);
      this.scene.tweens.add({
        targets: s,
        alpha: 0,
        duration: 500,
        onComplete: () => s.setVisible(false),
      });
    }
    if (this.ctx.reducedMotion) return;
    this.chopping = true;
    this.scene.tweens.add({
      targets: this.knife,
      y: 86,
      duration: 70,
      yoyo: true,
      onComplete: () => {
        this.chopping = false;
      },
    });
  }
}

// --- squeeze -------------------------------------------------------------------------------------

class SqueezeView extends TechniqueView<Squeeze> {
  private readonly fruit: Phaser.GameObjects.Image;
  private readonly juice = this.graphics(DEPTH + 1);
  private readonly meter = this.graphics(DEPTH + 3);
  private readonly word = this.text(318, 196, '').setOrigin(0.5, 0);
  private readonly halves: Phaser.GameObjects.Image[] = [];

  constructor(ctx: ViewContext, t: Squeeze) {
    super(ctx, t);
    this.add(ctx.art.prop(AREA.cx, 150, 'bowl', 2), DEPTH);
    this.fruit = this.add(ctx.art.icon(AREA.cx, 84, 'lime_half', 2), DEPTH + 4);
    this.add(ctx.art.prop(AREA.cx, 150, 'bowl_rim', 2), DEPTH + 2);
    for (let i = 0; i < t.halves; i++) {
      this.halves.push(this.add(ctx.art.icon(60, 70 + i * 26, 'lime_half'), DEPTH + 1));
    }
    this.update();
  }

  update(): void {
    const t = this.t;
    const g = this.juice.clear();
    if (t.level > 0) {
      const w = 40 + t.level * 56;
      const h = 8 + t.level * 22;
      g.fillStyle(0xc8e090, 0.95).fillEllipse(AREA.cx, 140 - t.level * 8, w, h);
    }
    this.meter.clear();
    this.gauge(this.meter, 311, 70, 120, t.level, t.target);
    this.word.setText(t.inTarget ? 'na marca' : t.level < t.target[0] ? 'pouco' : 'bastante');
    this.halves.forEach((h, i) => {
      if (i < t.half) h.setFrame(this.frameOf('lime_squeezed'));
    });
    const holding = this.ctx.held('a');
    this.fruit.setScale(2, holding ? 2 - (1 - t.halfJuice) * 0.6 - 0.2 : 2);
    this.fruit.setVisible(t.half < t.halves && !t.complete);
  }

  private frameOf(name: string): number {
    return this.ctx.art.manifest.icons?.[name] ?? 0;
  }

  onEvent(e: TechniqueEvent): void {
    if (e.kind === 'squeeze') this.bump(this.fruit, { y: 90, duration: 80, yoyo: true });
  }
}

// --- mix ------------------------------------------------------------------------------------------

const DIR_OFFSET = { up: [0, -1], right: [1, 0], down: [0, 1], left: [-1, 0] } as const;

class MixView extends TechniqueView<Mix> {
  private readonly bits: { img: Phaser.GameObjects.Image; a: number; r: number }[] = [];
  private readonly result: Phaser.GameObjects.Image | null;
  private readonly arrows = new Map<string, Phaser.GameObjects.Image>();
  private readonly spoon: Phaser.GameObjects.Image;
  private readonly seq = this.graphics(DEPTH + 3);
  private readonly cy = 136;

  constructor(ctx: ViewContext, t: Mix) {
    super(ctx, t);
    const vessel = t.config.vessel === 'pot' ? 'pot' : 'bowl';
    this.add(ctx.art.prop(AREA.cx, this.cy + 10, vessel, 2), DEPTH);
    const ids = t.config.ingredients;
    let k = 0;
    for (let n = 0; n < 7; n++) {
      for (const id of ids) {
        if (k >= 10) break;
        const a = (k / 10) * Math.PI * 2;
        const r = 12 + (k % 3) * 9;
        this.bits.push({ img: this.add(ctx.art.icon(AREA.cx, this.cy, id), DEPTH + 1), a, r });
        k++;
      }
    }
    this.result = t.config.result
      ? this.add(ctx.art.icon(AREA.cx, this.cy - 2, t.config.result, 2), DEPTH + 1)
      : null;
    if (vessel === 'bowl') this.add(ctx.art.prop(AREA.cx, this.cy + 10, 'bowl_rim', 2), DEPTH + 2);
    for (const d of ['up', 'right', 'down', 'left'] as const) {
      const [dx, dy] = DIR_OFFSET[d];
      this.arrows.set(
        d,
        this.add(ctx.art.prop(AREA.cx + dx * 92, this.cy + dy * 56, `arrow_${d}`, 0.5), DEPTH + 3),
      );
    }
    // The prop is drawn bowl-up (as it hangs on a rack): stirring, the bowl goes into the food
    // and the handle points up.
    this.spoon = this.add(ctx.art.prop(AREA.cx, this.cy - 30, 'spoon').setFlipY(true), DEPTH + 4);
    this.update();
  }

  update(): void {
    const t = this.t;
    const turn = t.progress * Math.PI * 2 * Math.max(1, t.config.turns);
    for (const b of this.bits) {
      const a = b.a + turn;
      b.img.setPosition(
        Math.round(AREA.cx + Math.cos(a) * b.r * 1.6),
        Math.round(this.cy + Math.sin(a) * b.r * 0.7),
      );
      b.img.setAlpha(this.result ? 1 - t.progress * 0.8 : 1);
    }
    this.result?.setAlpha(t.progress);
    const expected = t.complete ? null : t.expected;
    for (const [d, img] of this.arrows)
      img.setAlpha(d === expected ? 1 : 0.25).setScale(d === expected ? 0.6 : 0.45);
    // the whole sequence as small marks (current one highlighted)
    const g = this.seq.clear();
    const s = t.config.sequence;
    const x0 = AREA.cx - (s.length * 14) / 2;
    s.forEach((_, i) => {
      const cur = !t.complete && i === t.done % s.length;
      g.fillStyle(cur ? GOLD : SOFT, 1).fillRect(x0 + i * 14, 52, 10, cur ? 4 : 2);
    });
  }

  onEvent(e: TechniqueEvent): void {
    if (e.kind !== 'stir') return;
    const prev =
      this.t.config.sequence[
        (this.t.done - 1 + this.t.config.sequence.length) % this.t.config.sequence.length
      ];
    const [dx, dy] = DIR_OFFSET[prev ?? 'up'];
    this.spoon.setPosition(AREA.cx + dx * 34, this.cy - 30 + dy * 18);
  }
}

// --- season / pour ----------------------------------------------------------------------------------

class FillView extends TechniqueView<Season | Pour> {
  private readonly holder: Phaser.GameObjects.Image;
  private readonly fill = this.graphics(DEPTH + 1);
  private readonly meter = this.graphics(DEPTH + 3);
  private readonly drops = this.graphics(DEPTH + 4);
  private readonly word = this.text(318, 196, '').setOrigin(0.5, 0);
  private readonly pour: boolean;

  constructor(ctx: ViewContext, t: Season | Pour) {
    super(ctx, t);
    this.pour = t instanceof Pour;
    if (this.pour) {
      this.add(ctx.art.prop(AREA.cx + 10, 150, 'glass', 2), DEPTH);
      this.holder = this.add(ctx.art.prop(AREA.cx - 50, 84, 'jug', 1), DEPTH + 4);
    } else {
      this.add(ctx.art.prop(AREA.cx, 150, 'bowl', 2), DEPTH);
      this.add(ctx.art.icon(AREA.cx, 138, 'fish_cubes', 2), DEPTH + 1);
      this.add(ctx.art.prop(AREA.cx, 150, 'bowl_rim', 2), DEPTH + 2);
      const container = (t as Season).config.container;
      this.holder = this.add(ctx.art.prop(AREA.cx, 70, container, 1), DEPTH + 4);
    }
    this.update();
  }

  update(): void {
    const t = this.t;
    const held = this.ctx.held('a') && !t.complete;
    this.holder.setAngle(held ? (this.pour ? 60 : 160) : 0);
    const g = this.drops.clear();
    if (held) {
      const x = this.pour ? AREA.cx - 18 : AREA.cx;
      const now = this.scene.time.now;
      g.fillStyle(this.pour ? 0x6a2a6a : 0xffffff, 1);
      for (let i = 0; i < 5; i++)
        g.fillRect(x + ((i * 7) % 9) - 4, 92 + ((now / 4 + i * 13) % 34), 2, 3);
    }
    const f = this.fill.clear();
    if (this.pour) {
      const h = Math.round(t.amount * 96);
      f.fillStyle(0x6a2a6a, 1).fillRect(AREA.cx - 15, 196 - h, 50, h);
    } else if (t.amount > 0) {
      f.fillStyle(0xffffff, 0.8);
      for (let i = 0; i < Math.round(t.amount * 30); i++)
        f.fillRect(AREA.cx - 30 + ((i * 17) % 60), 128 + ((i * 11) % 18), 1, 1);
    }
    this.meter.clear();
    this.gauge(this.meter, 311, 70, 120, t.amount, t.target);
    this.word.setText(t.amountLabel);
  }
}

// --- heat control --------------------------------------------------------------------------------

class HeatView extends TechniqueView<HeatControl> {
  private readonly flame: Phaser.GameObjects.Image;
  private readonly food: Phaser.GameObjects.Image[] = [];
  private readonly puff: Phaser.GameObjects.Image;
  private readonly meter = this.graphics(DEPTH + 3);
  private readonly bar = this.graphics(DEPTH + 3);
  private readonly word = this.text(330, 196, '').setOrigin(0.5, 0);
  private readonly knob = this.text(48, 150, '').setOrigin(0.5, 0);
  private readonly bx = 152;
  private readonly by = 148;

  constructor(ctx: ViewContext, t: HeatControl) {
    super(ctx, t);
    this.add(ctx.scene.add.image(AREA.cx, 160, 'cooking-stove'), DEPTH - 1);
    this.flame = this.add(ctx.art.prop(this.bx, this.by + 4, 'flame0', 1), DEPTH);
    const pot = t.config.vessel === 'pot';
    this.add(
      ctx.art.prop(this.bx + (pot ? 0 : 14), this.by - 18, pot ? 'pot' : 'pan', 2),
      DEPTH + 1,
    );
    const ids = t.config.ingredients;
    ids.forEach((id, i) => {
      const x = this.bx + (i - (ids.length - 1) / 2) * 22;
      this.food.push(this.add(ctx.art.icon(x, this.by - 16 - (pot ? 12 : 0), id), DEPTH + 2));
    });
    this.puff = this.add(ctx.art.prop(this.bx, this.by - 56, 'steam0', 1), DEPTH + 3).setVisible(
      false,
    );
    this.update();
  }

  update(): void {
    const t = this.t;
    const k = t.knob;
    this.flame.setVisible(k > 0);
    if (k > 0)
      this.flame.setFrame(this.ctx.art.manifest.props?.[`flame${Math.min(2, k - 1)}`] ?? 0);
    const cooked = t.cooked;
    const dark = Math.min(1, cooked * 0.5 + t.burnt * 0.5);
    const tint = Phaser.Display.Color.Interpolate.ColorWithColor(
      Phaser.Display.Color.ValueToColor(0xffffff),
      Phaser.Display.Color.ValueToColor(0x8a5a3a),
      100,
      dark * 100,
    );
    const color = Phaser.Display.Color.GetColor(tint.r, tint.g, tint.b);
    for (const f of this.food) f.setTint(color);
    if (t.config.cooked && cooked >= 0.5) {
      const frame = this.ctx.art.manifest.icons?.[t.config.cooked];
      if (frame !== undefined) this.food[0]?.setFrame(frame);
    }
    const status = t.status;
    const blink = Math.floor(this.scene.time.now / 300) % 2;
    const pot = t.config.vessel === 'pot';
    this.puff.setVisible(status !== 'cold' && t.temperature > 0.2);
    const name = status === 'hot' ? `smoke${blink}` : pot ? `bubble${blink}` : `steam${blink}`;
    this.puff.setFrame(this.ctx.art.manifest.props?.[name] ?? 0);
    this.meter.clear();
    this.gauge(this.meter, 323, 66, 118, t.temperature, t.band);
    this.word.setText(status === 'ok' ? 'no ponto' : status === 'cold' ? 'frio' : 'quente!');
    this.knob.setText(`Fogo:\n${KNOB_NAMES[k]}`);
    // cooking progress bar under the pan
    const g = this.bar.clear();
    g.fillStyle(INK, 1).fillRect(70, 62, 102, 8);
    g.fillStyle(CREAM, 1).fillRect(71, 63, Math.round(100 * cooked), 6);
  }
}

// --- add ingredients in order ------------------------------------------------------------------

class AddView extends TechniqueView<AddIngredients> {
  private readonly tray: Phaser.GameObjects.Image[] = [];
  private readonly cursor = this.graphics(DEPTH + 2);
  private readonly inside: Phaser.GameObjects.Image[] = [];
  private readonly label = this.text(80, 196, '').setOrigin(0.5, 0);
  private readonly vx = 250;

  constructor(ctx: ViewContext, t: AddIngredients) {
    super(ctx, t);
    const v = t.config.vessel;
    if (v !== 'bowl') this.add(ctx.scene.add.image(this.vx, 168, 'cooking-stove'), DEPTH - 1);
    this.add(ctx.art.prop(this.vx, 134, v === 'bowl' ? 'bowl' : v, 2), DEPTH);
    t.config.ingredients.forEach((id, i) => {
      const col = i % 2;
      const row = Math.floor(i / 2);
      this.tray.push(this.add(ctx.art.icon(56 + col * 46, 74 + row * 40, id), DEPTH + 1));
    });
    this.update();
  }

  update(): void {
    const t = this.t;
    const g = this.cursor.clear();
    const cur = this.tray[t.cursor];
    if (cur && !t.complete) g.lineStyle(2, GOLD, 1).strokeRect(cur.x - 19, cur.y - 19, 38, 38);
    t.config.ingredients.forEach((id, i) => {
      const done = t.added.includes(id);
      this.tray[i]?.setAlpha(done ? 0.3 : 1);
    });
    while (this.inside.length < t.added.length) {
      const id = t.added[this.inside.length] as string;
      const k = this.inside.length;
      this.inside.push(
        this.add(
          this.ctx.art.icon(this.vx - 22 + (k % 3) * 22, 118 + Math.floor(k / 3) * 12, id),
          DEPTH + 1,
        ),
      );
    }
    const id = t.config.ingredients[t.cursor];
    this.label.setText(id ? this.ctx.name(id) : '');
  }
}

// --- flip -------------------------------------------------------------------------------------------

class FlipView extends TechniqueView<Flip> {
  private readonly item: Phaser.GameObjects.Image;
  private readonly bar = this.graphics(DEPTH + 3);
  private readonly word = this.text(AREA.cx, 78, '').setOrigin(0.5, 0);
  private readonly count = this.text(AREA.cx, 196, '').setOrigin(0.5, 0);

  constructor(ctx: ViewContext, t: Flip) {
    super(ctx, t);
    this.add(ctx.scene.add.image(AREA.cx, 158, 'cooking-grill'), DEPTH - 1);
    this.item = this.add(ctx.art.icon(AREA.cx, 140, t.config.ingredient, 3), DEPTH + 1);
    this.update();
  }

  update(): void {
    const t = this.t;
    const g = this.bar.clear();
    const x = 100;
    const w = 200;
    const [lo, hi] = t.window;
    const scale = (v: number) => x + Math.round((Math.min(1.3, v) / 1.3) * w);
    g.fillStyle(INK, 1).fillRect(x - 1, 59, w + 2, 12);
    g.fillStyle(0x6a5444, 1).fillRect(x, 60, w, 10);
    g.fillStyle(GOLD, 1).fillRect(scale(lo), 60, scale(hi) - scale(lo), 10);
    g.fillStyle(CREAM, 1).fillRect(scale(t.doneness) - 1, 56, 3, 18);
    const inWin = t.doneness >= lo && t.doneness <= hi;
    this.word.setText(
      t.complete ? '' : inWin ? 'Vire agora!' : t.doneness < lo ? 'dourando...' : 'passou um pouco',
    );
    this.count.setText(`Viradas: ${t.flips}/${t.total}`);
    const tone = Math.min(1, t.flips / t.total);
    const c = Phaser.Display.Color.Interpolate.ColorWithColor(
      Phaser.Display.Color.ValueToColor(0xffffff),
      Phaser.Display.Color.ValueToColor(0x7a4a30),
      100,
      tone * 100,
    );
    this.item.setTint(Phaser.Display.Color.GetColor(c.r, c.g, c.b));
  }

  onEvent(e: TechniqueEvent): void {
    if (e.kind === 'flip') {
      this.item.setFlipY(!this.item.flipY);
      this.bump(this.item, { y: 120, duration: 120, yoyo: true });
    }
  }
}

// --- mash ---------------------------------------------------------------------------------------------

class MashView extends TechniqueView<Mash> {
  private readonly bits: Phaser.GameObjects.Image[] = [];
  private readonly result: Phaser.GameObjects.Image;
  private readonly masher: Phaser.GameObjects.Image;
  private readonly bar = this.graphics(DEPTH + 3);

  constructor(ctx: ViewContext, t: Mash) {
    super(ctx, t);
    this.add(ctx.art.prop(AREA.cx, 150, 'bowl', 2), DEPTH);
    for (let i = 0; i < 5; i++) {
      this.bits.push(
        this.add(
          ctx.art.icon(AREA.cx - 36 + i * 18, 136 + (i % 2) * 6, t.config.ingredient),
          DEPTH + 1,
        ),
      );
    }
    this.result = this.add(ctx.art.icon(AREA.cx, 134, t.config.result, 2), DEPTH + 1).setAlpha(0);
    this.add(ctx.art.prop(AREA.cx, 150, 'bowl_rim', 2), DEPTH + 2);
    this.masher = this.add(ctx.art.prop(AREA.cx, 84, 'masher'), DEPTH + 4);
    this.update();
  }

  update(): void {
    const t = this.t;
    const s = t.stage;
    this.bits.forEach((b, i) => b.setScale(1 - s * 0.22).setAlpha(i < 5 - s ? 1 : 0.4));
    this.result.setAlpha(Math.min(1, t.progress * 1.2));
    const g = this.bar.clear();
    g.fillStyle(INK, 1).fillRect(150, 196, 102, 8);
    g.fillStyle(CREAM, 1).fillRect(151, 197, Math.round(100 * t.progress), 6);
  }

  onEvent(e: TechniqueEvent): void {
    if (e.kind === 'mash') this.bump(this.masher, { y: 104, duration: 90, yoyo: true });
  }
}

// --- assemble ------------------------------------------------------------------------------------------

class AssembleView extends TechniqueView<Assemble> {
  private readonly tray: Phaser.GameObjects.Image[] = [];
  private readonly cursor = this.graphics(DEPTH + 2);
  private readonly marker: Phaser.GameObjects.Image;
  private readonly guide = this.graphics(DEPTH + 1);
  private readonly stack: Phaser.GameObjects.Image[] = [];
  private readonly label = this.text(70, 196, '').setOrigin(0.5, 0);

  constructor(ctx: ViewContext, t: Assemble) {
    super(ctx, t);
    this.add(ctx.art.prop(230, 150, 'plate', 2), DEPTH);
    this.add(ctx.art.prop(230, 136, 'ring', 1), DEPTH + 3).setAlpha(0.7);
    t.shelf.forEach((id, i) =>
      this.tray.push(this.add(ctx.art.icon(70, 74 + i * 38, id), DEPTH + 1)),
    );
    this.marker = this.add(ctx.art.prop(230, 70, 'cursor', 0.5), DEPTH + 4);
    this.update();
  }

  update(): void {
    const t = this.t;
    const g = this.cursor.clear();
    const cur = this.tray[t.cursor];
    if (cur && !t.complete) g.lineStyle(2, GOLD, 1).strokeRect(cur.x - 19, cur.y - 19, 38, 38);
    t.shelf.forEach((id, i) => this.tray[i]?.setAlpha(t.placed.some((p) => p.id === id) ? 0.3 : 1));
    this.marker.setX(170 + Math.round(t.marker * 120)).setVisible(!t.complete);
    this.guide.clear().fillStyle(GOLD, 0.8).fillRect(228, 78, 4, 6);
    for (const p of t.placed.slice(this.stack.length)) {
      const k = this.stack.length;
      this.stack.push(
        this.add(
          this.ctx.art.icon(170 + Math.round(p.x * 120), 150 - k * 10, p.id, 2).setScale(2, 1),
          DEPTH + 2 + k,
        ),
      );
    }
    const id = t.shelf[t.cursor];
    this.label.setText(id ? this.ctx.name(id) : '');
  }
}

// --- plate ---------------------------------------------------------------------------------------------

class PlateView extends TechniqueView<Plate> {
  private trayIcons: Phaser.GameObjects.GameObject[] = [];
  private readonly cursor = this.graphics(DEPTH + 2);
  private readonly placed: Phaser.GameObjects.Image[] = [];
  private held: Phaser.GameObjects.Image | null = null;
  private heldId: string | null = null;
  private readonly label = this.text(64, 196, '').setOrigin(0.5, 0);
  private trayKey = '';
  private readonly px = 236;
  private readonly py = 136;

  constructor(ctx: ViewContext, t: Plate) {
    super(ctx, t);
    this.add(ctx.art.prop(this.px, this.py + 8, 'plate', 2), DEPTH);
    this.update();
  }

  private toPlate(x: number, y: number): [number, number] {
    return [Math.round(this.px + (x - 0.5) * 112), Math.round(this.py + (y - 0.5) * 80)];
  }

  update(): void {
    const t = this.t;
    const tray = t.tray;
    const key = tray.join(',');
    if (key !== this.trayKey) {
      this.trayKey = key;
      for (const o of this.trayIcons) o.destroy();
      this.trayIcons = tray.map((id, i) => {
        const y = 66 + i * 30;
        return id === DONE_ITEM
          ? this.text(64, y - 4, 'Pronto')
              .setOrigin(0.5, 0)
              .setTint(GREEN)
          : this.add(this.ctx.art.icon(64, y, id), DEPTH + 1);
      });
    }
    const g = this.cursor.clear();
    if (!t.holding && !t.complete) {
      const y = 66 + t.cursor * 30;
      g.lineStyle(2, GOLD, 1).strokeRect(44, y - 15, 40, 30);
    }
    for (const p of t.placed.slice(this.placed.length)) {
      const [x, y] = this.toPlate(p.x, p.y);
      this.placed.push(this.add(this.ctx.art.icon(x, y, p.id), DEPTH + 2 + this.placed.length));
    }
    if (t.holding !== this.heldId) {
      this.held?.destroy();
      this.held = t.holding
        ? this.add(this.ctx.art.icon(0, 0, t.holding), DEPTH + 30).setAlpha(0.85)
        : null;
      this.heldId = t.holding;
    }
    if (this.held) {
      const [x, y] = this.toPlate(t.x, t.y);
      this.held.setPosition(x, y - 4);
    }
    const cur = t.holding ?? tray[t.cursor];
    this.label.setText(cur === DONE_ITEM ? 'Terminar' : cur ? this.ctx.name(cur) : '');
  }
}

// --- registry ---------------------------------------------------------------------------------------

type ViewFactory = (ctx: ViewContext, t: CookingTechnique) => TechniqueView;

export const TECHNIQUE_VIEWS: Readonly<Record<TechniqueId, ViewFactory>> = {
  select_ingredients: (c, t) => new SelectView(c, t as SelectIngredients),
  cut: (c, t) => new CutView(c, t as Cut),
  squeeze: (c, t) => new SqueezeView(c, t as Squeeze),
  mix: (c, t) => new MixView(c, t as Mix),
  season: (c, t) => new FillView(c, t as Season),
  pour: (c, t) => new FillView(c, t as Pour),
  heat_control: (c, t) => new HeatView(c, t as HeatControl),
  add_ingredients: (c, t) => new AddView(c, t as AddIngredients),
  flip: (c, t) => new FlipView(c, t as Flip),
  mash: (c, t) => new MashView(c, t as Mash),
  assemble: (c, t) => new AssembleView(c, t as Assemble),
  plate: (c, t) => new PlateView(c, t as Plate),
};

export function createView(ctx: ViewContext, t: CookingTechnique): TechniqueView {
  return TECHNIQUE_VIEWS[t.id](ctx, t);
}
