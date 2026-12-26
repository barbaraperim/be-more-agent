import Phaser from 'phaser';
import { nearestAlong, pointAt, type Pt, type Track } from '../transit/network';
import { streetPath } from '../transit/streets';
import { loadStreetGrid } from '../transit/streetView';
import { WayPlan } from './wayPlan';

/**
 * A trail of little teal dots (BMO's colour) on the overworld, from Luís to a place along the streets (the
 * same routing as BMO Transit's rails, transit/streets.ts), with a bobbing arrow over the
 * door. Used once: the first walk from the Up Club to Golden Park, after Babi's call
 * (ExplorationScene). The dots march towards the place (still with reduced motion).
 *
 * The way is worked out once and again only when Luís strays from it (wayPlan.ts), and only
 * the dots on screen are drawn, so it costs little on the Pi. With no route along the streets
 * there is no trail at all: the arrow over the door stays, and a small hollow chevron next to
 * Luís points that way (a hint of direction, deliberately unlike the trail's dots).
 */

/** BMO's own teal: unlike the roads' yellow lines and the rails, it stands out on any street. */
const TEAL = 0x7fe3cc;
const INK = 0x2e2a33;
/** Between two dots along the way (px). */
const SPACING = 14;
/** The dots start a little ahead of Luís, not under his feet (px). */
const AHEAD = 18;
/** The direction hint sits this far from Luís, towards the place (px). */
const HINT_RADIUS = 26;

export class WayGuide {
  private readonly dots: Phaser.GameObjects.Graphics;
  private readonly marker: Phaser.GameObjects.Graphics;
  private readonly hint: Phaser.GameObjects.Graphics;
  private readonly plan: WayPlan;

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
    this.hint = scene.add.graphics().setDepth(markerDepth).setVisible(false);
    this.plan = new WayPlan(target, (a, b) => streetPath(a, b));
    this.drawMarker();
    this.drawHint();
  }

  update(hero: Pt, now: number): void {
    const track = this.plan.update(hero, now);
    this.drawDots(track, hero, now);
    this.placeHint(track ? null : hero, now);
    const bob = this.reduced() ? 0 : Math.round(Math.sin(now / 220) * 2);
    this.marker.setPosition(Math.round(this.target.x), Math.round(this.target.y) - 34 + bob);
  }

  destroy(): void {
    this.dots.destroy();
    this.marker.destroy();
    this.hint.destroy();
  }

  /** No route: a faint chevron beside Luís, turned towards the place (hidden when close). */
  private placeHint(hero: Pt | null, now: number): void {
    const dx = this.target.x - (hero?.x ?? 0);
    const dy = this.target.y - (hero?.y ?? 0);
    const dist = Math.hypot(dx, dy);
    if (!hero || dist < HINT_RADIUS * 2) {
      this.hint.setVisible(false);
      return;
    }
    const pulse = this.reduced() ? 0.7 : 0.55 + 0.2 * Math.sin(now / 300);
    this.hint
      .setVisible(true)
      .setAlpha(pulse)
      .setPosition(
        Math.round(hero.x + (dx / dist) * HINT_RADIUS),
        Math.round(hero.y - 10 + (dy / dist) * HINT_RADIUS),
      )
      .setRotation(Math.atan2(dy, dx));
  }

  private drawDots(track: Track | null, hero: Pt, now: number): void {
    const g = this.dots;
    g.clear();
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

  /** A hollow chevron pointing right (rotated towards the place), drawn around (0, 0). */
  private drawHint(): void {
    const g = this.hint;
    g.lineStyle(3, INK, 0.6);
    g.beginPath();
    g.moveTo(-3, -6);
    g.lineTo(4, 0);
    g.lineTo(-3, 6);
    g.strokePath();
    g.lineStyle(1.5, TEAL, 1);
    g.beginPath();
    g.moveTo(-3, -6);
    g.lineTo(4, 0);
    g.lineTo(-3, 6);
    g.strokePath();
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
