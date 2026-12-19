import { at } from '../network';
import type Phaser from 'phaser';
import { eroded } from '../../anomalies/model';
import { CITY } from '../content';
import {
  availableStations,
  lineColorHex,
  newStations,
  paintHex,
  stationById,
  trainById,
} from '../model';
import {
  buildTrack,
  linePairs,
  schedule,
  sharedOffsets,
  stretchPath,
  trainAt,
  transferStations,
  type Pt,
  type RouteLeg,
} from '../network';
import type { LineSave } from '../save';
import { C, text, textWidth, type AppContext } from './kit';

/**
 * The schematic map (Minha Rede, Embarcar): a cream sheet with a river and parks, stations as
 * white dots (interchanges bigger), lines in straight and 45° strokes running side by side
 * where they share a stretch, and each line's train gliding along, pausing at stations.
 * A static layer is redrawn only when the state changes; the trains are redrawn per frame.
 */

export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface MapState {
  /** Line to highlight (others are dimmed), or null. */
  highlight: string | null;
  /** Focused station (D-pad), or null. */
  cursor: string | null;
  /** A line being drawn: its stations so far and colour; `closed` for a loop. */
  draft: { stations: string[]; color: number; closed: boolean } | null;
  /** A journey to show (Embarcar): its legs drawn on top. */
  route: { legs: RouteLeg[]; colors: Map<string, number> } | null;
  /** Hide lines that are not part of the draft (the draft is the only thing in colour). */
  focusDraft: boolean;
  /** The railway anomaly, presentation only: a stretch loses its colour, a name its letters. */
  anomaly: { lineId: string; pair: [string, string]; station: string; t: number } | null;
}

const LINE_W = 4;
const SPEED = 0.04; // px per ms
const DWELL = 650;

export class NetworkMap {
  private readonly root: Phaser.GameObjects.Container;
  private readonly statics: Phaser.GameObjects.Graphics;
  private readonly trains: Phaser.GameObjects.Graphics;
  private readonly top: Phaser.GameObjects.Graphics;
  private labels: Phaser.GameObjects.GameObject[] = [];
  private state: MapState = {
    highlight: null,
    cursor: null,
    draft: null,
    route: null,
    focusDraft: false,
    anomaly: null,
  };
  private tracks: {
    line: LineSave;
    track: ReturnType<typeof buildTrack>;
    moves: ReturnType<typeof schedule>;
    color: number;
    phase: number;
  }[] = [];
  private readonly offFrame: () => void;
  private time = 0;

  constructor(
    private readonly ctx: AppContext,
    private readonly rect: Rect,
    parent: Phaser.GameObjects.Container,
  ) {
    const { scene } = ctx;
    this.root = scene.add.container(0, 0);
    parent.add(this.root);
    this.statics = scene.add.graphics();
    this.trains = scene.add.graphics();
    this.top = scene.add.graphics();
    this.root.add([this.statics, this.trains, this.top]);
    this.offFrame = ctx.onFrame((dt) => {
      this.time += dt;
      this.drawTrains();
    });
    this.redraw();
  }

  set(patch: Partial<MapState>): void {
    this.state = { ...this.state, ...patch };
    this.redraw();
  }

  get current(): Readonly<MapState> {
    return this.state;
  }

  /** Station centre in screen pixels. */
  pos(id: string): Pt {
    const s = stationById(id);
    return this.project(s ? s.x : 0, s ? s.y : 0);
  }

  /** Overworld tiles to screen pixels: the whole town, squashed, centred in the rect. */
  project(tx: number, ty: number): Pt {
    const { x, y, w, h } = this.rect;
    const top = 8;
    const bottom = 12;
    const cityH = CITY.height * CITY.squashY;
    const k = Math.min((w - 16) / CITY.width, (h - top - bottom) / cityH);
    const ox = x + (w - CITY.width * k) / 2;
    const oy = y + top + (h - top - bottom - cityH * k) / 2;
    return { x: Math.round(ox + tx * k), y: Math.round(oy + ty * CITY.squashY * k) };
  }

  destroy(): void {
    this.offFrame();
    this.root.destroy(true);
  }

  // --- drawing ------------------------------------------------------------------------------------

