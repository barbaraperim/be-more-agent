import Phaser from 'phaser';
import { PALETTE } from '../overworld/config';
import { UI_DEPTH, bitmapText, drawPanel } from '../overworld/ui';
import { WORLDMAP_ASSETS, landmarkFrame, uiFrame } from './assets';
import type { LocationDefinition } from './locations';

const GOLD = 0xf2c14e;
const GOLD_TEXT = 0xb07818;
const SECRET_TEXT = 0x7a4fb8;
const SECRET = 0xb58cf0;

const HUD_BMO_TEXTURE = 'hud_bmo';

/** A tiny BMO (12 × 16 px), drawn once into a texture: no image file. */
function ensureBmoTexture(scene: Phaser.Scene): void {
  if (scene.textures.exists(HUD_BMO_TEXTURE)) return;
  const g = scene.make.graphics({}, false);
  const ink = PALETTE.ink;
  // Body (teal) with a dark outline and rounded corners.
  g.fillStyle(ink, 1).fillRect(1, 0, 10, 16).fillRect(0, 1, 12, 14);
  g.fillStyle(0x63c5b5, 1).fillRect(1, 1, 10, 14);
  g.fillStyle(0x4aa597, 1).fillRect(1, 14, 10, 1);
  // Face screen, eyes and a smile.
  g.fillStyle(0xd2f5dc, 1).fillRect(2, 2, 8, 6);
  g.fillStyle(ink, 1).fillRect(3, 4, 1, 1).fillRect(8, 4, 1, 1);
  g.fillStyle(ink, 1).fillRect(4, 6, 4, 1).fillRect(3, 5, 1, 1).fillRect(8, 5, 1, 1);
  // Buttons: the yellow cross, the red and green dots.
  g.fillStyle(0xf2c14e, 1).fillRect(3, 10, 1, 3).fillRect(2, 11, 3, 1);
  g.fillStyle(0xd6453a, 1).fillRect(8, 10, 2, 2);
  g.fillStyle(0x3f9a5a, 1).fillRect(7, 12, 2, 2);
  g.generateTexture(HUD_BMO_TEXTURE, 12, 16);
  g.destroy();
}

/**
 * BmoHudButton: a little BMO in the top-right corner. SELECT (or a tap / click on it) opens
 * BMO's menu: the missions and the Mapa de Aventuras. Glows when a place is discovered; a
 * bouncing badge says the map has something new (until the map is opened).
 */
export class BmoHudButton {
  private readonly icon: Phaser.GameObjects.Sprite;
  private readonly glow: Phaser.GameObjects.Sprite;
  private readonly badge: Phaser.GameObjects.Sprite;
  private readonly badgeTween: Phaser.Tweens.Tween;

  constructor(
    private readonly scene: Phaser.Scene,
    onTap: () => void,
  ) {
    ensureBmoTexture(scene);
    const { width } = scene.scale;
    const x = width - 14;
    const y = 14;
    const key = WORLDMAP_ASSETS.ui.key;
    this.glow = scene.add
      .sprite(x, y, key, uiFrame('flash'))
      .setTint(GOLD)
      .setAlpha(0)
      .setScale(2)
      .setScrollFactor(0)
      .setDepth(UI_DEPTH - 3);
    this.icon = scene.add
      .sprite(x, y, HUD_BMO_TEXTURE)
      .setScrollFactor(0)
      .setDepth(UI_DEPTH - 2)
      // A generous hit area: the icon is small on the screen.
      .setInteractive({
        hitArea: new Phaser.Geom.Rectangle(-6, -4, 24, 24),
        hitAreaCallback: (r: Phaser.Geom.Rectangle, px: number, py: number) => r.contains(px, py),
        useHandCursor: true,
      });
    this.icon.on(Phaser.Input.Events.GAMEOBJECT_POINTER_DOWN, onTap);
    this.badge = scene.add
      .sprite(x + 7, y - 7, key, uiFrame('badge'))
      .setScrollFactor(0)
      .setDepth(UI_DEPTH - 1)
      .setVisible(false);
    this.badgeTween = scene.tweens.add({
      targets: this.badge,
      y: y - 9,
      duration: 380,
      yoyo: true,
      repeat: -1,
      ease: 'Sine.InOut',
      paused: true,
    });
  }

