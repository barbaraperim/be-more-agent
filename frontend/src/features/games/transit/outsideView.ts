import Phaser from 'phaser';
import type { AccessoryId, OutfitId } from '../characters/types';
import { createTiledMap, preloadTiledMap, type TileLayer } from '../core/tiled';
import { Character } from '../entities/Character';
import type { Direction } from '../overworld/world';
import { OVERWORLD_MAP, UI_FONT } from '../overworld/config';
import type { JourneyPlan } from './journey';
import { FLOOR_Y } from './journeyArt';
import { progressAt } from './journey';
import { paintHex, stationById, stationName } from './model';
import { at, buildTrack, offsetPath, pointAt, type Pt, type Track } from './network';
import { platformPoint, wayBetween } from './mapLines';
import { setStreetGrid, streetGrid, streetGridFromTiled } from './streets';
import { CAR_GAP, CAR_L, drawCar, drawViaduct, drawXray } from './trackArt';

/**
 * The journey seen from outside (docs/transit.md): the real overworld, the way drawn over it
 * and the train crossing it, the camera following. A trem line is an elevated track (a viaduct
 * with pillars and a shadow, the train casting one too); a metro line runs under the town, so
 * the town dims and BMO shows its route in X-ray (a glowing line, the train glowing through).
 *
 * Everything lives in the journey scene (which runs over the paused map), so it never depends
 * on the map underneath. The overworld's layers are built the first time this view is shown.
 * It follows the same clock as the view from inside (`progressAt`), so switching is seamless.
 *
 * The street view is the same map seen simply: thin rails in the line's colour along the
 * streets and, instead of the train, Luís's head on a little cart with wheels (Babi's behind
 * him when she travels with him), facing the way they go.
 */

const INK = 0x2e2a33;
const CREAM = 0xf6f0e2;
const MAX_CARS = 4;
/** Street view: the distance between the two carts along the way (px). */
const RIDER_GAP = 20;

/** Who rides in the street view (their looks, as in the carriage). */
export interface Riders {
  outfit: OutfitId;
  accessories: AccessoryId[];
  /** Babi's looks when she travels with Luís, else null. */
  babi: { outfit: OutfitId; crown: boolean } | null;
}

export type OutsideMode = 'outside' | 'street';

interface Rider {
  head: Character;
  cart: Phaser.GameObjects.Graphics;
}

/**
 * Reads the town's streets from the overworld's map (once loaded) so BMO Transit's ways
 * follow them (streets.ts). Cheap after the first time.
 */
export function loadStreetGrid(scene: Phaser.Scene): void {
  if (streetGrid()) return;
  const cached = scene.cache.tilemap.get(OVERWORLD_MAP.key) as { data?: unknown } | undefined;
  const grid = cached?.data ? streetGridFromTiled(cached.data) : null;
  if (grid) setStreetGrid(grid);
}

interface Piece {
  /** Index into plan.legs. */
  leg: number;
  points: { x: number; y: number }[];
}

/** Call from the journey scene's `preload()`: the overworld map, unless already loaded. */
export function preloadOutside(scene: Phaser.Scene): void {
  if (scene.cache.tilemap.exists(OVERWORLD_MAP.key)) {
    for (const t of OVERWORLD_MAP.tilesets)
      if (!scene.textures.exists(t.key)) scene.load.image(t.key, t.url);
    return;
  }
  preloadTiledMap(scene, OVERWORLD_MAP);
}

export class OutsideView {
  private built = false;
  private visible = false;
  private mode: OutsideMode = 'outside';
  private above: Phaser.GameObjects.Graphics | null = null;
  private street: Phaser.GameObjects.Graphics | null = null;
  private riders: Rider[] = [];
  private ridersColor = -1;
  private layers: TileLayer[] = [];
  private objects: Phaser.GameObjects.GameObject[] = [];
  private dim!: Phaser.GameObjects.Rectangle;
  private glow: Phaser.GameObjects.Graphics | null = null;
  private cars: Phaser.GameObjects.Container[] = [];
  private carsLeg = -1;
  private readonly pieces: Piece[];
  private readonly track: Track;
  /** Each stretch as its own track (the metro's pulses run along them). */
  private readonly pieceTracks: Track[];
  private mapW = 0;
  private mapH = 0;

