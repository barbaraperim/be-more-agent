import Phaser from 'phaser';
import { LANE_COLORS, RHYTHM_COLORS } from './content';
import { NOTE_H, NOTE_W } from './layout';
import { LANES, type RecordDefinition, type RhythmLane } from './types';

/**
 * The rhythm game's art, drawn at runtime with Graphics (no image files, so nothing to load on
 * the Pi): arrows, notes, receptors, record covers and the two stages. Textures are generated
 * once per game and removed when the scene shuts down (`releaseRhythmArt`).
 */

export const ART = {
  note: (lane: RhythmLane) => `rh-note-${lane}`,
  receptor: (lane: RhythmLane) => `rh-receptor-${lane}`,
  receptorLit: (lane: RhythmLane) => `rh-receptor-lit-${lane}`,
  cover: (id: string) => `rh-cover-${id}`,
  coverPhoto: (id: string) => `rh-cover-photo-${id}`,
  spark: 'rh-spark',
} as const;

export const RECEPTOR_W = 32;
export const RECEPTOR_H = 22;
export const COVER = 64;

/** A pixel arrow pointing `lane`, centred at (cx, cy), about `size` px. */
export function drawArrow(
  g: Phaser.GameObjects.Graphics,
  lane: RhythmLane,
  cx: number,
  cy: number,
  size: number,
  color: number,
): void {
  const h = Math.round(size / 2);
  const stem = Math.max(2, Math.round(size / 4));
  g.fillStyle(color, 1);
  // Built pointing up, then rotated by swapping axes.
  const tri = (ax: number, ay: number, bx: number, by: number, x3: number, y3: number) =>
    g.fillTriangle(ax, ay, bx, by, x3, y3);
  switch (lane) {
    case 'up':
      tri(cx, cy - h, cx - h, cy, cx + h, cy);
      g.fillRect(cx - stem / 2, cy, stem, h);
      break;
    case 'down':
      tri(cx, cy + h, cx - h, cy, cx + h, cy);
      g.fillRect(cx - stem / 2, cy - h, stem, h);
      break;
    case 'left':
      tri(cx - h, cy, cx, cy - h, cx, cy + h);
      g.fillRect(cx, cy - stem / 2, h, stem);
      break;
    case 'right':
      tri(cx + h, cy, cx, cy - h, cx, cy + h);
      g.fillRect(cx - h, cy - stem / 2, h, stem);
      break;
  }
}

function roundRect(
  g: Phaser.GameObjects.Graphics,
  x: number,
  y: number,
  w: number,
  h: number,
  color: number,
): void {
  g.fillStyle(color, 1)
    .fillRect(x + 2, y, w - 4, h)
    .fillRect(x, y + 2, w, h - 4)
    .fillRect(x + 1, y + 1, w - 2, h - 2);
}

export function createRhythmArt(scene: Phaser.Scene): string[] {
  const made: string[] = [];
  const g = scene.make.graphics({ x: 0, y: 0 }, false);
  const gen = (key: string, w: number, h: number) => {
    if (!scene.textures.exists(key)) g.generateTexture(key, w, h);
    made.push(key);
    g.clear();
  };
  for (const lane of LANES) {
    const color = LANE_COLORS[lane];
    // Note: a lane-coloured block with a dark arrow (the symbol, not only the colour).
    roundRect(g, 0, 0, NOTE_W, NOTE_H, RHYTHM_COLORS.ink);
    roundRect(g, 1, 1, NOTE_W - 2, NOTE_H - 2, color);
    g.fillStyle(0xffffff, 0.25).fillRect(3, 2, NOTE_W - 6, 2);
    drawArrow(g, lane, NOTE_W / 2, NOTE_H / 2, 12, RHYTHM_COLORS.ink);
    gen(ART.note(lane), NOTE_W, NOTE_H);
    // Receptor: an outlined frame with the arrow in the lane colour.
    roundRect(g, 0, 0, RECEPTOR_W, RECEPTOR_H, color);
    roundRect(g, 2, 2, RECEPTOR_W - 4, RECEPTOR_H - 4, RHYTHM_COLORS.receptor);
    drawArrow(g, lane, RECEPTOR_W / 2, RECEPTOR_H / 2, 14, color);
    gen(ART.receptor(lane), RECEPTOR_W, RECEPTOR_H);
    // Pressed: filled.
    roundRect(g, 0, 0, RECEPTOR_W, RECEPTOR_H, color);
    roundRect(
      g,
      2,
      2,
      RECEPTOR_W - 4,
      RECEPTOR_H - 4,
      Phaser.Display.Color.ValueToColor(color).darken(25).color,
    );
    drawArrow(g, lane, RECEPTOR_W / 2, RECEPTOR_H / 2, 14, RHYTHM_COLORS.ink);
    gen(ART.receptorLit(lane), RECEPTOR_W, RECEPTOR_H);
  }
  g.fillStyle(0xffffff, 1).fillRect(1, 0, 1, 3).fillRect(0, 1, 3, 1);
  gen(ART.spark, 3, 3);
  g.destroy();
  return made;
}

