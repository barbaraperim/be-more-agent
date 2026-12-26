import Phaser from 'phaser';
import type { SaveData } from '../state/save';
import { lineColorHex, paintHex, trainById } from './model';
import { facing, schedule, trainProgress, type Pt } from './network';
import { MAP_TRAIN, mapKey, mapLines, phaseOf, pointBeyond, type MapLine } from './mapLines';
import { loadStreetGrid } from './streetView';
import { drawMiniCar, drawStreetRails, MINI_GAP } from './trackArt';

/**
 * The trem lines Luís built, on the overworld while he walks (docs/transit.md): thin rails
 * along the town's streets (streets.ts) to each station's stop, and the line's train
 * going round on its own, a little toy train with wheels (a locomotive and its carriages, in
 * the train's paints). Metro lines run under the town, so the map shows nothing of them.
 *
 * Rails are on the ground (under everyone); the train is sorted with the characters by its
 * feet. Each stretch is its own Graphics, hidden when off camera, and trains far from the
 * camera are not drawn, so a long network costs little on the Pi.
 */

const MAX_CARS = 4;

interface Piece {
  g: Phaser.GameObjects.Graphics;
  bounds: Phaser.Geom.Rectangle;
}

interface Runner {
  map: MapLine;
  moves: ReturnType<typeof schedule>;
  cars: Phaser.GameObjects.Graphics[];
  colors: { body: number; stripe: number; detail: number };
  phase: number;
  loop: boolean;
  /** The way the noses point (kept while the train runs up or down). */
  facing: 1 | -1;
}

export class OverworldTrains {
  private key = '';
  private lines: MapLine[] = [];
  private pieces: Piece[] = [];
  private runners: Runner[] = [];

  constructor(
    private readonly scene: Phaser.Scene,
    private readonly data: () => Readonly<SaveData>,
    /** Depth of the rails (on the ground, under the characters). */
    private readonly groundDepth: number,
    /** Depth band of the characters: the train sorts with them by its feet. */
    private readonly characterDepth: number,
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

  update(): void {
    if (!this.lines.length) return;
    const view = this.scene.cameras.main.worldView;
    for (const p of this.pieces)
      p.g.setVisible(Phaser.Geom.Intersects.RectangleToRectangle(p.bounds, view));
    const now = Date.now();
    for (const r of this.runners) this.moveTrain(r, now, view);
  }

  destroy(): void {
    this.clear();
    this.lines = [];
  }

  private clear(): void {
    for (const p of this.pieces) p.g.destroy();
    for (const r of this.runners) for (const c of r.cars) c.destroy();
    this.pieces = [];
    this.runners = [];
  }

  private build(map: MapLine): void {
    const { line } = map;
    const color = lineColorHex(line.color);
    map.stretches.forEach((points) => {
      const g = this.scene.add.graphics().setDepth(this.groundDepth);
      drawStreetRails(g, points, color);
      this.pieces.push({ g, bounds: boundsOf(points, 8) });
    });
    // no mark at the stations: each has its stop (the entrance, a canopy over a platform)
    const train = trainById(this.data(), line.trainId);
    const colors = {
      body: train ? paintHex(train.colors.primary) : color,
      stripe: train ? paintHex(train.colors.secondary) : 0xffffff,
      detail: train ? paintHex(train.colors.detail) : 0x2e2a33,
    };
    const count = Math.min(MAX_CARS, 1 + (train?.cars.length ?? 1));
    const cars = Array.from({ length: count }, () => this.scene.add.graphics());
    this.runners.push({
      map,
      moves: schedule(map.track, line.route, MAP_TRAIN.speed, MAP_TRAIN.dwell),
      cars,
      colors,
      phase: phaseOf(line.id),
      // a loop's track closes on itself: carriages wrap round
      loop: line.route !== 'shuttle' && line.stations.length >= 3,
      facing: 1,
    });
  }

  private moveTrain(r: Runner, now: number, view: Phaser.Geom.Rectangle): void {
    const { track } = r.map;
    const { dist, dir, stopped } = trainProgress(r.moves, now + r.phase, MAP_TRAIN.dwell);
    const head = facing(track, dist, dir);
    // far off camera: just hide the carriages
    const near = Phaser.Geom.Rectangle.Contains(
      Phaser.Geom.Rectangle.Inflate(Phaser.Geom.Rectangle.Clone(view), 80, 80),
      head.x,
      head.y,
    );
    // noses point the way the train goes along the street (kept on vertical stretches)
    const dx = Math.cos(head.angle);
    if (Math.abs(dx) > 0.5) r.facing = dx > 0 ? 1 : -1;
    // the locomotive leads: carriages follow behind it along the rails
    r.cars.forEach((car, i) => {
      car.setVisible(near);
      if (!near) return;
      let d = dist - dir * i * MINI_GAP;
      if (r.loop) d = ((d % track.length) + track.length) % track.length;
      const p = pointBeyond(track, d);
      const x = Math.round(p.x);
      const y = Math.round(p.y);
      drawMiniCar(car, {
        ...r.colors,
        loco: i === 0,
        facing: r.facing,
        spin: stopped ? 0 : Math.floor(Math.abs(d) / 3),
      });
      car.setPosition(x, y);
      car.setDepth(this.characterDepth + (y + 6) / 100_000);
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
