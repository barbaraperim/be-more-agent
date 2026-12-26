import type Phaser from 'phaser';
import type { EntranceKind } from './model';

/**
 * The BMO Transit entrances in the town (content.ts `STATION_ENTRANCES`), one look per kind
 * (model.ts `entranceKind`). Each is drawn once into a texture (no image file yet: see
 * docs/transit.md, "Placeholder art"). 48×48: the bottom 32 px are the 3×2 tiles it sits on,
 * the top 16 px rise above them. Always a sign post on the left (x 0..15) and the way in on
 * the right (x 16..47), open towards the front (south) where Luís stands.
 *
 * - metro: a stairway going down behind a metal railing, the teal BMO Transit roundel.
 * - trem: a tram stop on the ground (the trem runs along the streets): a raised platform under
 *   a coral canopy, a glass back panel and a bench; its rails arrive behind it. The coral trem
 *   roundel.
 * - both: the trem's stop, both roundels on the post.
 */
export const ENTRANCE_SIZE = { w: 48, h: 48 } as const;
const TEXTURES: Record<EntranceKind, string> = {
  metro: 'transit-entrance',
  trem: 'transit-entrance-trem',
  both: 'transit-entrance-both',
};

const INK = 0x2e2a33;
const TEAL = 0x63c5b5;
const TEAL_DARK = 0x3e9384;
const WHITE = 0xf6f0e2;
const METAL = 0x6f7a86;
const METAL_LIGHT = 0xa9b4bf;
const METAL_DARK = 0x3b4048;
const STONE = 0xd3cbbd;
const STONE_DARK = 0xb3aa9c;
/** The steps, from the deepest (far, top) to the nearest (bottom). */
const STEPS = [0x221f27, 0x332f39, 0x47424d, 0x5e5864, 0x78717c, 0x948c95];

const CORAL = 0xe8875b;
const CORAL_DARK = 0xb85f3c;

type Paint = (x: number, y: number, w: number, h: number, c: number) => void;

/** The texture key for this kind of entrance, drawn the first time it is needed. */
export function entranceTexture(scene: Phaser.Scene, kind: EntranceKind): string {
  const key = TEXTURES[kind];
  if (scene.textures.exists(key)) return key;
  const g = scene.make.graphics({ x: 0, y: 0 }, false);
  const r: Paint = (x, y, w, h, c) => {
    g.fillStyle(c, 1);
    g.fillRect(x, y, w, h);
  };
  if (kind === 'metro') {
    drawStairsDown(r);
    drawPost(g, r);
    drawMetroRoundel(g, r, 8, 9);
  } else {
    drawShelter(g, r);
    drawPost(g, r);
    if (kind === 'trem') drawTremRoundel(g, r, 8, 9);
    else {
      drawTremRoundel(g, r, 8, 7);
      drawMetroRoundel(g, r, 8, 21);
    }
  }
  g.generateTexture(key, ENTRANCE_SIZE.w, ENTRANCE_SIZE.h);
  g.destroy();
  return key;
}

function drawStairsDown(r: Paint): void {
  // --- the stairway (x 16..47, y 16..47) ---
  // paving around the opening
  r(16, 17, 32, 31, STONE_DARK);
  r(17, 18, 30, 29, STONE);
  // the well and its steps
  const wellX = 20;
  const wellW = 24;
  const top = 21;
  const stepH = 4;
  STEPS.forEach((c, i) => {
    const y = top + i * stepH;
    r(wellX, y, wellW, stepH, c);
    if (i > 0) r(wellX, y, wellW, 1, 0xb9b1b4); // the nosing of each step
  });
  r(wellX, top, 1, STEPS.length * stepH, 0x1a181e); // inner shadows on the side walls
  r(wellX + wellW - 1, top, 1, STEPS.length * stepH, 0x1a181e);
  // railing: back bar and the two sides (open at the front)
  r(18, 19, 28, 2, METAL);
  r(18, 19, 28, 1, METAL_LIGHT);
  r(18, 19, 2, 27, METAL);
  r(18, 19, 1, 27, METAL_LIGHT);
  r(44, 19, 2, 27, METAL);
  r(45, 19, 1, 27, METAL_DARK);
  for (const [px, py] of [
    [17, 18],
    [43, 18],
    [17, 43],
    [43, 43],
  ] as const) {
    r(px, py, 4, 4, METAL_DARK);
    r(px + 1, py, 2, 1, METAL_LIGHT);
  }
  // the name board on the back railing: teal, with a little white train
  r(22, 10, 20, 9, INK);
  r(23, 11, 18, 7, TEAL);
  r(23, 17, 18, 1, TEAL_DARK);
  r(29, 12, 6, 4, WHITE);
  r(30, 13, 1, 1, TEAL_DARK);
  r(33, 13, 1, 1, TEAL_DARK);
  r(25, 13, 2, 1, WHITE);
  r(37, 13, 2, 1, WHITE);
  r(25, 15, 2, 1, WHITE);
  r(37, 15, 2, 1, WHITE);
  r(27, 18, 2, 1, METAL_DARK); // its two little posts
  r(35, 18, 2, 1, METAL_DARK);
}

