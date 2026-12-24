import Phaser from 'phaser';
import type { SaveData } from '../state/save';
import { lineColorHex, paintHex, trainById } from './model';
import { facing, pointAt, schedule, trainProgress, type Pt } from './network';
import {
  isUnderTrack,
  MAP_TRAIN,
  mapKey,
  mapLines,
  phaseOf,
  pointBeyond,
  type MapLine,
} from './mapLines';
import { loadStreetGrid } from './outsideView';
import { CAR_GAP, CAR_L, drawCar, drawViaduct } from './trackArt';

/**
 * The trem lines Luís built, on the overworld while he walks (docs/transit.md): elevated
 * tracks over the town's streets (streets.ts), a platform at each station and the line's train going round on its
 * own. Metro lines run under the town, so the map shows nothing of them.
 *
 * The viaduct is drawn above the roofs and below the prompts. When Luís walks under it, it
 * turns see-through so he never disappears. Each stretch is its own Graphics, hidden when off
 * camera, so a long network costs little on the Pi.
 */

const SEE_THROUGH = 0.4;
const MAX_CARS = 4;

interface Piece {
  g: Phaser.GameObjects.Graphics;
  bounds: Phaser.Geom.Rectangle;
}

interface Runner {
  map: MapLine;
  moves: ReturnType<typeof schedule>;
  cars: Phaser.GameObjects.Container[];
  phase: number;
  loop: boolean;
}

export class OverworldTrains {
  private key = '';
  private lines: MapLine[] = [];
  private pieces: Piece[] = [];
  private runners: Runner[] = [];
  private alpha = 1;
  private sinceCheck = 0;
  private under = false;

  constructor(
    private readonly scene: Phaser.Scene,
    private readonly data: () => Readonly<SaveData>,
    private readonly depth: number,
    private readonly hero: () => Pt | undefined,
  ) {
    loadStreetGrid(scene);
    this.refresh();
  }

  /** Redraws when the network changed (call after the app closes; cheap otherwise). */
  refresh(): void {
    const key = mapKey(this.data());
    if (key === this.key) return;
    this.key = key;
    this.clear();
    this.lines = mapLines(this.data().transit.lines);
    for (const map of this.lines) this.build(map);
  }

  update(delta: number): void {
    if (!this.lines.length) return;
    const view = this.scene.cameras.main.worldView;
    for (const p of this.pieces)
      p.g.setVisible(Phaser.Geom.Intersects.RectangleToRectangle(p.bounds, view));

    // see-through while Luís is under a track (checked a few times a second)
    this.sinceCheck += delta;
    if (this.sinceCheck > 120) {
      this.sinceCheck = 0;
      const p = this.hero();
      this.under = p !== undefined && isUnderTrack(this.lines, p);
    }
    const target = this.under ? SEE_THROUGH : 1;
    this.alpha += (target - this.alpha) * Math.min(1, delta / 120);
    for (const p of this.pieces) p.g.setAlpha(this.alpha);

    const now = Date.now();
    for (const r of this.runners) this.moveTrain(r, now, view);
  }

  destroy(): void {
    this.clear();
    this.lines = [];
  }

  private clear(): void {
    for (const p of this.pieces) p.g.destroy();
    for (const r of this.runners) for (const c of r.cars) c.destroy(true);
    this.pieces = [];
    this.runners = [];
  }

  private build(map: MapLine): void {
    const { line } = map;
    const color = lineColorHex(line.color);
    map.stretches.forEach((points) => {
      const g = this.scene.add.graphics().setDepth(this.depth);
      drawViaduct(g, points, color);
      this.pieces.push({ g, bounds: boundsOf(points, 16) });
    });
    // a round platform at each station (round, so it sits well where the line turns)
    const g = this.scene.add.graphics().setDepth(this.depth + 0.5);
    const seen = new Set<string>();
    for (const stop of map.track.stops) {
      const p = pointAt(map.track, stop);
      const k = `${Math.round(p.x)},${Math.round(p.y)}`;
      if (seen.has(k)) continue;
      seen.add(k);
      g.fillStyle(0x000000, 0.22);
      g.fillCircle(p.x + 3, p.y + 7, 13);
      g.fillStyle(0x2e2a33, 1);
      g.fillCircle(p.x, p.y, 14);
      g.fillStyle(color, 1);
      g.fillCircle(p.x, p.y, 13);
      g.fillStyle(0xe9e2d4, 1);
      g.fillCircle(p.x, p.y, 10);
      g.lineStyle(1, 0xc9c0b0, 1);
      g.strokeCircle(p.x, p.y, 6);
    }
    const all = map.stretches.flat();
    this.pieces.push({ g, bounds: boundsOf(all, 20) });

    const train = trainById(this.data(), line.trainId);
    const body = train ? paintHex(train.colors.primary) : color;
    const stripe = train ? paintHex(train.colors.secondary) : 0xffffff;
    const detail = train ? paintHex(train.colors.detail) : 0x2e2a33;
    const count = Math.min(MAX_CARS, 1 + (train?.cars.length ?? 1));
    const cars = Array.from({ length: count }, (_, i) => {
      const cg = this.scene.add.graphics();
      drawCar(cg, { body, stripe, detail, front: i === 0, elevated: true });
      return this.scene.add.container(0, 0, [cg]).setDepth(this.depth + 1 - i * 0.01);
    });
    this.runners.push({
      map,
      moves: schedule(map.track, line.route, MAP_TRAIN.speed, MAP_TRAIN.dwell),
      cars,
      phase: phaseOf(line.id),
      // a loop's track closes on itself: carriages wrap round
      loop: line.route !== 'shuttle' && line.stations.length >= 3,
    });
  }

  private moveTrain(r: Runner, now: number, view: Phaser.Geom.Rectangle): void {
    const { track } = r.map;
    const { dist, dir } = trainProgress(r.moves, now + r.phase, MAP_TRAIN.dwell);
    const head = facing(track, dist, dir);
    // far off camera: just park the carriages out of sight
    const near = Phaser.Geom.Rectangle.Contains(
      Phaser.Geom.Rectangle.Inflate(Phaser.Geom.Rectangle.Clone(view), 120, 120),
      head.x,
      head.y,
    );
    r.cars.forEach((car, i) => {
      car.setVisible(near);
      if (!near) return;
      // centred on the stop when it waits, so no carriage hangs far past the end
      const offset = ((r.cars.length - 1) / 2 - i) * (CAR_L + CAR_GAP);
      let d = dist + dir * offset;
      if (r.loop) d = ((d % track.length) + track.length) % track.length;
      const p = pointBeyond(track, d);
      const a = r.loop || (d >= 0 && d <= track.length) ? facing(track, d, dir).angle : head.angle;
      car.setPosition(Math.round(p.x), Math.round(p.y));
      car.setRotation(a);
      car.setAlpha(this.alpha);
    });
  }
}

function boundsOf(points: readonly Pt[], pad: number): Phaser.Geom.Rectangle {
  let x0 = Infinity;
  let y0 = Infinity;
  let x1 = -Infinity;
  let y1 = -Infinity;
  for (const p of points) {
    x0 = Math.min(x0, p.x);
    y0 = Math.min(y0, p.y);
    x1 = Math.max(x1, p.x);
    y1 = Math.max(y1, p.y);
  }
  return new Phaser.Geom.Rectangle(x0 - pad, y0 - pad, x1 - x0 + pad * 2, y1 - y0 + pad * 2);
}