  setBadge(on: boolean): void {
    this.badge.setVisible(on);
    if (on) this.badgeTween.resume();
    else this.badgeTween.pause();
  }

  setVisible(on: boolean): void {
    this.icon.setVisible(on);
    this.glow.setVisible(on);
    this.badge.setVisible(on && this.badgeTween.isPlaying());
  }

  /** Brief golden glow + bounce (a new place was discovered). */
  celebrate(tint = GOLD): void {
    this.glow.setTint(tint);
    this.scene.tweens.add({
      targets: this.glow,
      alpha: { from: 0.9, to: 0 },
      scale: { from: 1.2, to: 2.6 },
      duration: 900,
      repeat: 1,
      ease: 'Quad.Out',
    });
    this.scene.tweens.add({
      targets: this.icon,
      y: this.icon.y - 3,
      duration: 140,
      yoyo: true,
      repeat: 2,
      ease: 'Quad.Out',
    });
  }
}

/**
 * DiscoveryNotification: "Novo local descoberto!" + the landmark miniature, with golden
 * sparkles. Queued, never blocks walking, fades out after ~3 s.
 */
export class DiscoveryNotification {
  private readonly queue: LocationDefinition[] = [];
  private showing = false;

  constructor(
    private readonly scene: Phaser.Scene,
    private readonly onShow: (location: LocationDefinition) => void,
  ) {}

  show(location: LocationDefinition): void {
    this.queue.push(location);
    if (!this.showing) this.next();
  }

  private next(): void {
    const location = this.queue.shift();
    if (!location) {
      this.showing = false;
      return;
    }
    this.showing = true;
    const { scene } = this;
    const secret = location.secret;
    const w = 236;
    const h = 56;
    const x = Math.round((scene.scale.width - w) / 2);
    const panel = scene.add.graphics();
    drawPanel(panel, 0, 0, w, h);
    panel.lineStyle(1, secret ? SECRET : GOLD, 1).strokeRect(3.5, 3.5, w - 7, h - 7);
    const art = scene.add
      .sprite(6 + 32, h / 2, WORLDMAP_ASSETS.landmarks.key, landmarkFrame(location.art))
      .setOrigin(0.5);
    const title = bitmapText(
      scene,
      76,
      12,
      secret ? 'Local secreto descoberto!' : 'Novo local descoberto!',
    ).setTint(secret ? SECRET_TEXT : GOLD_TEXT);
    const name = bitmapText(scene, 76, 28, location.shortName).setTint(PALETTE.ink);
    const box = scene.add
      .container(x, -h - 4, [panel, art, title, name])
      .setScrollFactor(0)
      .setDepth(UI_DEPTH + 4);
    this.onShow(location);

    const sparkles: Phaser.GameObjects.Sprite[] = [];
    const twinkle = scene.time.addEvent({
      delay: 160,
      loop: true,
      callback: () => {
        const s = scene.add
          .sprite(
            x + Phaser.Math.Between(4, w - 4),
            box.y + Phaser.Math.Between(2, h - 2),
            WORLDMAP_ASSETS.ui.key,
            uiFrame(Math.random() < 0.5 ? 'sparkle' : 'sparkle_small'),
          )
          .setTint(secret ? SECRET : GOLD)
          .setScrollFactor(0)
          .setDepth(UI_DEPTH + 5);
        sparkles.push(s);
        scene.tweens.add({
          targets: s,
          alpha: { from: 1, to: 0 },
          scale: { from: 0.4, to: 1.1 },
          duration: 520,
          onComplete: () => s.destroy(),
        });
      },
    });

    scene.tweens.add({
      targets: box,
      y: 6,
      duration: 320,
      ease: 'Back.Out',
      onComplete: () => {
        scene.time.delayedCall(2500, () => {
          twinkle.remove();
          scene.tweens.add({
            targets: box,
            alpha: 0,
            y: -8,
            duration: 380,
            onComplete: () => {
              box.destroy();
              this.next();
            },
          });
        });
      },
    });
    scene.events.once(Phaser.Scenes.Events.SHUTDOWN, () => {
      twinkle.remove();
      sparkles.forEach((s) => s.destroy());
    });
  }
}
