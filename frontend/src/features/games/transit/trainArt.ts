import { at } from './network';
import type Phaser from 'phaser';
import { CARS, DECORATIONS, EFFECTS } from './content';
import { paintHex, type TrainSpec } from './model';

/**
 * Trains in side view, composed from modules at draw time (no image per combination): one
 * locomotive per model, one body per carriage style, a decoration layer and an effect layer,
 * all painted with the train's three colours. Drawn with Graphics rectangles on a pixel grid
 * (`s` screen pixels per art pixel), so any paint, carriage count or decoration just works.
 *
 * The art is a placeholder in the game's flat pixel style; docs/transit.md lists the sprites
 * an artist could draw to replace each module (the layout here is the spec).
 */

type G = Phaser.GameObjects.Graphics;

export const ART = {
  /** Art pixels. */
  locoWidth: 32,
  carWidth: 28,
  gap: 2,
  height: 18,
} as const;

const WINDOW = 0xbfe6f5;
const WINDOW_SHINE = 0xeaf8ff;
const DARK = 0x2a2833;
const WHEEL = 0x2e2a33;
const WHEEL_HUB = 0x8a8794;
const LAMP = 0xffe27a;

interface Pen {
  r(x: number, y: number, w: number, h: number, color: number, alpha?: number): void;
}

function pen(g: G, ox: number, oy: number, s: number, flip: boolean, width: number): Pen {
  return {
    r(x, y, w, h, color, alpha = 1) {
      const px = flip ? width - x - w : x;
      g.fillStyle(color, alpha);
      g.fillRect(ox + px * s, oy + y * s, w * s, h * s);
    },
  };
}

/** Total width in art pixels. */
export function trainArtWidth(spec: Pick<TrainSpec, 'cars'>): number {
  return ART.locoWidth + spec.cars.length * (ART.carWidth + ART.gap);
}

function wheels(p: Pen, x: number, w: number, tMs: number): void {
  const spots = w > 30 ? [4, 12, w - 12, w - 5] : [4, 10, w - 10, w - 4];
  const turn = Math.floor(tMs / 120) % 2;
  for (const cx of spots) {
    p.r(x + cx - 2, 15, 4, 3, WHEEL);
    p.r(x + cx - 1 + turn, 16, 1, 1, WHEEL_HUB);
  }
}

function coupler(p: Pen, x: number): void {
  p.r(x, 13, ART.gap, 1, DARK);
}

// --- locomotives ----------------------------------------------------------------------------------

function classicLoco(p: Pen, x: number, c: Colors, tMs: number): void {
  p.r(x + 1, 14, 30, 1, c.detail);
  // cab
  p.r(x + 1, 3, 10, 11, c.primary);
  p.r(x, 2, 12, 2, c.secondary);
  p.r(x + 3, 5, 6, 4, WINDOW);
  p.r(x + 3, 5, 2, 1, WINDOW_SHINE);
  // boiler
  p.r(x + 11, 7, 16, 7, c.primary);
  p.r(x + 11, 7, 16, 1, c.secondary);
  for (const bx of [14, 19, 24]) p.r(x + bx, 7, 1, 7, c.detail);
  // chimney and dome
  p.r(x + 22, 3, 3, 4, DARK);
  p.r(x + 21, 2, 5, 1, DARK);
  p.r(x + 16, 5, 3, 2, c.detail);
  // front
  p.r(x + 27, 8, 2, 2, LAMP);
  p.r(x + 27, 10, 3, 4, c.secondary);
  p.r(x + 29, 12, 2, 2, c.detail);
  p.r(x + 30, 13, 2, 2, c.detail);
  wheels(p, x, 30, tMs);
}

function metroLoco(p: Pen, x: number, c: Colors, tMs: number): void {
  p.r(x, 2, 28, 12, c.primary);
  p.r(x + 28, 3, 2, 11, c.primary);
  p.r(x + 30, 5, 1, 9, c.primary);
  p.r(x, 2, 28, 1, c.secondary);
  // windscreen
  p.r(x + 25, 4, 4, 5, WINDOW);
  p.r(x + 29, 5, 1, 4, WINDOW);
  p.r(x + 26, 4, 1, 2, WINDOW_SHINE);
  // windows and doors
  p.r(x + 3, 4, 7, 5, WINDOW);
  p.r(x + 15, 4, 7, 5, WINDOW);
  p.r(x + 11, 4, 3, 10, DARK);
  p.r(x + 12, 5, 1, 3, WINDOW);
  p.r(x, 10, 31, 2, c.secondary);
  p.r(x, 13, 31, 1, c.detail);
  p.r(x + 29, 11, 2, 1, LAMP);
  wheels(p, x, 30, tMs);
}

