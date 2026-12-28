import Phaser from 'phaser';
import { UI_FONT } from '../overworld/config';
import { UI_DEPTH } from '../overworld/ui';
import {
  FACING_VECTORS,
  isInvulnerable,
  isSwingActive,
  swordPoint,
  type FightState,
} from './combat';
import { ARENA, LICH, LICH_NAME, PLAYER } from './content';

/**
 * Drawing the Câmara do Vazio. Everything is placeholder pixel art made from rectangles and
 * circles (no new image files): the room is drawn once, the hazards are one Graphics redrawn
 * per frame, sprites come from small generated textures and fixed pools.
 */

const COLORS = {
  void: 0x0b0f0e,
  floor: 0x23262a,
  floorEdge: 0x15171a,
  line: 0x2e3238,
  rune: 0x3f8a46,
  map: 0x5a7a7a,
  flame: 0x7dff6a,
  flameCore: 0xe9ffd8,
  warn: 0xf2d58a,
  danger: 0x7dff6a,
  safe: 0xf6f1e4,
  sword: 0xf6f1e4,
  /** The leaf sword (unesp/leafSword.ts): green blade, light green edge. */
  leafSword: 0x5f9a2c,
  leafSwordEdge: 0x9bd34a,
  heart: 0xe0475b,
  heartHalf: 0xf49ac2,
  heartEmpty: 0x3a3036,
  bar: 0x7dff6a,
  barBack: 0x1b1d20,
} as const;

const TEX = {
  lich: 'lich-boss',
  lichWeak: 'lich-boss-weak',
  flame: 'lich-flame',
  book: 'lich-book',
};

function pixelTexture(
  scene: Phaser.Scene,
  key: string,
  rows: readonly string[],
  palette: Readonly<Record<string, number>>,
): void {
  if (scene.textures.exists(key)) return;
  const g = scene.make.graphics({ x: 0, y: 0 }, false);
  rows.forEach((row, y) =>
    [...row].forEach((ch, x) => {
      const c = palette[ch];
      if (c !== undefined) g.fillStyle(c, 1).fillRect(x, y, 1, 1);
    }),
  );
  g.generateTexture(key, Math.max(...rows.map((r) => r.length)), rows.length);
  g.destroy();
}

/**
 * The Lich: the mural's design (hood, skull, one broken horn, green eyes) as a 24 × 30 sprite.
 * `weak`: eyes dimmed while he is open to the sword.
 */
const LICH_ROWS = [
  '.................HH.....',
  '................HHh.....',
  '...............HHh......',
  '..H............Hh.......',
  '..Hh..........Hh........',
  '...Hh..CCCCCCHh.........',
  '....hCCCcccccCCh........',
  '.....CCcSSSSSScCC.......',
  '....CCcSSSSSSSScCC......',
  '....CCcSeeSSeeScCC......',
  '....CCcSEeSSEeScCC......',
  '....CCcSSSssSSScCC......',
  '....CCcsSSSSSSscCC......',
  '.....CCcSsSsSscCC.......',
  '.....GCCcssssccCCG......',
  '....GRRCCCCCCCCRRG......',
  '...GRRRRRCCCCRRRRRG.....',
  '..GRRRRRRRRRRRRRRRrG....',
  '..RRRRRRRRRRRRRRRRrr....',
  '.RRRRRRRRRRRRRRRRRrrr...',
  '.RRRRRRRRRRRRRRRRRrrr...',
  'RRRRRRRRRRRRRRRRRRrrrr..',
  'RRRRRRRRRRRRRRRRRRrrrr..',
  'RRRRRRRRRRRRRRRRRRRrrrr.',
  '.RRRRrRRRRRrRRRRRRrrrr..',
  '..RRr.RRRr..RRRr.rrr....',
  '...r...Rr....Rr...r.....',
];

const LICH_PALETTE = {
  H: 0xcfc6a8,
  h: 0x8f876c,
  C: 0x2a2433,
  c: 0x3d3450,
  S: 0xe8e2cc,
  s: 0xb7b09a,
  e: 0x0c1410,
  E: 0x7dff6a,
  R: 0x2f2840,
  r: 0x1f1a2c,
  G: 0x3f8a46,
};

