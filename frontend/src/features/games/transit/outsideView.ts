import Phaser from 'phaser';
import { createTiledMap, preloadTiledMap, type TileLayer } from '../core/tiled';
import { OVERWORLD_MAP, UI_FONT } from '../overworld/config';
import type { JourneyPlan } from './journey';
import { FLOOR_Y } from './journeyArt';
import { progressAt } from './journey';
import { paintHex, stationById, stationName } from './model';
import { at, buildTrack, octiPath, offsetPath, pointAt, type Track } from './network';

/**
 * The journey seen from outside (docs/transit.md): the real overworld, the way drawn over it
 * and the train crossing it, the camera following. A trem line is an elevated track (a viaduct
 * with pillars and a shadow, the train casting one too); a metro line runs under the town, so
 * the town dims and BMO shows its route in X-ray (a glowing line, the train glowing through).
 *
 * Everything lives in the journey scene (which runs over the paused map), so it never depends
 * on the map underneath. The overworld's layers are built the first time this view is shown.
 * It follows the same clock as the view from inside (`progressAt`), so switching is seamless.
 */

const TILE = 16;
const INK = 0x2e2a33;
const CREAM = 0xf6f0e2;
/** Top-down carriage size (px) and the gap between carriages. */
const CAR_L = 20;
const CAR_W = 9;
const CAR_GAP = 2;
const MAX_CARS = 4;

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

const px = (p: { x: number; y: number }) => ({
  x: p.x * TILE + TILE / 2,
  y: p.y * TILE + TILE / 2,
});

export class OutsideView {
  private built = false;
  private visible = false;
  private layers: TileLayer[] = [];
  private objects: Phaser.GameObjects.GameObject[] = [];
  private dim!: Phaser.GameObjects.Rectangle;
  private glow!: Phaser.GameObjects.Graphics;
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
  ) {
    // One piece per stretch (station to station), in pixels, tagged with its leg.
    const pieces: Piece[] = [];
    plan.legs.forEach((leg, li) => {
      for (let i = 0; i + 1 < leg.stations.length; i++) {
        const a = stationById(at(leg.stations, i));
        const b = stationById(at(leg.stations, i + 1));
        if (!a || !b) continue;
        pieces.push({ leg: li, points: octiPath(a, b).map(px) });
      }
    });
    this.pieces = pieces;
    this.track = buildTrack(pieces.map((p) => p.points));
    this.pieceTracks = pieces.map((p) => buildTrack([p.points]));
  }

  get isVisible(): boolean {
    return this.visible;
  }

  /** Shows or hides it (building the map the first time). The camera follows while shown. */
  setVisible(on: boolean): void {
    if (on && !this.built) this.build();
    this.visible = on;
    for (const l of this.layers) l.setVisible(on && l.layer.name !== 'Collisions');
    for (const o of this.objects)
      (o as unknown as Phaser.GameObjects.Components.Visible).setVisible(on);
    for (const c of this.cars) c.setVisible(on);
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
    this.cars.forEach((car, i) => {
      const p = pointAt(this.track, Math.max(0, head - i * (CAR_L + CAR_GAP)));
      car.setPosition(Math.round(p.x), Math.round(p.y));
      car.setRotation(p.angle);
    });
    const front = pointAt(this.track, head);
    this.scene.cameras.main.centerOn(Math.round(front.x), Math.round(front.y));
    // the metro's X-ray: the town dims, bright pulses run along the way
    this.dim.setAlpha(metro ? 0.55 : 0);
    this.drawGlow(elapsed);
  }

  destroy(): void {
    for (const l of this.layers) l.destroy();
    for (const o of this.objects) o.destroy();
    for (const c of this.cars) c.destroy(true);
    this.layers = [];
    this.objects = [];
    this.cars = [];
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

    const track = scene.add.graphics().setDepth(-80);
    for (const piece of this.pieces) {
      const leg = this.plan.legs[piece.leg];
      if (!leg) continue;
      if (leg.kind === 'trem') drawViaduct(track, piece.points, leg.color);
      else drawXray(track, piece.points, leg.color);
    }
    this.objects.push(track);
    this.glow = scene.add.graphics().setDepth(-79);
    this.objects.push(this.glow);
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
      const p = px(s);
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
      c.setVisible(this.visible);
      this.cars.push(c);
    }
  }

  /** Metro only: little bright pulses running along the route (static with reduced motion). */
  private drawGlow(elapsed: number): void {
    const g = this.glow;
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

const vec = (p: { x: number; y: number }) => new Phaser.Math.Vector2(p.x, p.y);

/** An elevated track: shadow, pillars, a grey deck with sleepers, two rails, coloured edges. */
function drawViaduct(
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
function drawXray(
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
function drawCar(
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
