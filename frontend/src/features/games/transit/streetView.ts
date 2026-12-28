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
import { at, buildTrack, pointAt, type Track } from './network';
import { platformPoint, wayBetween } from './mapLines';
import { setStreetGrid, streetGrid, streetGridFromTiled } from './streets';
import { drawCart, drawStreetRails } from './trackArt';

/**
 * The journey's street view (docs/transit.md): the real overworld seen simply, thin rails in
 * the line's colour along the streets and, instead of the train, Luís's head on a little cart
 * with wheels (Babi's on a second cart behind him when she travels with him), facing the way
 * they go, the camera following. Only trem legs are seen from the street: a metro runs under
 * the town (its rails are not drawn, and the journey stays inside on its legs).
 *
 * Everything lives in the journey scene (which runs over the paused map), so it never depends
 * on the map underneath. The overworld's layers are built the first time this view is shown.
 * It follows the same clock as the view from inside (`progressAt`), so switching is seamless.
 */

const INK = 0x2e2a33;
const CREAM = 0xf6f0e2;
/** The distance between the two carts along the way (px). */
const RIDER_GAP = 20;

/** Who rides (their looks, as in the carriage). */
export interface Riders {
  outfit: OutfitId;
  accessories: AccessoryId[];
  /** Babi's looks when she travels with Luís, else null. */
  babi: { outfit: OutfitId; crown: boolean } | null;
}

interface Rider {
  head: Character;
  cart: Phaser.GameObjects.Graphics;
}

interface Piece {
  /** Index into plan.legs. */
  leg: number;
  points: { x: number; y: number }[];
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

/** Call from the journey scene's `preload()`: the overworld map, unless already loaded. */
export function preloadStreetView(scene: Phaser.Scene): void {
  if (scene.cache.tilemap.exists(OVERWORLD_MAP.key)) {
    for (const t of OVERWORLD_MAP.tilesets)
      if (!scene.textures.exists(t.key)) scene.load.image(t.key, t.url);
    return;
  }
  preloadTiledMap(scene, OVERWORLD_MAP);
}

export class StreetView {
  private built = false;
  private visible = false;
  private layers: TileLayer[] = [];
  private objects: Phaser.GameObjects.GameObject[] = [];
  private riders: Rider[] = [];
  private readonly pieces: Piece[];
  private readonly track: Track;
  private mapW = 0;
  private mapH = 0;

  constructor(
    private readonly scene: Phaser.Scene,
    private readonly plan: JourneyPlan,
    private readonly reduced: boolean,
    private readonly who: Riders,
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
    for (const r of this.riders) {
      r.head.setVisible(on);
      r.cart.setVisible(on);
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
    const leg = this.pieces[stretch]?.leg ?? 0;
    const from = this.track.stops[stretch] ?? 0;
    const to = this.track.stops[stretch + 1] ?? from;
    const head = from + (to - from) * t;
    const front = pointAt(this.track, head);
    this.scene.cameras.main.centerOn(Math.round(front.x), Math.round(front.y));
    this.moveRiders(head, leg, elapsed, t > 0 && t < 1);
  }

  destroy(): void {
    for (const l of this.layers) l.destroy();
    for (const o of this.objects) o.destroy();
    for (const r of this.riders) {
      r.head.destroy();
      r.cart.destroy();
    }
    this.layers = [];
    this.objects = [];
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
    // the journey's bottom bar (progress, controls) stays readable over the map
    this.objects.push(
      scene.add
        .rectangle(0, FLOOR_Y, width, height - FLOOR_Y, INK, 0.85)
        .setOrigin(0)
        .setScrollFactor(0)
        .setDepth(40),
    );
    const rails = scene.add.graphics().setDepth(-80);
    for (const piece of this.pieces) {
      const leg = this.plan.legs[piece.leg];
      // a metro leg runs under the town: no rails on the street (the view is off there anyway)
      if (leg && leg.kind !== 'metro') drawStreetRails(rails, piece.points, leg.color);
    }
    this.objects.push(rails);
    this.drawStations();
    this.makeRiders();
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

  /** Luís's head on a little cart (and Babi's behind him, when she is along). */
  private makeRiders(): void {
    const who = this.who;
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
    // the carts wear the chosen train's paint; only the rails keep the line's colour
    const train = this.plan.legs[leg]?.train;
    const paint = train
      ? { body: paintHex(train.colors.primary), stripe: paintHex(train.colors.secondary) }
      : { body: 0xffffff, stripe: INK };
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
      drawCart(r.cart, paint, this.reduced ? 0 : Math.floor(d / 3));
      r.cart.setPosition(x, y - bob);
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