  constructor(
    private readonly scene: Phaser.Scene,
    private readonly plan: JourneyPlan,
    private readonly reduced: boolean,
    private readonly who: Riders | null = null,
  ) {
    loadStreetGrid(scene);
    // One piece per stretch (station to station), in pixels, tagged with its leg.
    const pieces: Piece[] = [];
    plan.legs.forEach((leg, li) => {
      for (let i = 0; i + 1 < leg.stations.length; i++) {
        const a = stationById(at(leg.stations, i));
        const b = stationById(at(leg.stations, i + 1));
        if (!a || !b) continue;
        pieces.push({ leg: li, points: wayBetween(platformPoint(a.id), platformPoint(b.id)) });
      }
    });
    this.pieces = pieces;
    this.track = buildTrack(pieces.map((p) => p.points));
    this.pieceTracks = pieces.map((p) => buildTrack([p.points]));
  }

  get isVisible(): boolean {
    return this.visible;
  }

  /** The view shown (outside or street), or null when hidden. */
  get shown(): OutsideMode | null {
    return this.visible ? this.mode : null;
  }

  /**
   * Shows it in a mode, or hides it (null), building the map the first time. The camera
   * follows while shown.
   */
  show(mode: OutsideMode | null): void {
    const on = mode !== null;
    if (on && !this.built) this.build();
    if (mode) this.mode = mode;
    if (on && mode === 'street' && !this.riders.length) this.makeRiders();
    this.visible = on;
    const street = on && this.mode === 'street';
    for (const l of this.layers) l.setVisible(on && l.layer.name !== 'Collisions');
    for (const o of this.objects)
      (o as unknown as Phaser.GameObjects.Components.Visible).setVisible(on);
    this.above?.setVisible(on && !street);
    this.glow?.setVisible(on && !street);
    this.street?.setVisible(street);
    for (const c of this.cars) c.setVisible(on && !street);
    for (const r of this.riders) {
      r.head.setVisible(street);
      r.cart.setVisible(street);
    }
    const cam = this.scene.cameras.main;
    if (on) cam.setBounds(0, 0, this.mapW, this.mapH);
    else {
      cam.removeBounds();
      cam.setScroll(0, 0);
    }
  }

  update(elapsed: number): void {
    if (!this.visible) return;
    const { stretch, t } = progressAt(this.plan, elapsed);
    const piece = this.pieces[stretch];
    const leg = piece?.leg ?? 0;
    if (leg !== this.carsLeg) this.makeCars(leg);
    const from = this.track.stops[stretch] ?? 0;
    const to = this.track.stops[stretch + 1] ?? from;
    const head = from + (to - from) * t;
    const metro = this.plan.legs[leg]?.kind !== 'trem';
    const front = pointAt(this.track, head);
    this.scene.cameras.main.centerOn(Math.round(front.x), Math.round(front.y));
    if (this.mode === 'street') {
      this.dim.setAlpha(0);
      this.moveRiders(head, leg, elapsed, t < 1 && t > 0);
      return;
    }
    this.cars.forEach((car, i) => {
      const p = pointAt(this.track, Math.max(0, head - i * (CAR_L + CAR_GAP)));
      car.setPosition(Math.round(p.x), Math.round(p.y));
      car.setRotation(p.angle);
    });
    // the metro's X-ray: the town dims, bright pulses run along the way
    this.dim.setAlpha(metro ? 0.55 : 0);
    this.drawGlow(elapsed);
  }

  destroy(): void {
    for (const l of this.layers) l.destroy();
    for (const o of this.objects) o.destroy();
    for (const c of this.cars) c.destroy(true);
    for (const r of this.riders) {
      r.head.destroy();
      r.cart.destroy();
    }
    this.layers = [];
    this.objects = [];
    this.cars = [];
    this.riders = [];
  }

  // --- building ------------------------------------------------------------------------------