export function createLichTextures(scene: Phaser.Scene): void {
  pixelTexture(scene, TEX.lich, LICH_ROWS, LICH_PALETTE);
  pixelTexture(scene, TEX.lichWeak, LICH_ROWS, { ...LICH_PALETTE, E: 0x2a3a2c, S: 0xc9c3ae });
  pixelTexture(scene, TEX.flame, ['.FFF.', 'FFwFF', 'FwwwF', 'FFwFF', '.FFF.'], {
    F: COLORS.flame,
    w: COLORS.flameCore,
  });
  pixelTexture(
    scene,
    TEX.book,
    ['PPPPPPPPPP', 'PwwwwwwwwP', 'PwPPgPPPwP', 'PwwwwwwwwP', 'PPPPPPPPPP', '.p......p.'],
    { P: 0x5b3f7a, w: 0xe8e2cc, g: COLORS.flame, p: 0x2a2433 },
  );
}

export class LichArenaView {
  private readonly room: Phaser.GameObjects.Graphics;
  private readonly fx: Phaser.GameObjects.Graphics;
  private readonly lich: Phaser.GameObjects.Image;
  private readonly shots: Phaser.GameObjects.Image[];
  private readonly books: Phaser.GameObjects.Image[];
  private readonly hud: Phaser.GameObjects.Graphics;
  private readonly lichLabel: Phaser.GameObjects.BitmapText;
  private readonly shout: Phaser.GameObjects.BitmapText;
  private readonly hint: Phaser.GameObjects.BitmapText;
  private readonly decorations: Phaser.GameObjects.GameObject[] = [];
  /** Phase IV: his green flames flicker out of control after the last strike. */
  private unstable = false;

  constructor(
    private readonly scene: Phaser.Scene,
    private readonly reducedMotion: boolean,
    private readonly leafSword = false,
  ) {
    createLichTextures(scene);
    this.room = scene.add.graphics().setDepth(0);
    this.drawRoom();
    this.decorate();
    this.fx = scene.add.graphics().setDepth(5);
    this.lich = scene.add
      .image(ARENA.lichHome.x, ARENA.lichHome.y, TEX.lich)
      .setOrigin(0.5, 0.85)
      .setScale(2);
    this.shots = Array.from({ length: 28 }, () =>
      scene.add.image(0, 0, TEX.flame).setVisible(false).setDepth(30),
    );
    this.books = Array.from({ length: 5 }, () =>
      scene.add.image(0, 0, TEX.book).setVisible(false).setDepth(29),
    );
    this.hud = scene.add.graphics().setDepth(UI_DEPTH - 10);
    this.lichLabel = scene.add
      .bitmapText(scene.scale.width - 132, 6, UI_FONT.key, LICH_NAME, UI_FONT.size)
      .setTint(COLORS.bar)
      .setDepth(UI_DEPTH - 9);
    this.shout = scene.add
      .bitmapText(scene.scale.width / 2, 40, UI_FONT.key, '', UI_FONT.size * 2)
      .setOrigin(0.5)
      .setTint(COLORS.warn)
      .setDepth(UI_DEPTH - 8)
      .setVisible(false);
    // Long hints (Phase III's "X se conecta a Y") wrap upwards instead of leaving the screen.
    this.hint = scene.add
      .bitmapText(scene.scale.width / 2, scene.scale.height - 4, UI_FONT.key, '', UI_FONT.size)
      .setOrigin(0.5, 1)
      .setMaxWidth(scene.scale.width - 20)
      .setCenterAlign()
      .setTint(0xe0e7df)
      .setDepth(UI_DEPTH - 8);
  }

  /** A line at the bottom of the screen (controls, "Agora!"), cleared after `ms`. */
  showHint(text: string, ms = 0): void {
    this.hint.setText(text).setVisible(true);
    if (ms > 0)
      this.scene.time.delayedCall(ms, () => this.hint.text === text && this.hint.setVisible(false));
  }

  // --- the room (drawn once) ------------------------------------------------------------