/** A generated sleeve for a record: its palette, a vinyl peeking out and a simple pattern. */
export function createCover(scene: Phaser.Scene, rec: RecordDefinition): string {
  const key = ART.cover(rec.id);
  if (scene.textures.exists(key)) return key;
  const [a, b, c] =
    rec.cover.kind === 'generated' ? rec.cover.colors : ([0xf3dfb2, 0xc8553d, 0x2e2a33] as const);
  const g = scene.make.graphics({ x: 0, y: 0 }, false);
  const s = COVER;
  if (rec.format === 'recording') {
    // A cassette.
    g.fillStyle(c, 1).fillRect(0, 0, s, s);
    g.fillStyle(a, 1).fillRect(6, 14, s - 12, s - 28);
    g.fillStyle(b, 1).fillRect(10, 18, s - 20, 10);
    g.fillStyle(c, 1)
      .fillCircle(22, 38, 6)
      .fillCircle(s - 22, 38, 6);
    g.fillStyle(a, 1)
      .fillCircle(22, 38, 2)
      .fillCircle(s - 22, 38, 2);
  } else {
    g.fillStyle(c, 1).fillRect(0, 0, s, s);
    g.fillStyle(0x111014, 1).fillCircle(s - 8, s / 2, s / 2 - 6);
    g.fillStyle(b, 1).fillCircle(s - 8, s / 2, 9);
    g.fillStyle(a, 1).fillRect(0, 0, s - 14, s);
    // A different pattern per record (from its id), so covers are told apart.
    let h = 0;
    for (const ch of rec.id) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
    g.fillStyle(b, 1);
    const kind = h % 3;
    for (let i = 0; i < 5; i++) {
      if (kind === 0) g.fillRect(6, 8 + i * 10, s - 26, 4);
      else if (kind === 1) g.fillCircle(12 + (i % 3) * 14, 16 + Math.floor(i / 3) * 20, 5);
      else g.fillTriangle(8 + i * 9, s - 8, 12 + i * 9, s - 30 + (i % 2) * 8, 16 + i * 9, s - 8);
    }
    g.fillStyle(c, 1).fillRect(6, s - 14, s - 26, 6);
  }
  g.generateTexture(key, s, s);
  g.destroy();
  return key;
}

// --- stages --------------------------------------------------------------------------------------

/** Babi's living room (Golden Park): window, sofa (Sirius naps there), record player, rug. */
export function drawLivingRoom(
  g: Phaser.GameObjects.Graphics,
  w: number,
  h: number,
): { sofa: { x: number; y: number }; player: { x: number; y: number } } {
  // Wall with soft stripes and a skirting board.
  g.fillStyle(0xe4cfae, 1).fillRect(0, 0, w, h);
  g.fillStyle(0xd9c19c, 1);
  for (let x = 0; x < w; x += 16) g.fillRect(x, 0, 6, 80);
  g.fillStyle(0x8a5a3c, 1).fillRect(0, 78, w, 4);
  // Wooden floor.
  g.fillStyle(0xa86f4c, 1).fillRect(0, 82, w, h - 82);
  g.fillStyle(0x955f40, 1);
  for (let y = 86; y < h; y += 8) g.fillRect(0, y, w, 1);
  for (let y = 86, k = 0; y < h; y += 8, k++)
    for (let x = (k % 2) * 24; x < w; x += 48) g.fillRect(x, y, 1, 8);
  // Window with the Golden Park at night.
  g.fillStyle(0x6b4a33, 1).fillRect(26, 12, 74, 52);
  g.fillStyle(0x2c3a5a, 1).fillRect(30, 16, 66, 44);
  g.fillStyle(0x4f7a52, 1).fillRect(30, 46, 66, 14);
  g.fillStyle(0xf3dfb2, 1).fillRect(40, 22, 2, 2).fillRect(70, 26, 2, 2).fillRect(84, 20, 2, 2);
  g.fillStyle(0xf6e7a8, 1).fillCircle(56, 28, 5);
  g.fillStyle(0x6b4a33, 1).fillRect(62, 16, 2, 44).fillRect(30, 37, 66, 2);
  // A rug under the dancers.
  g.fillStyle(0xb35b4a, 1).fillRect(130, 96, 140, 18);
  g.fillStyle(0xe6b67d, 1).fillRect(134, 99, 132, 2).fillRect(134, 109, 132, 2);
  // Record player on a cabinet (left of the rug).
  g.fillStyle(0x6b4a33, 1).fillRect(108, 62, 44, 22);
  g.fillStyle(0x4d3424, 1).fillRect(110, 66, 40, 2);
  g.fillStyle(0x2e2a33, 1).fillRect(110, 56, 40, 7);
  // Sofa (right): Sirius sleeps on it.
  g.fillStyle(0x6f8fb3, 1).fillRect(292, 58, 90, 28);
  g.fillStyle(0x5b7aa0, 1)
    .fillRect(292, 52, 90, 10)
    .fillRect(288, 58, 8, 28)
    .fillRect(378, 58, 8, 28);
  g.fillStyle(0x4b678a, 1).fillRect(298, 72, 78, 2);
  // A floor lamp.
  g.fillStyle(0x3d3549, 1).fillRect(272, 30, 2, 54);
  g.fillStyle(0xf6e7a8, 1).fillTriangle(264, 30, 282, 30, 273, 20);
  return { sofa: { x: 316, y: 66 }, player: { x: 130, y: 56 } };
}