  private redraw(): void {
    const d = this.ctx.data();
    const g = this.statics;
    const { x, y, w, h } = this.rect;
    g.clear();
    this.labels.forEach((l) => l.destroy());
    this.labels = [];
    // the sheet and, faintly, the town itself: streets, the Villa's heart, woods, campus
    g.fillStyle(C.map, 1);
    g.fillRect(x, y, w, h);
    this.drawCity(g);

    const stations = availableStations(d);
    const open = new Set(stations.map((s) => s.id));
    const lines = d.transit.lines
      .map((l) => ({ ...l, stations: l.stations.filter((s) => open.has(s)) }))
      .filter((l) => l.stations.length >= 2);
    const offsets = sharedOffsets(lines, LINE_W + 1);
    const pos = (id: string) => this.pos(id);
    const { highlight, draft, route, focusDraft, anomaly } = this.state;
    const dimOthers = highlight !== null || route !== null || (draft !== null && focusDraft);

    this.tracks = [];
    lines.forEach((line, idx) => {
      const color = lineColorHex(line.color);
      const stretches = linePairs(line).map(([a, b]) => {
        const key = a < b ? `${a}|${b}` : `${b}|${a}`;
        return stretchPath(a, b, pos, offsets.get(`${line.id}|${key}`) ?? 0);
      });
      const dim = (dimOthers && line.id !== highlight) || !line.active;
      linePairs(line).forEach(([a, b], i) => {
        const broken =
          anomaly &&
          anomaly.lineId === line.id &&
          ((anomaly.pair[0] === a && anomaly.pair[1] === b) ||
            (anomaly.pair[0] === b && anomaly.pair[1] === a));
        if (broken) {
          this.dashed(g, at(stretches, i), 0x9a96a0, 1 - anomaly.t * 0.5, true);
        } else {
          this.stroke(g, at(stretches, i), color, dim ? 0.25 : 1, line.active ? LINE_W : 2);
        }
      });
      if (line.active) {
        const track = buildTrack(stretches);
        this.tracks.push({
          line,
          track,
          moves: schedule(track, line.route, SPEED, DWELL),
          color,
          phase: idx * 1700,
        });
      }
      // the terminus ticks, metro-map style, for open lines
      if (line.route === 'shuttle' && !dim) {
        const firstStretch = at(stretches, 0);
        const lastStretch = at(stretches, stretches.length - 1);
        for (const end of [at(firstStretch, 0), at(lastStretch, lastStretch.length - 1)]) {
          g.fillStyle(color, 1);
          g.fillRect(end.x - 1, end.y - 1, 3, 3);
        }
      }
    });

    if (route) {
      for (const leg of route.legs) {
        const color = route.colors.get(leg.lineId) ?? C.ink;
        for (let i = 0; i + 1 < leg.stations.length; i++) {
          this.stroke(
            g,
            stretchPath(at(leg.stations, i), at(leg.stations, i + 1), pos, 0),
            color,
            1,
            LINE_W + 2,
          );
        }
      }
    }

    if (draft && draft.stations.length) {
      const pairs: [string, string][] = [];
      for (let i = 0; i + 1 < draft.stations.length; i++)
        pairs.push([at(draft.stations, i), at(draft.stations, i + 1)]);
      if (draft.closed && draft.stations.length >= 3)
        pairs.push([at(draft.stations, draft.stations.length - 1), at(draft.stations, 0)]);
      for (const [a, b] of pairs)
        this.stroke(g, stretchPath(a, b, pos, 0), draft.color, 1, LINE_W + 1);
      const last = at(draft.stations, draft.stations.length - 1);
      const cur = this.state.cursor;
      if (cur && cur !== last && !draft.closed)
        this.dashed(g, stretchPath(last, cur, pos, 0), draft.color, 0.8, false);
    }

    // stations
    const transfers = transferStations(lines.filter((l) => l.active));
    const fresh = new Set(newStations(d));
    const routeStations = new Set(route?.legs.flatMap((l) => l.stations) ?? []);
    const draftStations = new Set(draft?.stations ?? []);
    for (const s of stations) {
      const p = this.pos(s.id);
      const big = transfers.has(s.id);
      const r = big ? 6 : 4;
      const faded = route !== null && !routeStations.has(s.id);
      g.fillStyle(C.ink, faded ? 0.4 : 1);
      g.fillCircle(p.x, p.y, r + 2);
      g.fillStyle(0xffffff, 1);
      g.fillCircle(p.x, p.y, r);
      if (big) {
        g.fillStyle(C.ink, 1);
        g.fillCircle(p.x, p.y, 2);
      }
      if (draftStations.has(s.id) && draft) {
        g.fillStyle(draft.color, 1);
        g.fillCircle(p.x, p.y, 2);
        if (draft.stations[0] === s.id) {
          // the first station, where a loop closes
          g.lineStyle(1, draft.color, 1);
          g.strokeCircle(p.x, p.y, r + 4);
        }
      }
      if (fresh.has(s.id)) {
        g.fillStyle(C.red, 1);
        g.fillCircle(p.x + r + 2, p.y - r - 1, 2);
      }
      // label: below, or above near the bottom edge
      let name = s.label;
      if (anomaly && anomaly.station === s.id) name = eroded(name, anomaly.t);
      const tw = textWidth(this.ctx.scene, name);
      const below = p.y < this.rect.y + this.rect.h - 24;
      const ly = below ? p.y + r + 3 : p.y - r - 15;
      const lx = Math.round(
        Math.min(Math.max(p.x - tw / 2, this.rect.x + 2), this.rect.x + this.rect.w - tw - 2),
      );
      g.fillStyle(C.map, 0.85);
      g.fillRect(lx - 1, ly + 1, tw + 2, 11);
      const t = text(this.ctx.scene, lx, ly, name, faded ? C.disabled : C.ink);
      this.root.add(t);
      this.labels.push(t);
    }
    this.root.bringToTop(this.trains);
    this.root.bringToTop(this.top);
    this.drawTop();
    this.drawTrains();
  }