function bulletLoco(p: Pen, x: number, c: Colors, tMs: number): void {
  // body with a long sloped nose
  p.r(x, 3, 20, 11, c.primary);
  for (let i = 0; i < 12; i++) {
    const top = 3 + Math.floor(i * 0.7);
    p.r(x + 20 + i, top, 1, 14 - top, c.primary);
  }
  p.r(x, 3, 22, 1, c.secondary);
  // cockpit glass along the slope
  for (let i = 0; i < 6; i++) p.r(x + 21 + i, 4 + Math.floor(i * 0.7), 1, 2, WINDOW);
  // stripe following the nose
  p.r(x, 10, 32, 2, c.secondary);
  p.r(x, 12, 32, 1, c.detail);
  for (const wx of [3, 8, 13]) p.r(x + wx, 5, 3, 3, WINDOW);
  p.r(x + 30, 12, 2, 1, LAMP);
  wheels(p, x, 30, tMs);
}

function bmoLoco(p: Pen, x: number, c: Colors, tMs: number): void {
  p.r(x + 1, 1, 29, 13, c.primary);
  p.r(x + 1, 1, 29, 1, c.secondary);
  // the screen face
  p.r(x + 13, 3, 14, 8, c.secondary);
  const blink = Math.floor(tMs / 2400) % 12 === 0;
  p.r(x + 16, 5, 2, blink ? 1 : 2, DARK);
  p.r(x + 22, 5, 2, blink ? 1 : 2, DARK);
  p.r(x + 17, 8, 6, 1, DARK);
  p.r(x + 18, 9, 4, 1, 0x2d6b4f);
  // buttons: D-pad, red and green dots
  p.r(x + 4, 5, 5, 1, DARK);
  p.r(x + 6, 3, 1, 5, DARK);
  p.r(x + 4, 9, 2, 2, c.detail);
  p.r(x + 8, 10, 2, 2, 0x3f9a5a);
  p.r(x + 1, 14, 29, 1, DARK);
  p.r(x + 29, 9, 2, 2, LAMP);
  wheels(p, x, 30, tMs);
}

// --- carriages ------------------------------------------------------------------------------------

type Colors = { primary: number; secondary: number; detail: number };

