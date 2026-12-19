import { at } from './network';
import type Phaser from 'phaser';
import type { InteriorId, SceneryId } from './content';

/**
 * The journey's pixel art, drawn with Graphics (placeholders in the game's flat style; see
 * docs/transit.md for the sprites an artist could draw instead):
 *
 * - the carriage interior, one palette and a few props per interior (wood, metro, library,
 *   restaurant, gothic...), with a hole for the window;
 * - the landscape behind the window, in parallax layers that repeat horizontally (each layer
 *   is drawn once and scrolled), per scenery and per light (day, sunset, night).
 */

type G = Phaser.GameObjects.Graphics;

export const WINDOW = { x: 116, y: 28, w: 168, h: 92 } as const;
export const FLOOR_Y = 206;

export interface InteriorPalette {
  wall: number;
  wallDark: number;
  trim: number;
  floor: number;
  floorDark: number;
  seat: number;
  seatDark: number;
  curtain: number | null;
  lamp: number;
  table: number;
}

export const INTERIORS: Record<InteriorId, InteriorPalette> = {
  wood: {
    wall: 0x7a3b33,
    wallDark: 0x5a2a26,
    trim: 0xc8863f,
    floor: 0x4a2a26,
    floorDark: 0x3a201e,
    seat: 0x6b4a3a,
    seatDark: 0x4a3328,
    curtain: 0xb8403a,
    lamp: 0xffd88a,
    table: 0xd68a4a,
  },
  metro: {
    wall: 0xd8dde4,
    wallDark: 0xb8c0cc,
    trim: 0x8a96a8,
    floor: 0x5a6270,
    floorDark: 0x484f5a,
    seat: 0x3f6fd0,
    seatDark: 0x2f55a0,
    curtain: null,
    lamp: 0xf4fbff,
    table: 0xa8b0bc,
  },
  sleek: {
    wall: 0xeef0f4,
    wallDark: 0xd0d4dc,
    trim: 0xf07a3a,
    floor: 0x6a6e7a,
    floorDark: 0x565a66,
    seat: 0x3a3f4f,
    seatDark: 0x2a2e3a,
    curtain: null,
    lamp: 0xe8f8ff,
    table: 0xc8ccd6,
  },
  bmo: {
    wall: 0x63c5b5,
    wallDark: 0x4aa597,
    trim: 0xd2f5dc,
    floor: 0x2f6f63,
    floorDark: 0x255a50,
    seat: 0xf2c14e,
    seatDark: 0xc89a30,
    curtain: null,
    lamp: 0xd2f5dc,
    table: 0xd6453a,
  },
  library: {
    wall: 0x5a3a2a,
    wallDark: 0x452c20,
    trim: 0xc8a050,
    floor: 0x3a2a22,
    floorDark: 0x2e2019,
    seat: 0x7a2a2a,
    seatDark: 0x5a1f1f,
    curtain: 0x2f5a3a,
    lamp: 0xffe0a0,
    table: 0x8a5a3a,
  },
  restaurant: {
    wall: 0xe9dcb8,
    wallDark: 0xcdbf98,
    trim: 0xa8322c,
    floor: 0x7a4a2e,
    floorDark: 0x603a24,
    seat: 0xa8322c,
    seatDark: 0x80261f,
    curtain: 0xa8322c,
    lamp: 0xffe27a,
    table: 0xf4f1ea,
  },
  panoramic: {
    wall: 0x3f5a7a,
    wallDark: 0x2f4560,
    trim: 0xe0b040,
    floor: 0x2f3a4a,
    floorDark: 0x252e3a,
    seat: 0xe9dcb8,
    seatDark: 0xc8b890,
    curtain: null,
    lamp: 0xfff0c0,
    table: 0xc8863f,
  },
  gothic: {
    wall: 0x3b1a3f,
    wallDark: 0x2a1230,
    trim: 0xb8903a,
    floor: 0x24101f,
    floorDark: 0x1a0b16,
    seat: 0x6a1f33,
    seatDark: 0x4a1524,
    curtain: 0x6a1f33,
    lamp: 0xffc86a,
    table: 0x2a1a22,
  },
  music: {
    wall: 0x2f4a6a,
    wallDark: 0x243a54,
    trim: 0xf2c14e,
    floor: 0x3a2a3a,
    floorDark: 0x2e202e,
    seat: 0xc0603a,
    seatDark: 0x96482c,
    curtain: 0xf07fb8,
    lamp: 0xffe8a0,
    table: 0x8a5a3a,
  },
  cats: {
    wall: 0xf3d9c0,
    wallDark: 0xe0c0a0,
    trim: 0xc89a6a,
    floor: 0x8a6a4a,
    floorDark: 0x705438,
    seat: 0x6f9a8a,
    seatDark: 0x557a6c,
    curtain: 0xf2a7c6,
    lamp: 0xfff0d0,
    table: 0xd6a06a,
  },
};