  /** The town under the lines (content.ts `CITY`), in pale map colours. */
  private drawCity(g: Phaser.GameObjects.Graphics): void {
    const p = (tx: number, ty: number) => this.project(tx, ty);
    const rect = (r: readonly [number, number, number, number], color: number) => {
      const a = p(r[0], r[1]);
      const b = p(r[0] + r[2], r[1] + r[3]);
      g.fillStyle(color, 1);
      g.fillRoundedRect(a.x, a.y, b.x - a.x, b.y - a.y, 4);
    };
    rect(CITY.woods, C.woods);
    rect(CITY.campus, C.campus);
    rect(CITY.field, C.park);
    g.fillStyle(C.park, 1);
    g.beginPath();
    CITY.park.forEach(([tx, ty], i) => {
      const q = p(tx, ty);
      if (i === 0) g.moveTo(q.x, q.y);
      else g.lineTo(q.x, q.y);
    });
    g.closePath();
    g.fillPath();
    for (const [cx, cy, rx, ry] of CITY.water) {
      const c = p(cx, cy);
      const e = p(cx + rx, cy + ry);
      g.fillStyle(C.river, 1);
      g.fillEllipse(c.x, c.y, Math.max(3, (e.x - c.x) * 2), Math.max(3, (e.y - c.y) * 2));
    }
    g.lineStyle(3, C.road, 1);
    for (const [x1, y1, x2, y2] of CITY.roads) {
      const a = p(x1, y1);
      const b = p(x2, y2);
      g.lineBetween(a.x, a.y, b.x, b.y);
    }
  }

  /** The cursor ring (redrawn on its own so it can pulse). */
  private drawTop(): void {
    const g = this.top;
    g.clear();
    const cur = this.state.cursor;
    if (!cur) return;
    const p = this.pos(cur);
    const pulse = this.ctx.host.reducedMotion()
      ? 0
      : Math.round((Math.sin(this.time / 160) + 1) * 1.2);
    g.lineStyle(2, C.ink, 1);
    g.strokeCircle(p.x, p.y, 10 + pulse);
    g.lineStyle(2, C.focus, 1);
    g.strokeCircle(p.x, p.y, 9 + pulse);
  }