/** The post's foot, its shadow and the pole (the roundels go on top). */
function drawPost(g: Phaser.GameObjects.Graphics, r: Paint): void {
  g.fillStyle(0x000000, 0.18);
  g.fillEllipse(8, 46, 12, 4);
  r(7, 16, 2, 29, METAL_DARK);
  r(7, 16, 1, 29, METAL);
  r(5, 43, 6, 3, METAL_DARK);
  r(5, 43, 6, 1, METAL);
}

/** BMO Transit's mark for the metro: a teal disc with a white train front. */
function drawMetroRoundel(g: Phaser.GameObjects.Graphics, r: Paint, cx: number, cy: number): void {
  g.fillStyle(INK, 1);
  g.fillCircle(cx, cy, 7);
  g.fillStyle(TEAL, 1);
  g.fillCircle(cx, cy, 6);
  g.fillStyle(WHITE, 1);
  g.fillRoundedRect(cx - 3, cy - 4, 6, 7, 1);
  r(cx - 2, cy - 3, 4, 2, TEAL_DARK); // windscreen
  r(cx - 2, cy, 1, 1, 0xf2c14e); // lights
  r(cx + 1, cy, 1, 1, 0xf2c14e);
  r(cx - 3, cy + 3, 1, 2, WHITE); // wheels / rails
  r(cx + 2, cy + 3, 1, 2, WHITE);
}

/** The trem's mark: a coral disc, a white train front on its rails. */
function drawTremRoundel(g: Phaser.GameObjects.Graphics, r: Paint, cx: number, cy: number): void {
  g.fillStyle(INK, 1);
  g.fillCircle(cx, cy, 7);
  g.fillStyle(CORAL, 1);
  g.fillCircle(cx, cy, 6);
  g.fillStyle(WHITE, 1);
  g.fillRoundedRect(cx - 3, cy - 5, 6, 6, 1);
  r(cx - 2, cy - 4, 4, 2, CORAL_DARK); // windscreen
  r(cx - 2, cy - 1, 1, 1, 0xf2c14e); // lights
  r(cx + 1, cy - 1, 1, 1, 0xf2c14e);
  r(cx - 3, cy + 2, 1, 2, WHITE); // its wheels
  r(cx + 2, cy + 2, 1, 2, WHITE);
  r(cx - 5, cy + 4, 10, 1, WHITE); // on the rails
}

/**
 * The trem's stop, seen like the rest of the town (from above, a little from the front): a
 * stone platform with a kerb, a glass panel at the back, a bench, two posts and a coral canopy
 * over them. Open at the front, where Luís stands; the rails arrive behind it.
 */
function drawShelter(g: Phaser.GameObjects.Graphics, r: Paint): void {
  // the platform: a raised slab with a lit kerb and a yellow safety line at the back
  g.fillStyle(0x000000, 0.18);
  g.fillRect(17, 45, 31, 3);
  r(16, 18, 32, 28, STONE_DARK);
  r(17, 19, 30, 25, STONE);
  for (let x = 19; x < 46; x += 6) r(x, 20, 1, 24, 0xc9c1b3); // paving joints
  r(17, 31, 30, 1, 0xc9c1b3);
  r(17, 19, 30, 1, 0xf2c14e); // safety line along the rails' side
  r(16, 44, 32, 2, 0x8f877d); // the kerb's face, at the front
  // the glass back panel, between the posts
  r(21, 13, 22, 15, 0x9ccbd6);
  r(21, 13, 22, 1, 0xd7eef2);
  r(22, 15, 2, 10, 0xd7eef2); // a glint
  r(21, 27, 22, 1, METAL_DARK);
  // the bench in front of it
  r(23, 28, 18, 3, 0x9a6a46);
  r(23, 28, 18, 1, 0xc08a5e);
  r(24, 31, 2, 3, METAL_DARK);
  r(38, 31, 2, 3, METAL_DARK);
  // the two posts
  for (const px of [19, 43]) {
    r(px, 10, 2, 32, METAL_DARK);
    r(px, 10, 1, 32, METAL_LIGHT);
    r(px - 1, 41, 4, 2, METAL_DARK);
  }
  // the canopy: coral, with a darker front edge and its shadow on the platform
  g.fillStyle(0x000000, 0.14);
  g.fillRect(18, 16, 28, 4);
  r(16, 3, 32, 10, CORAL_DARK);
  r(17, 3, 30, 8, CORAL);
  r(17, 3, 30, 1, 0xf3a885);
  r(16, 12, 32, 2, INK);
  // the little train mark on its front edge
  r(29, 5, 6, 4, WHITE);
  r(30, 6, 4, 1, CORAL_DARK);
}
