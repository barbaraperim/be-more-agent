import Phaser from 'phaser';
import { buildTrack, offsetPath, pointAt } from './network';

/**
 * How BMO Transit's ways and trains look from above, on the overworld: shared by the journey's
 * view from outside and by the trem lines drawn on the map while Luís walks (docs/transit.md).
 */

const INK = 0x2e2a33;
/** Top-down carriage size (px) and the gap between carriages. */
export const CAR_L = 20;
export const CAR_W = 9;
export const CAR_GAP = 2;

const vec = (p: { x: number; y: number }) => new Phaser.Math.Vector2(p.x, p.y);

/** An elevated track: shadow, pillars, a grey deck with sleepers, two rails, coloured edges. */
export function drawViaduct(
  g: Phaser.GameObjects.Graphics,
  points: { x: number; y: number }[],
  color: number,
): void {
  const shadow = points.map((p) => ({ x: p.x + 3, y: p.y + 7 }));
  g.lineStyle(10, 0x000000, 0.22);
  g.strokePoints(shadow.map(vec));
  // pillars every few tiles
  const t = buildTrack([points]);
  for (let d = 12; d < t.length; d += 44) {
    const p = pointAt(t, d);
    g.fillStyle(0x6c6670, 1);
    g.fillRect(Math.round(p.x) - 2, Math.round(p.y), 4, 7);
    g.fillStyle(0x4a4550, 1);
    g.fillRect(Math.round(p.x) - 2, Math.round(p.y) + 6, 4, 1);
  }
  g.lineStyle(10, color, 1);
  g.strokePoints(points.map(vec));
  g.lineStyle(8, 0x9a949c, 1);
  g.strokePoints(points.map(vec));
  // sleepers
  for (let d = 2; d < t.length; d += 5) {
    const p = pointAt(t, d);
    const nx = -Math.sin(p.angle);
    const ny = Math.cos(p.angle);
    g.lineStyle(1, 0x6b5a48, 1);
    g.lineBetween(p.x - nx * 3, p.y - ny * 3, p.x + nx * 3, p.y + ny * 3);
  }
  g.lineStyle(1, 0x3c3840, 1);
  g.strokePoints(offsetPath(points, 2).map(vec));
  g.strokePoints(offsetPath(points, -2).map(vec));
}

/** A metro line in BMO's X-ray: a soft wide glow and a bright core in the line's colour. */
export function drawXray(
  g: Phaser.GameObjects.Graphics,
  points: { x: number; y: number }[],
  color: number,
): void {
  g.lineStyle(11, color, 0.22);
  g.strokePoints(points.map(vec));
  g.lineStyle(6, color, 0.45);
  g.strokePoints(points.map(vec));
  g.lineStyle(2, 0xffffff, 0.9);
  g.strokePoints(points.map(vec));
}

/** One carriage from above, pointing right (+x), centred on (0, 0). */
export function drawCar(
  g: Phaser.GameObjects.Graphics,
  c: { body: number; stripe: number; detail: number; front: boolean; elevated: boolean },
): void {
  const x = -CAR_L / 2;
  const y = -CAR_W / 2;
  if (c.elevated) {
    g.fillStyle(0x000000, 0.25);
    g.fillRoundedRect(x + 2, y + 5, CAR_L, CAR_W, 2);
  } else {
    g.fillStyle(0xffffff, 0.18);
    g.fillRoundedRect(x - 2, y - 2, CAR_L + 4, CAR_W + 4, 4);
  }
  g.fillStyle(INK, 1);
  g.fillRoundedRect(x - 1, y - 1, CAR_L + 2, CAR_W + 2, 3);
  g.fillStyle(c.body, 1);
  g.fillRoundedRect(x, y, CAR_L, CAR_W, 2);
  g.fillStyle(c.stripe, 1);
  g.fillRect(x + 2, -1, CAR_L - 4, 2);
  g.fillStyle(c.detail, 1);
  for (let wx = x + 3; wx < x + CAR_L - 3; wx += 4) {
    g.fillRect(wx, y + 1, 2, 1);
    g.fillRect(wx, y + CAR_W - 2, 2, 1);
  }
  if (c.front) {
    g.fillStyle(0xfff3a0, 1);
    g.fillRect(x + CAR_L - 2, y + 2, 1, 2);
    g.fillRect(x + CAR_L - 2, y + CAR_W - 4, 1, 2);
  }
}