function carBody(p: Pen, x: number, c: Colors, style: string, tMs: number): void {
  const W = ART.carWidth;
  switch (style) {
    case 'metro':
      p.r(x, 2, W, 12, c.primary);
      p.r(x, 2, W, 1, c.secondary);
      p.r(x + 2, 4, 9, 5, WINDOW);
      p.r(x + 17, 4, 9, 5, WINDOW);
      p.r(x + 12, 4, 4, 10, DARK);
      p.r(x + 13, 5, 2, 3, WINDOW);
      p.r(x, 10, W, 2, c.secondary);
      break;
    case 'bullet':
      p.r(x, 3, W, 11, c.primary);
      p.r(x, 3, W, 1, c.secondary);
      for (const wx of [2, 7, 12, 17, 22]) p.r(x + wx, 5, 3, 3, WINDOW);
      p.r(x, 10, W, 2, c.secondary);
      break;
    case 'panoramic':
      p.r(x, 7, W, 7, c.primary);
      p.r(x + 1, 2, W - 2, 6, WINDOW);
      p.r(x + 1, 2, W - 2, 1, WINDOW_SHINE);
      for (const bx of [7, 14, 21]) p.r(x + bx, 2, 1, 6, c.detail);
      p.r(x, 7, W, 1, c.secondary);
      break;
    case 'library': {
      p.r(x, 3, W, 11, c.primary);
      p.r(x - 1, 2, W + 2, 1, c.secondary);
      const spines = [0xa8322c, 0x3f6f9a, 0xe0b040, 0x4a7a3a, 0x8a5aa8];
      for (const wx of [2, 15]) {
        p.r(x + wx, 5, 11, 5, 0xf3e6c8);
        for (let i = 0; i < 9; i++)
          p.r(x + wx + 1 + i, 6 + (i % 2), 1, 4 - (i % 2), at(spines, i % 5));
      }
      break;
    }
    case 'restaurant':
      p.r(x, 3, W, 11, c.primary);
      p.r(x - 1, 2, W + 2, 1, c.secondary);
      for (const wx of [2, 10, 18]) {
        p.r(x + wx, 5, 7, 5, WINDOW);
        p.r(x + wx + 3, 5, 1, 2, LAMP);
        for (let i = 0; i < 7; i++) p.r(x + wx + i, 9, 1, 1, i % 2 ? 0xd6453a : 0xf4f1ea);
      }
      break;
    case 'gothic':
      p.r(x, 4, W, 10, c.primary);
      p.r(x - 1, 3, W + 2, 1, c.secondary);
      for (const sx of [1, 7, 13, 19, 25]) p.r(x + sx, 1, 1, 2, c.detail);
      for (const wx of [3, 11, 19]) {
        p.r(x + wx, 6, 6, 5, 0x2a1830);
        p.r(x + wx + 1, 5, 4, 1, 0x2a1830);
        p.r(x + wx + 2, 8 + (Math.floor(tMs / 300 + wx) % 2), 1, 1, LAMP);
      }
      break;
    case 'music': {
      p.r(x, 3, W, 11, c.primary);
      p.r(x - 1, 2, W + 2, 1, c.secondary);
      p.r(x + 2, 5, 9, 5, WINDOW);
      // the record player: a turning disc
      p.r(x + 15, 5, 9, 5, 0x3a2a22);
      p.r(x + 17, 6, 5, 3, DARK);
      p.r(x + 19 + (Math.floor(tMs / 200) % 2), 7, 1, 1, 0xd6453a);
      break;
    }
    case 'cats':
      p.r(x, 3, W, 11, c.primary);
      p.r(x - 1, 2, W + 2, 1, c.secondary);
      for (const wx of [2, 15]) {
        p.r(x + wx, 5, 11, 5, WINDOW);
        // a cat silhouette sitting at the window
        p.r(x + wx + 4, 7, 4, 3, DARK);
        p.r(x + wx + 4, 6, 1, 1, DARK);
        p.r(x + wx + 7, 6, 1, 1, DARK);
      }
      break;
    default:
      // passenger
      p.r(x, 3, W, 11, c.primary);
      p.r(x - 1, 2, W + 2, 1, c.secondary);
      for (const wx of [2, 8, 14, 20]) {
        p.r(x + wx, 5, 5, 4, WINDOW);
        p.r(x + wx, 5, 1, 1, WINDOW_SHINE);
      }
  }
  p.r(x, 14, W, 1, c.detail);
  wheels(p, x, W, tMs);
}

// --- decorations and effects ------------------------------------------------------------------------

function decorate(p: Pen, x: number, w: number, look: string, c: Colors): void {
  switch (look) {
    case 'stripe':
      p.r(x + 1, 12, w - 2, 1, c.detail);
      break;
    case 'stars':
      for (const sx of [5, w - 7]) {
        p.r(x + sx, 11, 3, 1, 0xf2c14e);
        p.r(x + sx + 1, 10, 1, 3, 0xf2c14e);
      }
      break;
    case 'hearts':
      for (const sx of [6, w - 8]) {
        p.r(x + sx, 10, 1, 1, 0xe0567f);
        p.r(x + sx + 2, 10, 1, 1, 0xe0567f);
        p.r(x + sx, 11, 3, 1, 0xe0567f);
        p.r(x + sx + 1, 12, 1, 1, 0xe0567f);
      }
      break;
    case 'cats':
      for (const sx of [6, w - 9]) {
        p.r(x + sx, 11, 4, 2, DARK);
        p.r(x + sx, 10, 1, 1, DARK);
        p.r(x + sx + 3, 10, 1, 1, DARK);
      }
      break;
    case 'notes':
      for (const sx of [6, w - 8]) {
        p.r(x + sx, 12, 2, 1, DARK);
        p.r(x + sx + 1, 10, 1, 2, DARK);
        p.r(x + sx + 2, 10, 1, 1, DARK);
      }
      break;
    case 'leaves':
      for (const sx of [5, 12, w - 8]) {
        p.r(x + sx, 11, 2, 1, 0x4a7a3a);
        p.r(x + sx + 1, 10, 2, 1, 0x6f9a48);
      }
      break;
    case 'bmo':
      for (const sx of [5, w - 10]) {
        p.r(x + sx, 10, 5, 3, 0xd2f5dc);
        p.r(x + sx + 1, 11, 1, 1, DARK);
        p.r(x + sx + 3, 11, 1, 1, DARK);
      }
      break;
  }
}