/** The carriage around the window (walls drawn as four pieces so the window stays open). */
export function drawInterior(g: G, id: InteriorId, w: number, h: number, t = 0): void {
  const p = INTERIORS[id];
  const W = WINDOW;
  g.fillStyle(p.wall, 1);
  g.fillRect(0, 0, w, W.y);
  g.fillRect(0, W.y + W.h, w, h - W.y - W.h);
  g.fillRect(0, W.y, W.x, W.h);
  g.fillRect(W.x + W.w, W.y, w - W.x - W.w, W.h);
  // ceiling band and wainscot
  g.fillStyle(p.wallDark, 1);
  g.fillRect(0, 0, w, 10);
  g.fillRect(0, 140, w, FLOOR_Y - 140);
  g.fillStyle(p.trim, 1);
  g.fillRect(0, 10, w, 2);
  g.fillRect(0, 140, w, 2);
  // window frame with rounded corners
  g.fillStyle(p.trim, 1);
  g.fillRect(W.x - 4, W.y - 4, W.w + 8, 4);
  g.fillRect(W.x - 4, W.y + W.h, W.w + 8, 5);
  g.fillRect(W.x - 4, W.y, 4, W.h);
  g.fillRect(W.x + W.w, W.y, 4, W.h);
  g.fillRect(W.x, W.y, 3, 1);
  g.fillRect(W.x, W.y, 1, 3);
  g.fillRect(W.x + W.w - 3, W.y, 3, 1);
  g.fillRect(W.x + W.w - 1, W.y, 1, 3);
  g.fillRect(W.x, W.y + W.h - 1, 3, 1);
  g.fillRect(W.x, W.y + W.h - 3, 1, 3);
  g.fillRect(W.x + W.w - 3, W.y + W.h - 1, 3, 1);
  g.fillRect(W.x + W.w - 1, W.y + W.h - 3, 1, 3);
  // floor
  g.fillStyle(p.floor, 1);
  g.fillRect(0, FLOOR_Y, w, h - FLOOR_Y);
  g.fillStyle(p.floorDark, 1);
  for (let x = 0; x < w; x += 24) g.fillRect(x, FLOOR_Y, 1, h - FLOOR_Y);
  // ceiling lamp with a soft glow
  g.fillStyle(p.lamp, 0.12);
  g.fillCircle(w / 2, 14, 30);
  g.fillStyle(p.trim, 1);
  g.fillRect(w / 2 - 12, 10, 24, 4);
  g.fillStyle(p.lamp, 1);
  g.fillRect(w / 2 - 9, 14, 18, 3);
  // side lamps
  for (const lx of [40, w - 40]) {
    g.fillStyle(p.lamp, 0.15);
    g.fillCircle(lx, 52, 14);
    g.fillStyle(p.trim, 1);
    g.fillRect(lx - 3, 46, 6, 12);
    g.fillStyle(p.lamp, 1);
    g.fillRect(lx - 2, 48, 4, 6);
  }
  // curtains
  if (p.curtain !== null) {
    g.fillStyle(p.curtain, 1);
    g.fillRect(W.x - 10, W.y - 6, 14, W.h + 18);
    g.fillRect(W.x + W.w - 4, W.y - 6, 14, W.h + 18);
    g.fillStyle(0x000000, 0.18);
    for (const cx of [W.x - 7, W.x - 2, W.x + W.w - 1, W.x + W.w + 4])
      g.fillRect(cx, W.y - 6, 1, W.h + 18);
  }
  // benches: high backs on both sides of the table
  for (const bx of [70, w - 70 - 36]) {
    g.fillStyle(p.seatDark, 1);
    g.fillRoundedRect(bx, 118, 36, 70, 6);
    g.fillStyle(p.seat, 1);
    g.fillRoundedRect(bx + 3, 121, 30, 64, 5);
    g.fillStyle(p.seatDark, 1);
    g.fillRect(bx - 6, 172, 48, 10);
    g.fillRect(bx - 4, 182, 4, FLOOR_Y - 182);
    g.fillRect(bx + 36, 182, 4, FLOOR_Y - 182);
  }
  // table under the window
  g.fillStyle(0x000000, 0.2);
  g.fillRect(w / 2 - 34, 160, 68, 3);
  g.fillStyle(p.table, 1);
  g.fillRect(w / 2 - 36, 150, 72, 8);
  g.fillStyle(0x000000, 0.2);
  g.fillRect(w / 2 - 36, 156, 72, 2);
  g.fillStyle(p.wallDark, 1);
  g.fillRect(w / 2 - 3, 158, 6, FLOOR_Y - 158);
  g.fillRect(w / 2 - 14, FLOOR_Y - 3, 28, 3);
  props(g, id, p, w, t);
}

