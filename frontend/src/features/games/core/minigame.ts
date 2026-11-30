import type Phaser from 'phaser';

/**
 * A minimal, reusable minigame lifecycle (cooking is the first; pool, rhythm games or boat
 * trips can reuse it). Deliberately small:
 *
 *   start(origin, key, input) → the origin scene is paused (its simulation and input stop),
 *   the minigame scene is launched on top with the input and a `finish` callback, and the
 *   promise resolves with a structured result once the minigame finishes, after the minigame
 *   scene is stopped (its resources released) and the origin scene resumed where it was.
 *
 * Pausing inside a minigame is the minigame's own business (its pause menu); `cancel()`
 * ends the running one from outside (e.g. the game closing).
 */

export type MinigameStatus = 'completed' | 'cancelled' | 'error';

export interface MinigameResult<T> {
  status: MinigameStatus;
  value?: T;
  error?: string;
}

/** What a minigame scene receives in `init(data)`. */
export interface MinigameLaunch<I> {
  input: I;
  /** Key of the scene that started it (paused underneath). */
  origin: string;
  finish: (result: MinigameResult<unknown>) => void;
}

/** The scene operations the manager needs (Phaser's SceneManager; a fake in tests). */
export interface SceneControl {
  pause(key: string): void;
  resume(key: string): void;
  run(key: string, data: object): void;
  stop(key: string): void;
}

interface Running {
  key: string;
  origin: string;
  finish: (result: MinigameResult<unknown>) => void;
}

export class MinigameManager {
  private active: Running | null = null;

  constructor(private readonly scenes: SceneControl) {}

  /** Key of the running minigame, if any. */
  get running(): string | null {
    return this.active?.key ?? null;
  }

  start<I, O>(origin: string, key: string, input: I): Promise<MinigameResult<O>> {
    if (this.active) {
      return Promise.resolve({
        status: 'error',
        error: `minigame ${this.active.key} already running`,
      });
    }
    return new Promise((resolve) => {
      const finish = (result: MinigameResult<unknown>): void => {
        if (this.active?.finish !== finish) return; // finished twice: ignored
        this.active = null;
        try {
          this.scenes.stop(key);
        } finally {
          this.scenes.resume(origin);
          resolve(result as MinigameResult<O>);
        }
      };
      this.active = { key, origin, finish };
      try {
        this.scenes.pause(origin);
        const launch: MinigameLaunch<I> = { input, origin, finish };
        this.scenes.run(key, launch);
      } catch (err) {
        finish({ status: 'error', error: String(err) });
      }
    });
  }

  /** Ends the running minigame as cancelled (nothing it did is kept unless it committed). */
  cancel(): void {
    this.active?.finish({ status: 'cancelled' });
  }
}

const REGISTRY_KEY = 'bmo:minigames';

/** The game's minigame manager (one per Phaser game). */
export function getMinigames(scene: Phaser.Scene): MinigameManager {
  let manager = scene.registry.get(REGISTRY_KEY) as MinigameManager | undefined;
  if (!manager) {
    const scenes = scene.game.scene;
    manager = new MinigameManager({
      pause: (k) => scenes.pause(k),
      resume: (k) => scenes.resume(k),
      run: (k, data) => {
        scenes.run(k, data);
        scenes.bringToTop(k);
      },
      stop: (k) => scenes.stop(k),
    });
    const created = manager;
    scene.registry.set(REGISTRY_KEY, created);
    scene.game.events.once('destroy', () => created.cancel());
  }
  return manager;
}