  private build(): void {
    this.built = true;
    const scene = this.scene;
    const tiled = createTiledMap(scene, OVERWORLD_MAP, { insertNull: true });
    this.mapW = tiled.map.widthInPixels;
    this.mapH = tiled.map.heightInPixels;
    for (const layer of tiled.layers.values()) {
      layer.setDepth(-100);
      this.layers.push(layer);
    }
    const { width, height } = scene.scale;
    this.dim = scene.add
      .rectangle(0, 0, width, height, 0x0a1020, 1)
      .setOrigin(0)
      .setScrollFactor(0)
      .setDepth(-90)
      .setAlpha(0);
    this.objects.push(this.dim);
    // the journey's bottom bar (progress, controls) stays readable over the map
    this.objects.push(
      scene.add
        .rectangle(0, FLOOR_Y, width, height - FLOOR_Y, INK, 0.85)
        .setOrigin(0)
        .setScrollFactor(0)
        .setDepth(40),
    );

    this.above = scene.add.graphics().setDepth(-80);
    this.street = scene.add.graphics().setDepth(-80);
    for (const piece of this.pieces) {
      const leg = this.plan.legs[piece.leg];
      if (!leg) continue;
      if (leg.kind === 'trem') drawViaduct(this.above, piece.points, leg.color);
      else drawXray(this.above, piece.points, leg.color);
      drawStreetRails(this.street, piece.points, leg.color);
    }
    this.glow = scene.add.graphics().setDepth(-79);
    this.objects.push(this.above, this.street, this.glow);
    this.drawStations();
  }

  /** Every station on the way: a white disc ringed in its line's colour, and its name. */
  private drawStations(): void {
    const scene = this.scene;
    const g = scene.add.graphics().setDepth(-70);
    this.objects.push(g);
    const seq = [this.plan.from, ...this.plan.stops.map((s) => s.station)];
    seq.forEach((id, i) => {
      const s = stationById(id);
      if (!s) return;
      const p = platformPoint(s.id);
      const piece = this.pieces[Math.min(i, this.pieces.length - 1)];
      const color = this.plan.legs[piece?.leg ?? 0]?.color ?? 0xffffff;
      const transfer = i > 0 && this.plan.stops[i - 1]?.transferTo !== null;
      const r = transfer || i === 0 || i === seq.length - 1 ? 6 : 5;
      g.fillStyle(INK, 1);
      g.fillCircle(p.x, p.y, r + 1);
      g.fillStyle(color, 1);
      g.fillCircle(p.x, p.y, r);
      g.fillStyle(0xffffff, 1);
      g.fillCircle(p.x, p.y, r - 2);
      const label = scene.add
        .bitmapText(0, 0, UI_FONT.key, stationName(id), UI_FONT.size)
        .setTint(INK)
        .setDepth(-69);
      label.setPosition(Math.round(p.x - label.width / 2), Math.round(p.y - r - 14));
      g.fillStyle(CREAM, 0.92);
      g.fillRoundedRect(label.x - 3, label.y - 1, label.width + 6, 12, 3);
      this.objects.push(label);
    });
  }

  /** The train seen from above, in its own colours: one container per carriage. */
  private makeCars(legIndex: number): void {
    for (const c of this.cars) c.destroy(true);
    this.cars = [];
    this.carsLeg = legIndex;
    const leg = this.plan.legs[legIndex];
    if (!leg) return;
    const elevated = leg.kind === 'trem';
    const body = paintHex(leg.train.colors.primary);
    const stripe = paintHex(leg.train.colors.secondary);
    const detail = paintHex(leg.train.colors.detail);
    const count = Math.min(MAX_CARS, 1 + leg.train.cars.length);
    for (let i = 0; i < count; i++) {
      const g = this.scene.add.graphics();
      drawCar(g, { body, stripe, detail, front: i === 0, elevated });
      const c = this.scene.add.container(0, 0, [g]).setDepth(-60 - i * 0.01);
      if (!elevated) c.setAlpha(0.9);
      c.setVisible(this.visible && this.mode !== 'street');
      this.cars.push(c);
    }
  }

