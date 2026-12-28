import Phaser from 'phaser';
import { buildTrack, offsetPath, pointAt, type Pt } from './network';

/**
 * How BMO Transit looks on the overworld (docs/transit.md), shared by the trem lines drawn on
 * the map while Luís walks and by the journey's street view: thin rails along the streets
 * and little things on wheels, always upright (a toy town seen from above, nothing rotates).
 */

const INK = 0x2e2a33;
const WHEEL = 0x28282e;
const SPOKE = 0xc8c8c8;

/** A little train on the map: the gap between carriage centres along the rails (px). */
export const MINI_GAP = 17;

const vec = (p: Pt) => new Phaser.Math.Vector2(p.x, p.y);

/** Two thin rails in the line's colour and faint sleepers, on the ground. */
export function drawStreetRails(g: Phaser.GameObjects.Graphics, points: Pt[], color: number): void {
  const t = buildTrack([points]);
  for (let d = 2; d < t.length; d += 4) {
    const p = pointAt(t, d);
    const nx = -Math.sin(p.angle);
    const ny = Math.cos(p.angle);
    g.lineStyle(1, 0x6b5a48, 0.35);
    g.lineBetween(p.x - nx * 4, p.y - ny * 4, p.x + nx * 4, p.y + ny * 4);
  }
  g.lineStyle(1, color, 0.55);
  g.strokePoints(offsetPath(points, 3).map(vec));
  g.strokePoints(offsetPath(points, -3).map(vec));
}

/** A wheel at (x, y) with a light dot going round (`spin` 0–3): it turns as it rolls. */
function wheel(g: Phaser.GameObjects.Graphics, x: number, y: number, spin: number): void {
  g.fillStyle(WHEEL, 1);
  g.fillCircle(x, y, 2);
  const [sx, sy] = (
    [
      [0, -1],
      [1, 0],
      [0, 1],
      [-1, 0],
    ] as const
  )[spin % 4] ?? [0, 0];
  g.fillStyle(SPOKE, 1);
  g.fillRect(x + sx, y + sy, 1, 1);
}

/** The street view's cart (a head rides on it), centred on (0, 0), in the train's paint. */
export function drawCart(
  g: Phaser.GameObjects.Graphics,
  paint: { body: number; stripe: number },
  spin: number,
): void {
  g.clear();
  g.fillStyle(0x000000, 0.28);
  g.fillEllipse(0, 5, 15, 4);
  g.fillStyle(INK, 1);
  g.fillRoundedRect(-8, -4, 16, 7, 2);
  g.fillStyle(paint.body, 1);
  g.fillRoundedRect(-7, -3, 14, 5, 2);
  g.fillStyle(0xffffff, 0.35);
  g.fillRect(-6, -3, 12, 1);
  g.fillStyle(paint.stripe, 1);
  g.fillRect(-7, 0, 14, 1);
  wheel(g, -4, 3, spin);
  wheel(g, 4, 3, spin);
}

/**
 * One carriage of the little train on the map, centred on (0, 0), seen from the side: the
 * locomotive (a round nose, a headlight, a chimney) or a carriage with windows, on two wheels.
 * `facing` 1 = the nose to the right, -1 = to the left.
 */
export function drawMiniCar(
  g: Phaser.GameObjects.Graphics,
  c: { body: number; stripe: number; detail: number; loco: boolean; facing: 1 | -1; spin: number },
): void {
  g.clear();
  const f = c.facing;
  g.fillStyle(0x000000, 0.25);
  g.fillEllipse(0, 6, 15, 4);
  g.fillStyle(INK, 1);
  g.fillRoundedRect(-8, -6, 16, 10, 3);
  g.fillStyle(c.body, 1);
  g.fillRoundedRect(-7, -5, 14, 8, 2);
  g.fillStyle(c.stripe, 1);
  g.fillRect(-7, 0, 14, 1);
  if (c.loco) {
    // the cab's window at the back, the chimney and the headlight at the front
    g.fillStyle(0xf6f0e2, 1);
    g.fillRect(-4 * f - 2, -4, 4, 3);
    g.fillStyle(c.detail, 1);
    g.fillRect(3 * f - 1, -8, 3, 3);
    g.fillStyle(0xfff3a0, 1);
    g.fillRect(6 * f + (f > 0 ? 0 : -1), -2, 2, 2);
  } else {
    g.fillStyle(0xf6f0e2, 1);
    g.fillRect(-5, -4, 4, 3);
    g.fillRect(1, -4, 4, 3);
  }
  wheel(g, -4, 4, c.spin);
  wheel(g, 4, 4, c.spin);
}