/** A few props that tell the interiors apart. */
function props(g: G, id: InteriorId, p: InteriorPalette, w: number, t: number): void {
  const W = WINDOW;
  switch (id) {
    case 'wood':
      // a cup of coffee on the table
      g.fillStyle(0xa8322c, 1);
      g.fillRect(w / 2 - 4, 143, 8, 7);
      g.fillRect(w / 2 + 4, 145, 2, 3);
      break;
    case 'metro':
    case 'sleek':
      // grab poles and an LED strip
      g.fillStyle(p.trim, 1);
      for (const x of [34, w - 34]) g.fillRect(x, 12, 2, FLOOR_Y - 12);
      g.fillRect(0, 22, w, 2);
      g.fillStyle(id === 'sleek' ? 0xf07a3a : 0x3f6fd0, 1);
      g.fillRect(0, 136, w, 3);
      break;
    case 'bmo':
      // BMO buttons on the walls
      for (const [x, y] of [
        [30, 90],
        [w - 40, 90],
      ] as const) {
        g.fillStyle(0x2e2a33, 1);
        g.fillRect(x, y + 3, 10, 3);
        g.fillRect(x + 3, y, 3, 10);
        g.fillStyle(0xd6453a, 1);
        g.fillCircle(x + 20, y + 5, 3);
        g.fillStyle(0x3f9a5a, 1);
        g.fillCircle(x + 26, y + 10, 3);
      }
      break;
    case 'library': {
      // bookshelves on both walls
      const spines = [0xa8322c, 0x3f6f9a, 0xe0b040, 0x4a7a3a, 0x8a5aa8, 0xe9dcb8];
      for (const sx of [6, w - 58]) {
        for (let row = 0; row < 3; row++) {
          const y = 66 + row * 22;
          g.fillStyle(p.trim, 1);
          g.fillRect(sx, y + 18, 52, 2);
          for (let i = 0; i < 12; i++) {
            g.fillStyle(at(spines, (i + row * 5 + sx) % spines.length), 1);
            g.fillRect(sx + 2 + i * 4, y + 4 + ((i * 7) % 4), 3, 14 - ((i * 7) % 4));
          }
        }
      }
      // a book open on the table
      g.fillStyle(0xf4f1ea, 1);
      g.fillRect(w / 2 - 9, 146, 18, 4);
      g.fillStyle(0x7a2a2a, 1);
      g.fillRect(w / 2 - 1, 146, 2, 4);
      break;
    }
    case 'restaurant':
      // checked tablecloth, a vase and a lamp
      for (let i = 0; i < 18; i++) {
        g.fillStyle(i % 2 ? 0xa8322c : 0xf4f1ea, 1);
        g.fillRect(w / 2 - 36 + i * 4, 156, 4, 6);
      }
      g.fillStyle(0x3f9a5a, 1);
      g.fillRect(w / 2 - 2, 140, 4, 10);
      g.fillStyle(0xf07fb8, 1);
      g.fillCircle(w / 2, 139, 3);
      break;
    case 'panoramic':
      // glass in the ceiling
      g.fillStyle(0x8fc8f0, 0.5);
      g.fillRect(40, 0, w - 80, 10);
      g.fillStyle(p.trim, 1);
      for (let x = 40; x <= w - 40; x += 40) g.fillRect(x, 0, 2, 10);
      break;
    case 'gothic':
      // candelabra and little gargoyle ornaments
      for (const x of [W.x - 26, W.x + W.w + 22]) {
        g.fillStyle(p.trim, 1);
        g.fillRect(x - 1, 80, 3, 30);
        g.fillRect(x - 8, 80, 17, 2);
        for (const cx of [x - 8, x, x + 8]) {
          g.fillStyle(0xf4f1ea, 1);
          g.fillRect(cx, 72, 2, 8);
          g.fillStyle(0xffc86a, Math.floor(t / 180 + cx) % 3 === 0 ? 0.6 : 1);
          g.fillRect(cx, 69, 2, 3);
        }
      }
      break;
    case 'music': {
      // the record player on a side table, its disc turning
      const x = 26;
      g.fillStyle(0x5a3a2a, 1);
      g.fillRect(x, 120, 34, 20);
      g.fillStyle(0x2e2a33, 1);
      g.fillCircle(x + 17, 116, 10);
      g.fillStyle(0xd6453a, 1);
      g.fillCircle(x + 17 + Math.cos(t / 300) * 4, 116 + Math.sin(t / 300) * 2, 2);
      g.fillStyle(0xe0b040, 1);
      g.fillRect(x + 28, 104, 2, 12);
      break;
    }
    case 'cats':
      // cat beds and a scratching post
      g.fillStyle(0xc0603a, 1);
      g.fillRect(14, 196, 30, 10);
      g.fillStyle(0xf2a7c6, 1);
      g.fillRect(17, 194, 24, 4);
      g.fillStyle(0xd8c8a0, 1);
      g.fillRect(w - 30, 150, 8, 56);
      g.fillStyle(0x8a6a4a, 1);
      g.fillRect(w - 36, 146, 20, 5);
      break;
  }
}