  private drawRoom(): void {
    const g = this.room;
    const { width, height } = this.scene.scale;
    const { center: c, rx, ry } = ARENA;
    g.fillStyle(COLORS.void, 1).fillRect(0, 0, width, height);
    // Broken shelves along the back wall.
    for (let x = 8; x < width - 8; x += 34) {
      const h = 34 + ((x * 7) % 19);
      g.fillStyle(0x2b1f1a, 1).fillRect(x, 54 - h, 28, h);
      for (let row = 0; row < 3; row++) {
        for (let b = 0; b < 6; b++) {
          if ((x + row * 3 + b * 5) % 7 === 0) continue; // missing books
          const shade = [0x4a3a5c, 0x3a4a3f, 0x5a4636, 0x3d3450][(b + row + x) % 4] ?? 0x3d3450;
          g.fillStyle(shade, 1).fillRect(x + 2 + b * 4, 54 - h + 4 + row * 10, 3, 8);
        }
      }
    }
    // The floor: dark stone, a ritual circle and the ghost of BMO's grid.
    g.fillStyle(COLORS.floorEdge, 1).fillEllipse(c.x, c.y, rx * 2 + 10, ry * 2 + 8);
    g.fillStyle(COLORS.floor, 1).fillEllipse(c.x, c.y, rx * 2, ry * 2);
    g.lineStyle(1, COLORS.line, 1);
    for (let k = 0.35; k < 1; k += 0.22) g.strokeEllipse(c.x, c.y, rx * 2 * k, ry * 2 * k);
    for (let a = 0; a < Math.PI * 2; a += Math.PI / 8) {
      g.lineBetween(c.x, c.y, c.x + Math.cos(a) * rx, c.y + Math.sin(a) * ry);
    }
    // Fragments of the Projeto Cartografia: a few dots and dashes, disconnected.
    g.fillStyle(COLORS.map, 0.35);
    for (const [x, y] of [
      [70, 120],
      [96, 170],
      [318, 132],
      [300, 190],
      [140, 200],
      [262, 206],
    ] as const) {
      g.fillCircle(x, y, 2);
      g.fillRect(x + 5, y, 6, 1);
      g.fillRect(x + 14, y, 4, 1);
    }
    // The platform and the throne (as in the dungeon's chamber, interior_dungeon.py `throne`):
    // a tall pointed arch of dark stone with a purple velvet back behind the Lich, the horned
    // skull of the 40s mural on top, armrests of stacked old books with a green candle each.
    const p = ARENA.lichHome;
    this.drawThrone(g, p.x, p.y);
    g.fillStyle(0x2c2c33, 1).fillRect(p.x - 34, p.y + 4, 68, 10);
    g.fillStyle(0x34343c, 1).fillRect(p.x - 34, p.y + 4, 68, 2);
    g.lineStyle(1, COLORS.rune, 0.6).strokeEllipse(p.x, p.y + 10, 90, 26);
  }

