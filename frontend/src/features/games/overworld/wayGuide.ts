import Phaser from 'phaser';
import { buildTrack, nearestAlong, pointAt, type Pt, type Track } from '../transit/network';
import { streetPath } from '../transit/streets';
import { loadStreetGrid } from '../transit/streetView';

/**
 * A trail of little teal dots (BMO's colour) on the overworld, from Luís to a place along the streets (the
 * same routing as BMO Transit's rails, transit/streets.ts), with a bobbing arrow over the
 * door. Used once: the first walk from the Up Club to Golden Park, after Babi's call
 * (ExplorationScene). The dots march towards the place (still with reduced motion).
 *
 * The way is worked out once and again only when Luís strays from it, and only the dots on
 * screen are drawn, so it costs little on the Pi.
 */

/** BMO's own teal: unlike the roads' yellow lines and the rails, it stands out on any street. */
const TEAL = 0x7fe3cc;
const INK = 0x2e2a33;
/** Between two dots along the way (px). */
const SPACING = 14;
/** Further than this from the way, Luís has strayed: it is worked out again from him (px). */
const STRAY = 40;
/** At most this often (ms), the way is worked out again. */
const REROUTE_MS = 600;
/** The dots start a little ahead of Luís, not under his feet (px). */
const AHEAD = 18;

export class WayGuide {
  private readonly dots: Phaser.GameObjects.Graphics;
  private readonly marker: Phaser.GameObjects.Graphics;
  private track: Track | null = null;
  private routedAt = -Infinity;

  constructor(
    private readonly scene: Phaser.Scene,
    /** Where the way ends (px): in front of the door. */
    private readonly target: Pt,
    /** The ground depth (under the characters) for the dots; the arrow goes over everyone. */
    groundDepth: number,
    markerDepth: number,
    private readonly reduced: () => boolean,
  ) {
    loadStreetGrid(scene);
    this.dots = scene.add.graphics().setDepth(groundDepth);
    this.marker = scene.add.graphics().setDepth(markerDepth);
    this.drawMarker();
  }

  update(hero: Pt, now: number): void {
    if (!this.track || nearestAlong(this.track, hero).off > STRAY) this.reroute(hero, now);
    this.drawDots(hero, now);
    const bob = this.reduced() ? 0 : Math.round(Math.sin(now / 220) * 2);
    this.marker.setPosition(Math.round(this.target.x), Math.round(this.target.y) - 34 + bob);
  }

  destroy(): void {
    this.dots.destroy();
    this.marker.destroy();
  }

  private reroute(hero: Pt, now: number): void {
    if (now - this.routedAt < REROUTE_MS) return;
    this.routedAt = now;
    const way = streetPath(hero, this.target) ?? [hero, this.target];
    this.track = buildTrack([way]);
  }

  private drawDots(hero: Pt, now: number): void {
    const g = this.dots;
    g.clear();
    const track = this.track;
    if (!track) return;
    const view = Phaser.Geom.Rectangle.Inflate(
      Phaser.Geom.Rectangle.Clone(this.scene.cameras.main.worldView),
      16,
      16,
    );
    const start = nearestAlong(track, hero).along + AHEAD;
    // the dots march towards the place; each sits at a fixed spot along the way
    const shift = this.reduced() ? 0 : (now / 40) % SPACING;
    const first = Math.ceil((start - shift) / SPACING) * SPACING + shift;
    for (let d = first; d < track.length - 6; d += SPACING) {
      const p = pointAt(track, d);
      if (!view.contains(p.x, p.y)) continue;
      const x = Math.round(p.x);
      const y = Math.round(p.y);
      g.fillStyle(INK, 0.45);
      g.fillCircle(x, y + 1, 3.5);
      g.fillStyle(TEAL, 1);
      g.fillCircle(x, y, 3);
    }
  }

  /** A teal arrow pointing down at the door, drawn around (0, 0). */
  private drawMarker(): void {
    const g = this.marker;
    g.fillStyle(INK, 1);
    g.fillTriangle(-7, -5, 7, -5, 0, 5);
    g.fillRect(-3, -12, 6, 8);
    g.fillStyle(TEAL, 1);
    g.fillTriangle(-5, -4, 5, -4, 0, 3);
    g.fillRect(-2, -11, 4, 7);
  }
}