  private drawTrains(): void {
    const g = this.trains;
    g.clear();
    this.drawTop();
    const d = this.ctx.data();
    const { highlight, route, draft, focusDraft } = this.state;
    for (const { line, track, moves, color, phase } of this.tracks) {
      if (draft && focusDraft) continue;
      const dim = (highlight !== null && line.id !== highlight) || route !== null;
      const own = trainById(d, line.trainId);
      const body = own ? paintHex(own.colors.primary) : color;
      const p = trainAt(track, moves, this.time + phase, DWELL);
      this.marker(
        g,
        p.x,
        p.y,
        p.angle,
        body,
        color,
        dim ? 0.35 : 1,
        own ? Math.min(3, own.cars.length) : 1,
      );
    }
  }

  /** A train on the map: a little capsule per carriage, in the train's paint, outlined in the line's colour. */
  private marker(
    g: Phaser.GameObjects.Graphics,
    x: number,
    y: number,
    a: number,
    body: number,
    outline: number,
    alpha: number,
    cars: number,
  ): void {
    const cos = Math.cos(a);
    const sin = Math.sin(a);
    const len = 6 + cars * 3;
    const hw = 3;
    const corner = (dx: number, dy: number) => ({
      x: x + dx * cos - dy * sin,
      y: y + dx * sin + dy * cos,
    });
    const pts = [
      corner(-len / 2, -hw),
      corner(len / 2, -hw),
      corner(len / 2, hw),
      corner(-len / 2, hw),
    ];
    g.fillStyle(C.ink, alpha);
    quad(g, pts);
    const inner = [
      corner(-len / 2 + 1, -hw + 1),
      corner(len / 2 - 1, -hw + 1),
      corner(len / 2 - 1, hw - 1),
      corner(-len / 2 + 1, hw - 1),
    ];
    g.fillStyle(body, alpha);
    quad(g, inner);
    const nose = corner(len / 2 - 2, 0);
    g.fillStyle(outline, alpha);
    g.fillRect(nose.x - 1, nose.y - 1, 2, 2);
  }

  private stroke(
    g: Phaser.GameObjects.Graphics,
    pts: Pt[],
    color: number,
    alpha: number,
    width: number,
  ): void {
    g.lineStyle(width, color, alpha);
    for (let i = 0; i + 1 < pts.length; i++)
      g.lineBetween(at(pts, i).x, at(pts, i).y, at(pts, i + 1).x, at(pts, i + 1).y);
    g.fillStyle(color, alpha);
    for (const p of pts) g.fillCircle(p.x, p.y, width / 2);
  }

  /** A dashed stroke (preview of the next stretch, or the anomaly's colourless gap). */
  private dashed(
    g: Phaser.GameObjects.Graphics,
    pts: Pt[],
    color: number,
    alpha: number,
    gapInMiddle: boolean,
  ): void {
    g.lineStyle(2, color, alpha);
    let total = 0;
    const lens: number[] = [];
    for (let i = 0; i + 1 < pts.length; i++) {
      const l = Math.hypot(at(pts, i + 1).x - at(pts, i).x, at(pts, i + 1).y - at(pts, i).y);
      lens.push(l);
      total += l;
    }
    let walked = 0;
    for (let i = 0; i + 1 < pts.length; i++) {
      const a = at(pts, i);
      const b = at(pts, i + 1);
      const l = at(lens, i);
      for (let s = 0; s < l; s += 6) {
        const t0 = s / l;
        const t1 = Math.min(1, (s + 3) / l);
        const along = (walked + s) / total;
        if (gapInMiddle && along > 0.4 && along < 0.6) continue;
        g.lineBetween(
          a.x + (b.x - a.x) * t0,
          a.y + (b.y - a.y) * t0,
          a.x + (b.x - a.x) * t1,
          a.y + (b.y - a.y) * t1,
        );
      }
      walked += l;
    }
  }
}

function quad(g: Phaser.GameObjects.Graphics, p: readonly Pt[]): void {
  const [a, b, c, d] = p as [Pt, Pt, Pt, Pt];
  g.fillTriangle(a.x, a.y, b.x, b.y, c.x, c.y);
  g.fillTriangle(a.x, a.y, c.x, c.y, d.x, d.y);
}