  /** The Lich's throne behind (x, y), where he floats: drawn once on the arena's graphics. */
  private drawThrone(g: Phaser.GameObjects.Graphics, x: number, y: number): void {
    const INK = 0x15131a;
    const STONE = 0x2c2a33;
    const STONE_L = 0x3a3842;
    const VELVET = 0x2e2442;
    const VELVET_L = 0x4a3a66;
    const GOLD = 0xb8984a;
    const BONE = 0xcfcbb8;
    const GREEN = COLORS.flame;
    const top = y - 78;
    const shoulder = y - 54;
    const bottom = y - 10;
    // the arch: outline, stone, velvet panel
    g.fillStyle(INK, 1);
    g.fillTriangle(x - 32, shoulder, x + 32, shoulder, x, top - 2);
    g.fillRect(x - 32, shoulder, 64, bottom - shoulder);
    g.fillStyle(STONE, 1);
    g.fillTriangle(x - 29, shoulder + 1, x + 29, shoulder + 1, x, top + 2);
    g.fillRect(x - 29, shoulder, 58, bottom - shoulder - 2);
    g.fillStyle(STONE_L, 1).fillRect(x - 29, shoulder, 2, bottom - shoulder - 2);
    g.fillStyle(VELVET, 1);
    g.fillTriangle(x - 19, shoulder + 4, x + 19, shoulder + 4, x, top + 12);
    g.fillRect(x - 19, shoulder + 4, 38, bottom - shoulder - 8);
    g.fillStyle(VELVET_L, 1).fillRect(x - 19, shoulder + 4, 2, bottom - shoulder - 8);
    // the gold finial and trim
    g.fillStyle(GOLD, 1).fillRect(x - 1, top - 6, 3, 5);
    g.fillRect(x - 32, bottom - 2, 64, 2);
    // the crest: the horned skull (one curled horn, one broken), green eyes
    const sy = top + 14;
    g.fillStyle(BONE, 1).fillEllipse(x, sy, 12, 10);
    g.fillRect(x - 4, sy + 4, 8, 3);
    g.lineStyle(2, BONE, 1).lineBetween(x - 5, sy - 2, x - 10, sy - 9);
    g.fillRect(x - 12, sy - 11, 3, 2);
    g.fillRect(x + 5, sy - 4, 2, 3);
    g.fillStyle(INK, 1)
      .fillRect(x - 4, sy - 1, 3, 3)
      .fillRect(x + 1, sy - 1, 3, 3);
    g.fillStyle(GREEN, 1)
      .fillRect(x - 3, sy, 1, 1)
      .fillRect(x + 2, sy, 1, 1);
    // armrests: stacks of old books, a green candle on each
    const books = [0x4a2a3a, 0x2e3a4a, 0x3a4a32, 0x5a4a2a, 0x4a3a66, 0x6a5a3a];
    for (const side of [-1, 1]) {
      const ax = side < 0 ? x - 48 : x + 32;
      g.fillStyle(INK, 1).fillRect(ax - 1, y - 33, 18, 25);
      books.forEach((c, i) => {
        const by = y - 32 + i * 4;
        g.fillStyle(c, 1).fillRect(ax + (i % 2), by, 16 - (i % 2), 4);
        g.fillStyle(0xd8ccb0, 1).fillRect(side < 0 ? ax + 14 : ax + (i % 2), by + 1, 2, 2);
      });
      const cx = ax + 8;
      g.fillStyle(BONE, 1).fillRect(cx - 1, y - 41, 3, 8);
      g.fillStyle(GREEN, 0.25).fillCircle(cx, y - 45, 5);
      g.fillStyle(GREEN, 1).fillTriangle(cx - 2, y - 42, cx + 3, y - 42, cx, y - 49);
      g.fillStyle(COLORS.flameCore, 1).fillRect(cx, y - 45, 1, 2);
    }
  }

  /** Green flames and floating pages: a few cheap tweens (none with reduced motion). */
  private decorate(): void {
    const s = this.scene;
    const { center: c, rx, ry } = ARENA;
    for (const a of [Math.PI * 0.85, Math.PI * 0.15, Math.PI * 1.15, Math.PI * 1.85]) {
      const x = Math.round(c.x + Math.cos(a) * (rx - 6));
      const y = Math.round(c.y + Math.sin(a) * (ry - 6));
      const post = s.add.rectangle(x, y, 4, 10, 0x2c2c33).setOrigin(0.5, 0).setDepth(2);
      const flame = s.add
        .image(x, y - 3, TEX.flame)
        .setScale(1.6)
        .setDepth(3);
      this.decorations.push(post, flame);
      if (!this.reducedMotion) {
        s.tweens.add({
          targets: flame,
          alpha: 0.6,
          scaleY: 1.9,
          yoyo: true,
          repeat: -1,
          duration: 420,
        });
      }
    }
    for (let i = 0; i < 5; i++) {
      const page = s.add
        .rectangle(60 + i * 70, 30 + (i % 2) * 18, 6, 8, 0xe8e2cc, 0.55)
        .setDepth(1)
        .setAngle(-12 + i * 6);
      this.decorations.push(page);
      if (!this.reducedMotion) {
        s.tweens.add({
          targets: page,
          y: page.y + 8,
          angle: page.angle + 10,
          yoyo: true,
          repeat: -1,
          duration: 1800 + i * 300,
          ease: 'Sine.InOut',
        });
      }
    }
  }