/** UBA courtyard at night: terracotta roof, red pillars, string lights, patterned floor, plastic tables. */
export function drawUbaCourtyard(
  g: Phaser.GameObjects.Graphics,
  w: number,
  h: number,
): { speaker: { x: number; y: number }; lights: { x: number; y: number; color: number }[] } {
  // Night sky and trees behind.
  g.fillStyle(0x16203a, 1).fillRect(0, 0, w, h);
  g.fillStyle(0x1f2c48, 1).fillRect(0, 30, w, 40);
  g.fillStyle(0x1b3326, 1);
  for (let x = -10; x < w; x += 46) g.fillCircle(x + 20, 54, 20);
  // Terracotta roof (top) with tile rows.
  g.fillStyle(0xb5543c, 1).fillRect(0, 0, w, 20);
  g.fillStyle(0x8f3f2d, 1);
  for (let y = 4; y < 20; y += 5) g.fillRect(0, y, w, 1);
  for (let y = 0, k = 0; y < 20; y += 5, k++)
    for (let x = (k % 2) * 6; x < w; x += 12) g.fillRect(x, y, 1, 5);
  g.fillStyle(0x6e2f22, 1).fillRect(0, 20, w, 3);
  // Patterned floor (diamond tiles).
  g.fillStyle(0xc9b79c, 1).fillRect(0, 84, w, h - 84);
  g.fillStyle(0xa8957a, 1);
  for (let y = 84, k = 0; y < h; y += 8, k++)
    for (let x = (k % 2) * 8; x < w; x += 16)
      g.fillTriangle(x + 4, y, x, y + 4, x + 8, y + 4).fillTriangle(
        x,
        y + 4,
        x + 8,
        y + 4,
        x + 4,
        y + 8,
      );
  // Red pillars.
  for (const x of [14, 110, 282, 378]) {
    g.fillStyle(0xa8322a, 1).fillRect(x, 23, 10, 62);
    g.fillStyle(0xc8463b, 1).fillRect(x + 1, 23, 3, 62);
    g.fillStyle(0x6e2f22, 1).fillRect(x - 1, 82, 12, 3);
  }
  // Plastic tables and chairs (sides).
  const table = (x: number, color: number) => {
    g.fillStyle(color, 1).fillRect(x, 86, 26, 4);
    g.fillStyle(Phaser.Display.Color.ValueToColor(color).darken(20).color, 1)
      .fillRect(x + 3, 90, 2, 10)
      .fillRect(x + 21, 90, 2, 10);
    g.fillStyle(color, 1)
      .fillRect(x - 10, 92, 8, 3)
      .fillRect(x + 28, 92, 8, 3);
    g.fillRect(x - 10, 84, 2, 8).fillRect(x + 34, 84, 2, 8);
  };
  table(36, 0xd94a3a);
  table(332, 0xe8e2d6);
  // The portable speaker, with its LED.
  g.fillStyle(0x2e2a33, 1).fillRect(126, 66, 16, 20);
  g.fillStyle(0x504860, 1).fillCircle(134, 72, 4).fillCircle(134, 81, 3);
  // String lights (a gentle curve between the pillars).
  const lights: { x: number; y: number; color: number }[] = [];
  const colors = [0xf6e7a8, 0xe6b67d, 0xb79acc, 0x91bfa9, 0x8baecf];
  g.lineStyle(1, 0x3d3549, 1);
  for (const [x0, x1] of [
    [24, 110],
    [120, 282],
    [292, 378],
  ] as const) {
    const pts: Phaser.Math.Vector2[] = [];
    for (let i = 0; i <= 10; i++) {
      const x = x0 + ((x1 - x0) * i) / 10;
      const y = 28 + Math.sin((Math.PI * i) / 10) * 10;
      pts.push(new Phaser.Math.Vector2(x, y));
      if (i > 0 && i < 10)
        lights.push({
          x,
          y: y + 2,
          color: colors[(lights.length + i) % colors.length] ?? 0xf6e7a8,
        });
    }
    g.strokePoints(pts);
  }
  return { speaker: { x: 134, y: 66 }, lights };
}

export function releaseRhythmArt(scene: Phaser.Scene, keys: readonly string[]): void {
  for (const k of keys) if (scene.textures.exists(k)) scene.textures.remove(k);
}
