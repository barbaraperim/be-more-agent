import Phaser from 'phaser';
import type { GameSession } from '../state/session';
import type { GameBridge, SceneClass } from './types';

/**
 * Internal game resolution. 400x240 is exactly half of the common 800x480 BMO
 * screen, so pixel art scales by a clean 2x. 25x15 tiles of 16 px fill one screen.
 */
export const GAME_WIDTH = 400;
export const GAME_HEIGHT = 240;

const BRIDGE_KEY = 'bmo:bridge';
/** The adventure session (save, settings, autosave), shared by every scene. */
export const SESSION_KEY = 'bmo:session';
/** Set when BMO was asked to "continue the adventure": the title screen continues at once. */
export const RESUME_KEY = 'bmo:resume';

export function createPhaserGame(
  parent: HTMLElement,
  bridge: GameBridge,
  scenes: SceneClass[],
  session?: GameSession,
  options: { resume?: boolean } = {},
): Phaser.Game {
  const game = new Phaser.Game({
    type: Phaser.AUTO,
    parent,
    width: GAME_WIDTH,
    height: GAME_HEIGHT,
    backgroundColor: '#1d2b2a',
    pixelArt: true, // nearest-neighbour filtering, no antialiasing
    roundPixels: true,
    banner: false,
    scale: { mode: Phaser.Scale.FIT, autoCenter: Phaser.Scale.CENTER_BOTH },
    physics: { default: 'arcade', arcade: { gravity: { x: 0, y: 0 }, debug: false } },
    // Buttons come from our input service (keyboard + GPIO), not Phaser's keyboard.
    input: { keyboard: false },
    // HTML elements over the canvas, scaled with it (full-resolution photos in pixel-art scenes).
    dom: { createContainer: true },
    // Web Audio: discovery jingles, the record player's crackle, the tavern's ambience.
    audio: { noAudio: false },
    callbacks: {
      preBoot: (game) => {
        game.registry.set(BRIDGE_KEY, bridge);
        if (session) game.registry.set(SESSION_KEY, session);
        game.registry.set(RESUME_KEY, options.resume ?? false);
      },
    },
    scene: scenes,
  });
  // Dev-only handle for the browser console and automated play-testing.
  if (import.meta.env.DEV) (window as unknown as { __bmoGame?: Phaser.Game }).__bmoGame = game;
  return game;
}

export function getBridge(scene: Phaser.Scene): GameBridge {
  const bridge = scene.registry.get(BRIDGE_KEY) as GameBridge | undefined;
  if (!bridge) throw new Error('Scene started outside createPhaserGame()');
  return bridge;
}

export function getSession(scene: Phaser.Scene): GameSession | null {
  return (scene.registry.get(SESSION_KEY) as GameSession | undefined) ?? null;
}