// --- the landscape --------------------------------------------------------------------------------

export type Light = 'day' | 'sunset' | 'night';

interface Sky {
  top: number;
  bottom: number;
  far: number;
  mid: number;
  near: number;
  ground: number;
}

const SKIES: Record<Light, Sky> = {
  day: {
    top: 0x7fbce8,
    bottom: 0xd8ecf4,
    far: 0x9ab8c8,
    mid: 0x5f9a5a,
    near: 0x3f6a3a,
    ground: 0x7aa04a,
  },
  sunset: {
    top: 0x6a4f8a,
    bottom: 0xf2a76a,
    far: 0x8a5a7a,
    mid: 0x5a3f5a,
    near: 0x3a2a3a,
    ground: 0x5a4a3a,
  },
  night: {
    top: 0x141a2e,
    bottom: 0x2e3560,
    far: 0x2a3050,
    mid: 0x1e2440,
    near: 0x141830,
    ground: 0x1a2030,
  },
};

/** Tint a scenery colour per landscape (gothic is always a little purple...). */
function tone(scenery: SceneryId, sky: Sky): Sky {
  if (scenery === 'gothic') return { ...sky, far: 0x4a3a5a, mid: 0x3a2a4a, near: 0x24182e };
  if (scenery === 'europe') return { ...sky, mid: sky === SKIES.day ? 0x6a8a4a : sky.mid };
  return sky;
}

export function drawSky(g: G, light: Light): void {
  const s = SKIES[light];
  const W = WINDOW;
  g.fillGradientStyle(s.top, s.top, s.bottom, s.bottom, 1);
  g.fillRect(W.x, W.y, W.w, W.h);
  if (light === 'night') {
    g.fillStyle(0xffffff, 1);
    for (let i = 0; i < 24; i++)
      g.fillRect(W.x + ((i * 53) % W.w), W.y + ((i * 29) % (W.h / 2)), 1, 1);
    g.fillStyle(0xf4f1d0, 1);
    g.fillCircle(W.x + W.w - 30, W.y + 18, 7);
    g.fillStyle(s.top, 1);
    g.fillCircle(W.x + W.w - 27, W.y + 16, 6);
  } else if (light === 'sunset') {
    g.fillStyle(0xffd27a, 1);
    g.fillCircle(W.x + W.w / 2, W.y + W.h - 26, 11);
  } else {
    g.fillStyle(0xfff6c8, 1);
    g.fillCircle(W.x + 30, W.y + 16, 7);
    g.fillStyle(0xffffff, 0.9);
    for (const [cx, cy] of [
      [60, 14],
      [120, 24],
    ] as const) {
      g.fillEllipse(W.x + cx, W.y + cy, 26, 7);
      g.fillEllipse(W.x + cx + 8, W.y + cy - 3, 14, 6);
    }
  }
}