  // --- every frame ------------------------------------------------------------------------

  render(s: FightState): void {
    const g = this.fx.clear();
    const l = s.lich;
    const a = l.attack;
    // Warnings pulse softly at about 2 Hz, never a hard on/off (the command covers the whole
    // floor: no fast flashing over large areas). Steady with reduced motion.
    const pulse = this.reducedMotion ? 0.5 : 0.5 + 0.5 * Math.sin(s.timeMs / 80);

    if (this.unstable) {
      const a = this.lich.alpha;
      for (let i = 0; i < 8; i++) {
        const t = (i / 8) * Math.PI * 2 + (this.reducedMotion ? 0 : s.timeMs / 140);
        const r = 22 + (this.reducedMotion ? 0 : (s.timeMs / 30 + i * 7) % 9);
        const on = this.reducedMotion || (Math.floor(s.timeMs / 70) + i) % 3 !== 0;
        if (on) {
          g.fillStyle(0x8dffae, 0.8 * a).fillCircle(
            l.x + Math.cos(t) * r,
            l.y - 20 + Math.sin(t) * r * 1.2,
            2,
          );
        }
      }
    }
    // His protection: a green halo while he cannot be hurt.
    if (l.mode !== 'window') {
      g.lineStyle(1, COLORS.rune, 0.7).strokeEllipse(l.x, l.y - 20, 62, 74);
    }
    this.lich
      .setTexture(l.mode === 'window' ? TEX.lichWeak : TEX.lich)
      .setPosition(Math.round(l.x), Math.round(l.y))
      .setDepth(10 + l.y / 1000);

    // Warnings during the telegraph.
    if (l.mode === 'telegraph' && a) {
      g.fillStyle(COLORS.flame, 0.25).fillCircle(l.x, l.y - 28, 12 + 2 * pulse);
      if (a.kind === 'wave') {
        g.lineStyle(2, COLORS.safe, 0.8);
        for (const gap of s.wave.gaps) {
          g.lineBetween(
            l.x + Math.cos(gap) * 20,
            l.y + Math.sin(gap) * 20,
            l.x + Math.cos(gap) * 200,
            l.y + Math.sin(gap) * 200,
          );
        }
      }
    }
    for (const m of s.marks) {
      if (!m.active) continue;
      if (m.warnMs > 0) {
        g.lineStyle(1, COLORS.warn, 1).strokeCircle(m.x, m.y, m.r);
        g.fillStyle(COLORS.warn, 0.08 + 0.1 * pulse).fillCircle(m.x, m.y, m.r);
      } else {
        g.fillStyle(COLORS.danger, 0.55).fillCircle(m.x, m.y, m.r);
      }
    }
    const w = s.wave;
    if (w.active) {
      g.lineStyle(w.thickness, COLORS.danger, 0.55);
      const step = Math.PI / 48;
      for (let t = 0; t < Math.PI * 2; t += step) {
        const mid = t + step / 2;
        const inGap = w.gaps.some((gap) => {
          const d = Math.abs(((mid - gap + Math.PI * 3) % (Math.PI * 2)) - Math.PI);
          return d < w.gapWidth / 2;
        });
        if (inGap) continue;
        g.beginPath();
        g.arc(ARENA.lichHome.x, ARENA.lichHome.y, w.radius, t, t + step);
        g.strokePath();
      }
    }
    const c = s.command;
    if (c.active) {
      const { center, rx, ry } = ARENA;
      const alpha = c.warnMs > 0 ? 0.08 + 0.08 * pulse : 0.5;
      g.fillStyle(c.warnMs > 0 ? COLORS.warn : COLORS.danger, alpha).fillEllipse(
        center.x,
        center.y,
        rx * 2,
        ry * 2,
      );
      for (const q of c.safe) {
        g.fillStyle(COLORS.floor, 1).fillCircle(q.x, q.y, c.safeRadius);
        g.lineStyle(2, COLORS.safe, 1).strokeCircle(q.x, q.y, c.safeRadius);
      }
      this.shout.setText(c.shout).setVisible(c.warnMs > 0);
    } else {
      this.shout.setVisible(false);
    }

    s.projectiles.forEach((p, i) => {
      const img = this.shots[i];
      if (img) img.setVisible(p.active).setPosition(Math.round(p.x), Math.round(p.y));
    });
    s.books.forEach((b, i) => {
      const img = this.books[i];
      if (!img) return;
      const bob = this.reducedMotion ? 0 : Math.sin((s.timeMs + i * 400) / 180) * 2;
      img.setVisible(b.active).setPosition(Math.round(b.x), Math.round(b.y - 10 + bob));
    });

    // Luís's sword.
    const p = s.player;
    if (isSwingActive(p)) {
      const tip = swordPoint(p);
      const v = FACING_VECTORS[p.facing];
      const from = { x: p.x + v.x * 6, y: p.y - 6 + v.y * 6 };
      const to = { x: tip.x + v.x * 4, y: tip.y + v.y * 4 };
      const blade = this.leafSword ? COLORS.leafSword : COLORS.sword;
      g.lineStyle(3, blade, 1).lineBetween(from.x, from.y, to.x, to.y);
      if (this.leafSword) {
        g.lineStyle(1, COLORS.leafSwordEdge, 1).lineBetween(from.x, from.y, to.x, to.y);
        // Two little leaves at the guard.
        g.fillStyle(COLORS.leafSword, 1)
          .fillCircle(from.x - v.y * 3, from.y + v.x * 3, 1.5)
          .fillCircle(from.x + v.y * 3, from.y - v.x * 3, 1.5);
      }
      g.lineStyle(1, this.leafSword ? COLORS.leafSwordEdge : COLORS.sword, 0.5).strokeCircle(
        tip.x,
        tip.y,
        PLAYER.swingRadius - 4,
      );
    }
    this.drawHud(s);
  }

