import Phaser from 'phaser';
import { UI_FONT } from './config';
import type { OverworldData, Shape } from './world';

const COLORS = {
  location: 0xff4fd8,
  entrance: 0xffd23f,
  interactable: 0x3fe0ff,
  transition: 0xff8a3f,
  spawn: 0x5cff6a,
  discovery: 0xf2c14e,
} as const;

/**
 * Debug view (F3 in dev builds, or `?debug=1`): collision tiles, physics bodies, every zone
 * from the Tiled object layers, and a HUD with the player's tile and current location.
 */
export class DebugOverlay {
  private readonly zones: Phaser.GameObjects.Graphics;
  private readonly hud: Phaser.GameObjects.BitmapText;
  private enabled = false;

  constructor(
    private readonly scene: Phaser.Scene,
    data: OverworldData,
    private readonly collisionLayer:
      { setVisible(v: boolean): unknown; setAlpha(a: number): unknown } | undefined,
    depth: number,
  ) {
    this.zones = scene.add.graphics().setDepth(depth).setVisible(false);
    for (const l of data.locations) this.stroke(l.shape, COLORS.location);
    for (const t of data.transitions) this.stroke(t.shape, COLORS.transition);
    for (const i of data.interactions) {
      this.fill(i.shape, i.kind === 'entrance' ? COLORS.entrance : COLORS.interactable);
    }
    for (const s of data.spawns) {
      this.zones
        .fillStyle(COLORS.spawn, 1)
        .fillRect(s.x - 3, s.y - 1, 7, 3)
        .fillRect(s.x - 1, s.y - 3, 3, 7);
    }
    this.hud = scene.add
      .bitmapText(4, 4, UI_FONT.key, '', UI_FONT.size)
      .setTint(0xffffff)
      .setScrollFactor(0)
      .setDepth(depth + 1)
      .setVisible(false);
    collisionLayer?.setAlpha(0.55);
  }

  /** Mapa de Aventuras discovery zones (golden outlines). */
  showDiscoveryZones(shapes: readonly Shape[]): void {
    for (const shape of shapes) this.stroke(shape, COLORS.discovery);
  }

  get isEnabled(): boolean {
    return this.enabled;
  }

  toggle(force?: boolean): void {
    this.enabled = force ?? !this.enabled;
    this.zones.setVisible(this.enabled);
    this.hud.setVisible(this.enabled);
    this.collisionLayer?.setVisible(this.enabled);
    const world = this.scene.physics.world;
    if (this.enabled && !world.debugGraphic) world.createDebugGraphic();
    world.drawDebug = this.enabled;
    world.debugGraphic?.setVisible(this.enabled).setDepth(this.zones.depth + 1);
    if (!this.enabled) world.debugGraphic?.clear();
  }

  update(lines: string[]): void {
    if (this.enabled) this.hud.setText(lines.join('\n'));
  }

  private stroke(shape: Shape, color: number): void {
    const g = this.zones.lineStyle(1, color, 1);
    switch (shape.kind) {
      case 'rect':
        g.strokeRect(shape.x + 0.5, shape.y + 0.5, shape.width - 1, shape.height - 1);
        break;
      case 'ellipse':
        g.strokeEllipse(
          shape.x + shape.width / 2,
          shape.y + shape.height / 2,
          shape.width,
          shape.height,
        );
        break;
      case 'polygon':
        g.strokePoints(
          shape.points.map((p) => new Phaser.Math.Vector2(p.x, p.y)),
          true,
          true,
        );
        break;
      case 'point':
        break;
    }
  }

  private fill(shape: Shape, color: number): void {
    if (shape.kind !== 'rect') return this.stroke(shape, color);
    this.zones.fillStyle(color, 0.35).fillRect(shape.x, shape.y, shape.width, shape.height);
    this.stroke(shape, color);
  }
}