/** Width of one repeat of a layer (two are drawn side by side and scrolled). */
export const LAYER_W = 336;

/** One parallax layer: 'far', 'mid' or 'near', drawn from x=0 to 2×LAYER_W (seamless). */
export function drawLayer(
  g: G,
  depth: 'far' | 'mid' | 'near',
  scenery: SceneryId,
  light: Light,
): void {
  const s = tone(scenery, SKIES[light]);
  const W = WINDOW;
  const base = W.y + W.h;
  for (let rep = 0; rep < 2; rep++) {
    const o = rep * LAYER_W;
    if (depth === 'far') farLayer(g, o, base, scenery, s, light);
    else if (depth === 'mid') midLayer(g, o, base, scenery, s, light);
    else nearLayer(g, o, base, scenery, s);
  }
}

function farLayer(g: G, o: number, base: number, scenery: SceneryId, s: Sky, light: Light): void {
  g.fillStyle(s.far, 1);
  if (scenery === 'city' || scenery === 'campus') {
    const heights = [26, 40, 18, 52, 30, 44, 22, 36, 48, 28, 34, 20];
    heights.forEach((h, i) => {
      const x = o + i * 28;
      g.fillStyle(s.far, 1);
      g.fillRect(x, base - 18 - h, 24, h + 18);
      if (scenery === 'campus' && i % 4 === 0) {
        g.fillTriangle(x - 2, base - 18 - h, x + 12, base - 30 - h, x + 26, base - 18 - h);
      }
      if (light === 'night') {
        g.fillStyle(0xffe27a, 0.8);
        for (let k = 0; k < 4; k++)
          g.fillRect(x + 4 + ((k * 7) % 16), base - 14 - h + ((k * 11) % Math.max(4, h)), 2, 2);
      }
    });
  } else {
    for (let x = 0; x < LAYER_W; x += 4) {
      const h =
        22 +
        Math.sin((x / LAYER_W) * Math.PI * 4) * 10 +
        Math.sin((x / LAYER_W) * Math.PI * 10) * 4;
      g.fillRect(o + x, base - 14 - h, 4, h + 14);
    }
    if (scenery === 'europe') {
      // a dome and a bell tower on the hills
      g.fillCircle(o + 120, base - 44, 10);
      g.fillRect(o + 110, base - 44, 20, 20);
      g.fillRect(o + 119, base - 58, 2, 6);
      g.fillRect(o + 250, base - 62, 8, 40);
    }
    if (scenery === 'gothic') {
      g.fillRect(o + 200, base - 64, 10, 40);
      g.fillTriangle(o + 198, base - 64, o + 205, base - 80, o + 212, base - 64);
      g.fillRect(o + 216, base - 52, 8, 30);
      g.fillTriangle(o + 214, base - 52, o + 220, base - 64, o + 226, base - 52);
    }
  }
}