  private drawHud(s: FightState): void {
    const g = this.hud.clear();
    const hearts = Math.ceil(s.tuning.maxHalves / 2);
    for (let i = 0; i < hearts; i++) {
      const left = s.player.halves - i * 2;
      const color = left >= 2 ? COLORS.heart : left === 1 ? COLORS.heartHalf : COLORS.heartEmpty;
      const x = 10 + i * 12;
      const y = 10;
      g.fillStyle(color, 1)
        .fillCircle(x - 2, y, 3)
        .fillCircle(x + 2, y, 3)
        .fillTriangle(x - 5, y + 1, x + 5, y + 1, x, y + 7);
    }
    // Gone (Phase IV): no health bar, no name.
    this.lichLabel.setVisible(this.lich.alpha > 0);
    if (this.lich.alpha <= 0) return;
    const w = 90;
    const x = this.scene.scale.width - w - 10;
    g.fillStyle(COLORS.barBack, 1).fillRect(x - 1, 9, w + 2, 6);
    g.fillStyle(COLORS.bar, 1).fillRect(x, 10, Math.round((w * s.lich.hp) / LICH.maxHp), 4);
    g.fillStyle(0xe0e7df, 0.7).fillRect(x + Math.round(w * LICH.phaseOneEndsAt), 8, 1, 8);
    this.lichLabel.setX(x - this.lichLabel.width - 6);
  }

  /** The last strike landed: the flames around him flicker (steady glow with reduced motion). */
  setUnstable(on: boolean): void {
    this.unstable = on;
  }

  /** He fades into the dark (Phase IV). */
  setLichAlpha(alpha: number): void {
    this.lich.setAlpha(alpha);
  }

  /** Luís blinks while invulnerable after a hit (dimmed instead, with reduced motion). */
  playerAlpha(s: FightState): number {
    const p = s.player;
    if (p.dodgeMs >= 0) return 0.55;
    if (!isInvulnerable(p)) return 1;
    if (this.reducedMotion) return 0.6;
    return Math.floor(s.timeMs / 90) % 2 === 0 ? 0.25 : 1;
  }

  destroy(): void {
    [this.room, this.fx, this.lich, this.hud, this.lichLabel, this.shout, this.hint].forEach((o) =>
      o.destroy(),
    );
    this.shots.forEach((o) => o.destroy());
    this.books.forEach((o) => o.destroy());
    this.decorations.forEach((o) => o.destroy());
  }
}
