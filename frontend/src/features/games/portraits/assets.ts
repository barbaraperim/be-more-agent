import type Phaser from 'phaser';
import { PORTRAIT_SHEETS, PORTRAIT_SIZE } from './content';

/** Call from `preload()` of a scene with a dialogue box. Sheets already loaded are skipped. */
export function preloadPortraits(scene: Phaser.Scene): void {
  for (const s of Object.values(PORTRAIT_SHEETS)) {
    if (scene.textures.exists(s.key)) continue;
    scene.load.spritesheet(s.key, s.url, {
      frameWidth: PORTRAIT_SIZE,
      frameHeight: PORTRAIT_SIZE,
    });
  }
}
