import type Phaser from 'phaser';
import { eroded } from './model';

/**
 * The pure half of the Anomalias Cartográficas' signature (fx.ts has the drawn half): the
 * colours, the blink, the sound's loudness and the letters turning into '#'. No Phaser at
 * run time (types only), so it is tested directly.
 */

/** The Lich's flame green (lich/views.ts `flame`). */
export const ANOMALY_GREEN = 0x7dff6a;
/** The chamber's void (lich/views.ts `void`). */
export const ANOMALY_DARK = 0x0b0f0e;

export const ANOMALY_SOUND = {
  key: 'anomaly-signature',
  url: 'assets/games/audio/lich/anomaly.wav',
};

/**
 * On or off, the way a node the Lich dims blinks (lich/networkView.ts): off one beat in three,
 * 180 ms each. Always on with reduced motion.
 */
export function flickerOn(timeMs: number, reduced: boolean): boolean {
  return reduced || Math.floor(timeMs / 180) % 3 !== 0;
}

/**
 * Plays the signature at `intensity` (0..1): barely there early, whole in the chamber.
 * `play` is the scene's effect player (GameAudio.playEffect: effects volume and mute apply).
 */
export function playAnomalySound(
  play: (key: string, volume: number) => void,
  intensity: number,
): void {
  play(ANOMALY_SOUND.key, 0.2 + 0.6 * intensity);
}

export function wait(scene: Phaser.Scene, ms: number): Promise<void> {
  return new Promise((resolve) => scene.time.delayedCall(ms, () => resolve()));
}

/**
 * A text loses its letters and becomes `to` (in green; '' leaves it empty). Resolves once
 * broken, with the function that brings the original back (always call it). The text object
 * is the real one on screen: only what it shows changes. With reduced motion, plain swaps.
 */
export async function breakText(
  scene: Phaser.Scene,
  text: Phaser.GameObjects.BitmapText,
  to: string,
  options: { reduced: boolean },
): Promise<() => Promise<void>> {
  const original = text.text;
  const tint = text.tintTopLeft;
  const set = (s: string, green: boolean) => {
    if (!text.scene) return;
    text.setText(s);
    text.setTint(green ? ANOMALY_GREEN : tint);
  };
  const steps = 6;
  if (options.reduced) set(to, true);
  else {
    for (let i = 1; i <= steps; i++) {
      set(eroded(original, i / steps), i > steps / 2);
      await wait(scene, 50);
    }
    for (let i = steps; i >= 0; i--) {
      set(eroded(to, i / steps), true);
      await wait(scene, 45);
    }
  }
  return async () => {
    if (!options.reduced) {
      for (let i = 1; i <= steps; i++) {
        set(eroded(to, i / steps), true);
        await wait(scene, 40);
      }
      for (let i = steps; i >= 0; i--) {
        set(eroded(original, i / steps), i > steps / 2);
        await wait(scene, 45);
      }
    }
    set(original, false);
  };
}

/** `breakText`, held for `holdMs`, then restored. */
export async function erodeText(
  scene: Phaser.Scene,
  text: Phaser.GameObjects.BitmapText,
  to: string,
  options: { holdMs: number; reduced: boolean; onBroken?: () => void },
): Promise<void> {
  const restore = await breakText(scene, text, to, options);
  options.onBroken?.();
  await wait(scene, options.holdMs);
  await restore();
}