function midLayer(g: G, o: number, base: number, scenery: SceneryId, s: Sky, light: Light): void {
  g.fillStyle(s.ground, 1);
  g.fillRect(o, base - 14, LAYER_W, 14);
  for (let i = 0; i < 8; i++) {
    const x = o + i * 42 + ((i * 17) % 13);
    g.fillStyle(s.mid, 1);
    switch (scenery) {
      case 'forest':
        g.fillTriangle(x, base - 12, x + 9, base - 44, x + 18, base - 12);
        g.fillTriangle(x + 20, base - 12, x + 27, base - 34, x + 34, base - 12);
        break;
      case 'europe':
        // cypresses and an umbrella pine
        g.fillEllipse(x + 4, base - 30, 7, 34);
        if (i % 2 === 0) {
          g.fillRect(x + 22, base - 30, 2, 18);
          g.fillEllipse(x + 23, base - 32, 26, 9);
        }
        break;
      case 'fields':
        if (i % 3 === 0) {
          g.fillRect(x + 6, base - 24, 3, 12);
          g.fillCircle(x + 7, base - 28, 8);
        }
        g.fillStyle(0xe0c050, light === 'night' ? 0.3 : 1);
        g.fillRect(x, base - 13, 30, 2);
        break;
      case 'gothic':
        g.fillRect(x + 6, base - 34, 2, 22);
        g.fillRect(x + 2, base - 28, 10, 1);
        g.fillRect(x + 4, base - 32, 6, 1);
        break;
      default:
        // city and campus: houses and round trees
        if (i % 2 === 0) {
          g.fillRect(x, base - 30, 20, 18);
          g.fillTriangle(x - 2, base - 30, x + 10, base - 38, x + 22, base - 30);
          g.fillStyle(light === 'night' ? 0xffe27a : 0xbfe6f5, 1);
          g.fillRect(x + 4, base - 24, 4, 4);
          g.fillRect(x + 12, base - 24, 4, 4);
        } else {
          g.fillRect(x + 8, base - 22, 2, 10);
          g.fillCircle(x + 9, base - 26, 7);
        }
    }
  }
}

function nearLayer(g: G, o: number, base: number, scenery: SceneryId, s: Sky): void {
  g.fillStyle(s.near, 1);
  g.fillRect(o, base - 6, LAYER_W, 6);
  for (let x = 0; x < LAYER_W; x += 56) {
    if (scenery === 'forest') {
      g.fillRect(o + x, base - 70, 8, 70);
    } else if (scenery === 'gothic') {
      for (let k = 0; k < 7; k++) g.fillRect(o + x + k * 6, base - 16, 2, 16);
      g.fillRect(o + x, base - 14, 42, 2);
    } else {
      // catenary poles
      g.fillRect(o + x, base - 60, 3, 60);
      g.fillRect(o + x - 6, base - 58, 15, 2);
    }
  }
  if (scenery !== 'forest' && scenery !== 'gothic') {
    g.fillStyle(s.near, 0.7);
    g.fillRect(o, base - 57, LAYER_W, 1);
  }
}

/** Rain streaks over the window (redrawn per frame). */
export function drawRain(g: G, t: number): void {
  const W = WINDOW;
  g.lineStyle(1, 0xcfe3ec, 0.6);
  for (let i = 0; i < 26; i++) {
    const x = W.x + ((i * 37 + t * 0.25) % W.w);
    const y = W.y + ((i * 23 + t * 0.4) % W.h);
    g.lineBetween(x, y, x - 3, Math.min(W.y + W.h, y + 7));
  }
}

/** A cat curled up asleep (on the bench across), with a little "z". */
export function drawCat(g: G, x: number, y: number, t: number): void {
  g.fillStyle(0x3a3036, 1);
  g.fillEllipse(x, y, 30, 14);
  g.fillCircle(x + 12, y - 4, 7);
  g.fillTriangle(x + 7, y - 9, x + 9, y - 15, x + 12, y - 9);
  g.fillTriangle(x + 13, y - 9, x + 16, y - 15, x + 18, y - 9);
  g.fillRect(x - 18, y + 2, 14, 3);
  const breathe = Math.sin(t / 500);
  g.fillStyle(0xf4f1ea, 0.8 + breathe * 0.2);
  g.fillRect(x + 22, y - 18 - breathe * 2, 4, 1);
  g.fillRect(x + 25, y - 18 - breathe * 2, 1, 3);
  g.fillRect(x + 22, y - 16 - breathe * 2, 4, 1);
}

/** The mysterious passenger: a hatted silhouette. */
export function drawPassenger(g: G, x: number, alpha: number): void {
  g.fillStyle(0x2a2833, alpha);
  g.fillRect(x - 9, 128, 18, 56);
  g.fillCircle(x, 120, 8);
  g.fillRect(x - 13, 112, 26, 3);
  g.fillRect(x - 8, 102, 16, 10);
  g.fillStyle(0xffe27a, alpha);
  g.fillRect(x - 3, 119, 2, 1);
  g.fillRect(x + 2, 119, 2, 1);
}