  /** Street view: Luís's head on a little cart (and Babi's behind him, when she is along). */
  private makeRiders(): void {
    const who = this.who;
    if (!who) return;
    try {
      const luis = new Character(this.scene, 0, 0, 'luis', { outfit: who.outfit, facing: 'right' });
      for (const a of luis.accessories)
        luis.setAccessoryVisible(a.id, who.accessories.includes(a.id));
      const heads = [luis];
      if (who.babi) {
        const babi = new Character(this.scene, 0, 0, 'babi', {
          outfit: who.babi.outfit,
          facing: 'right',
        });
        babi.setAccessoryVisible('crown', who.babi.crown);
        heads.push(babi);
      }
      this.riders = heads.map((head, i) => {
        head.setPose('head', 'right');
        head.depthBase = -58 - i * 0.1;
        const cart = this.scene.add.graphics().setDepth(-58.5 - i * 0.1);
        return { head, cart };
      });
    } catch (err) {
      // Sprites missing (should not happen: the map loaded them): the street stays empty.
      console.warn('[transit] could not make the riders', err);
      this.riders = [];
    }
  }

  private moveRiders(head: number, leg: number, elapsed: number, moving: boolean): void {
    const color = this.plan.legs[leg]?.color ?? 0xffffff;
    const bob = moving && !this.reduced ? Math.floor(elapsed / 110) % 2 : 0;
    this.riders.forEach((r, i) => {
      const d = Math.max(0, head - i * RIDER_GAP);
      const p = pointAt(this.track, d);
      const x = Math.round(p.x);
      const y = Math.round(p.y);
      const dir = headingOf(p.angle);
      if (r.head.facing !== dir) r.head.setPose('head', dir);
      // the sprite's origin is its feet: the head's 13 rows sit on the cart
      r.head.setPosition(x, y + 8 - bob);
      const spin = this.reduced ? 0 : Math.floor(d / 3) % 4;
      if (color !== this.ridersColor || moving || i === 0) drawCart(r.cart, color, spin);
      r.cart.setPosition(x, y - bob);
    });
    this.ridersColor = color;
  }

  /** Metro only: little bright pulses running along the route (static with reduced motion). */
  private drawGlow(elapsed: number): void {
    const g = this.glow;
    if (!g) return;
    g.clear();
    const step = 28;
    const shift = this.reduced ? 0 : (elapsed / 18) % step;
    let base = 0;
    this.pieces.forEach((piece, i) => {
      const sub = this.pieceTracks[i];
      if (!sub) return;
      if (this.plan.legs[piece.leg]?.kind !== 'trem') {
        g.fillStyle(0xffffff, 0.85);
        for (let d = (shift + base) % step; d < sub.length; d += step) {
          const p = pointAt(sub, d);
          g.fillCircle(p.x, p.y, 1.5);
        }
      }
      base += sub.length;
    });
  }
}

/** Which way a head looks, by the direction of travel (radians). */
function headingOf(angle: number): Direction {
  const dx = Math.cos(angle);
  const dy = Math.sin(angle);
  if (Math.abs(dx) >= Math.abs(dy)) return dx >= 0 ? 'right' : 'left';
  return dy >= 0 ? 'down' : 'up';
}

/** The street view's way: two thin rails in the line's colour and faint sleepers. */
function drawStreetRails(g: Phaser.GameObjects.Graphics, points: Pt[], color: number): void {
  const vec = (p: Pt) => new Phaser.Math.Vector2(p.x, p.y);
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

/** A little cart in the line's colour, centred on (0, 0), with two turning wheels. */
function drawCart(g: Phaser.GameObjects.Graphics, color: number, spin: number): void {
  g.clear();
  g.fillStyle(0x000000, 0.28);
  g.fillEllipse(0, 5, 15, 4);
  g.fillStyle(INK, 1);
  g.fillRoundedRect(-8, -4, 16, 7, 2);
  g.fillStyle(color, 1);
  g.fillRoundedRect(-7, -3, 14, 5, 2);
  g.fillStyle(0xffffff, 0.35);
  g.fillRect(-6, -3, 12, 1);
  for (const wx of [-4, 4]) {
    g.fillStyle(0x28282e, 1);
    g.fillCircle(wx, 3, 2);
    // a light dot going round: the wheel turns
    const [sx, sy] = (
      [
        [0, -1],
        [1, 0],
        [0, 1],
        [-1, 0],
      ] as const
    )[spin] ?? [0, 0];
    g.fillStyle(0xc8c8c8, 1);
    g.fillRect(wx + sx, 3 + sy, 1, 1);
  }
}
