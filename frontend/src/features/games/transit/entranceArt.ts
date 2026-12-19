import type Phaser from 'phaser';

/**
 * The BMO Transit metro entrance in the town (content.ts `STATION_ENTRANCES`): a sign post with
 * the BMO Transit roundel and a stairway going down behind a metal railing, open towards the
 * front (south) where Luís stands. Drawn once into a texture (no image file yet: see
 * docs/transit.md, "Placeholder art"). 48×48: the bottom 32 px are the 3×2 tiles it sits on,
 * the top 16 px are the sign and the roundel rising above them.
 */
export const ENTRANCE_TEXTURE = 'transit-entrance';
export const ENTRANCE_SIZE = { w: 48, h: 48 } as const;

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

export function ensureEntranceTexture(scene: Phaser.Scene): void {
  if (scene.textures.exists(ENTRANCE_TEXTURE)) return;
  const g = scene.make.graphics({ x: 0, y: 0 }, false);
  const r = (x: number, y: number, w: number, h: number, c: number) => {
    g.fillStyle(c, 1);
    g.fillRect(x, y, w, h);
  };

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

  // --- the sign post (x 0..15) ---
  g.fillStyle(0x000000, 0.18);
  g.fillEllipse(8, 46, 12, 4);
  r(7, 16, 2, 29, METAL_DARK);
  r(7, 16, 1, 29, METAL);
  r(5, 43, 6, 3, METAL_DARK);
  r(5, 43, 6, 1, METAL);
  // the roundel: BMO Transit's mark (a teal disc with a white train front)
  g.fillStyle(INK, 1);
  g.fillCircle(8, 9, 7);
  g.fillStyle(TEAL, 1);
  g.fillCircle(8, 9, 6);
  g.fillStyle(WHITE, 1);
  g.fillRoundedRect(5, 5, 6, 7, 1);
  r(6, 6, 4, 2, TEAL_DARK); // windscreen
  r(6, 9, 1, 1, 0xf2c14e); // lights
  r(9, 9, 1, 1, 0xf2c14e);
  r(5, 12, 1, 2, WHITE); // wheels / rails
  r(10, 12, 1, 2, WHITE);

  g.generateTexture(ENTRANCE_TEXTURE, ENTRANCE_SIZE.w, ENTRANCE_SIZE.h);
  g.destroy();
}
