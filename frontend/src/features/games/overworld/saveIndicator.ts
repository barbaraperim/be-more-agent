import Phaser from 'phaser';
import type { StatusEvent } from '../state/autosave';
import { MESSAGES } from '../state/session';
import { PALETTE } from './config';
import { UI_DEPTH, bitmapText } from './ui';

/**
 * The small autosave indicator in the top-left corner: a pixel book with a quill that writes
 * while saving, a short tick when saved, a red mark when it failed. Drawn with rectangles (no
 * asset). While dialogue or a memory is open (`quiet`), only the icon shows, never text.
 */
export class SaveIndicator {
  private readonly container: Phaser.GameObjects.Container;
  private readonly quill: Phaser.GameObjects.Rectangle;
  private readonly mark: Phaser.GameObjects.Rectangle;
  private readonly label: Phaser.GameObjects.BitmapText;
  private writing: Phaser.Tweens.Tween | null = null;
  private hideTimer: Phaser.Time.TimerEvent | null = null;
  quiet = () => false;

  constructor(private readonly scene: Phaser.Scene) {
    const g = scene.add.graphics();
    // Book: dark cover, cream pages, a spine line.
    g.fillStyle(PALETTE.ink, 1).fillRect(0, 2, 14, 10);
    g.fillStyle(PALETTE.paper, 1).fillRect(1, 3, 5, 8).fillRect(8, 3, 5, 8);
    g.fillStyle(PALETTE.paperShade, 1)
      .fillRect(2, 5, 3, 1)
      .fillRect(2, 7, 3, 1)
      .fillRect(9, 5, 3, 1);
    this.quill = scene.add.rectangle(11, 1, 2, 8, 0xf2c14e).setOrigin(0.5, 1).setAngle(30);
    this.mark = scene.add.rectangle(16, 7, 3, 3, 0x6fbf73).setOrigin(0, 0.5).setVisible(false);
    this.label = bitmapText(scene, 22, 2).setTint(PALETTE.paper);
    this.container = scene.add
      .container(6, 6, [g, this.quill, this.mark, this.label])
      .setScrollFactor(0)
      .setDepth(UI_DEPTH + 5)
      .setVisible(false);
  }

  show(e: StatusEvent): void {
    this.hideTimer?.remove();
    this.container.setVisible(true).setAlpha(1);
    const quiet = this.quiet();
    if (e.status === 'saving') {
      this.mark.setVisible(false);
      this.label.setText(quiet ? '' : MESSAGES.saving);
      this.writing ??= this.scene.tweens.add({
        targets: this.quill,
        x: { from: 9, to: 12 },
        angle: { from: 20, to: 40 },
        duration: 160,
        yoyo: true,
        repeat: -1,
      });
      return;
    }
    this.writing?.remove();
    this.writing = null;
    const ok = e.status === 'saved';
    this.mark.setFillStyle(ok ? 0x6fbf73 : PALETTE.accent).setVisible(true);
    this.label.setText(quiet ? '' : ok ? MESSAGES.autosaved : MESSAGES.autosaveFailed);
    this.hideTimer = this.scene.time.delayedCall(ok ? 1200 : 3000, () => {
      this.scene.tweens.add({
        targets: this.container,
        alpha: 0,
        duration: 300,
        onComplete: () => this.container.setVisible(false),
      });
    });
  }

  destroy(): void {
    this.writing?.remove();
    this.hideTimer?.remove();
    this.container.destroy();
  }
}