/** Smoke, sparkles or bubbles, animated from the time (no state, no tweens). */
function effect(
  g: G,
  look: string,
  ox: number,
  oy: number,
  s: number,
  spec: TrainSpec,
  width: number,
  flip: boolean,
  tMs: number,
): void {
  if (look === 'none') return;
  const chimney = spec.model === 'classic' ? 23 : 26;
  const fx = (x: number) => ox + (flip ? width - x : x) * s;
  const locoX = width - ART.locoWidth;
  if (look === 'smoke') {
    for (let i = 0; i < 4; i++) {
      const u = (((tMs / 1400 + i / 4) % 1) + 1) % 1;
      const r = (1.5 + u * 3) * s;
      g.fillStyle(0xe8e4ea, 0.85 * (1 - u));
      g.fillCircle(fx(locoX + chimney - u * 10), oy + (2 - u * 10) * s, r);
    }
  } else if (look === 'sparkles') {
    for (let i = 0; i < 6; i++) {
      const phase = (tMs / 500 + i * 1.7) % 3;
      if (phase > 1) continue;
      const x = ((i * 37) % Math.max(1, width - 4)) + 2;
      const y = (i * 5) % 10;
      g.fillStyle(0xfff3a0, 1 - phase);
      g.fillRect(fx(x) - s, oy + y * s, 3 * s, s);
      g.fillRect(fx(x), oy + (y - 1) * s, s, 3 * s);
    }
  } else if (look === 'bubbles') {
    for (let i = 0; i < 5; i++) {
      const u = (((tMs / 1800 + i / 5) % 1) + 1) % 1;
      const x = ((i * 53) % Math.max(1, width - 6)) + 3;
      g.lineStyle(Math.max(1, s / 2), 0xbfe6f5, 1 - u);
      g.strokeCircle(fx(x), oy + (2 - u * 12) * s, (1 + u) * s);
    }
  }
}

/**
 * Draws a train facing right (locomotive at the right end) with its top-left at (x, y).
 * `flip` faces it left. Returns its size in screen pixels.
 */
export function drawTrain(
  g: G,
  spec: TrainSpec,
  x: number,
  y: number,
  s: number,
  opts: { tMs?: number; flip?: boolean } = {},
): { width: number; height: number } {
  const tMs = opts.tMs ?? 0;
  const flip = opts.flip ?? false;
  const width = trainArtWidth(spec);
  const p = pen(g, x, y, s, flip, width);
  const c: Colors = {
    primary: paintHex(spec.colors.primary),
    secondary: paintHex(spec.colors.secondary),
    detail: paintHex(spec.colors.detail),
  };
  const decoration = DECORATIONS.find((d) => d.id === spec.decoration)?.look ?? 'none';
  let cx = 0;
  // Carriages from the back (left) to the front, the last one coupled to the locomotive.
  [...spec.cars].reverse().forEach((id) => {
    const style = CARS.find((car) => car.id === id)?.style ?? 'passenger';
    carBody(p, cx, c, style, tMs);
    decorate(p, cx, ART.carWidth, decoration, c);
    coupler(p, cx + ART.carWidth);
    cx += ART.carWidth + ART.gap;
  });
  const draw = { classic: classicLoco, metro: metroLoco, bullet: bulletLoco, bmo: bmoLoco }[
    spec.model
  ];
  draw(p, cx, c, tMs);
  if (spec.model !== 'bmo') decorate(p, cx, 24, decoration, c);
  const look = EFFECTS.find((e) => e.id === spec.effect)?.look ?? 'none';
  effect(g, look, x, y, s, spec, width, flip, tMs);
  return { width: width * s, height: ART.height * s };
}
