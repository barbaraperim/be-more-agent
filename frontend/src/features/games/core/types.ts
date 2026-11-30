import type Phaser from 'phaser';
import type { ButtonReader } from '../../../services/input';

export type GameEndReason = 'completed' | 'exited';

/**
 * Everything a game may use from the outside world. Games never touch the
 * WebSocket, the backend, or the AI agent; they only read buttons and report back.
 */
export interface GameBridge {
  input: ButtonReader;
  end(reason: GameEndReason, score?: number): void;
}

export type SceneClass = new () => Phaser.Scene;

export interface GameDefinition {
  title: string;
  /** Lazy so Phaser and game code are only downloaded/parsed when a game opens. */
  loadScenes: () => Promise<SceneClass[]>;
  /**
   * The game uses B itself (cancel menus, stand up) and calls `bridge.end('exited')` when B is
   * pressed with nothing open. Until the game has started, B still exits.
   */
  handlesBackButton?: boolean;
  /** The game keeps an adventure save: GameHost boots the save session before starting it. */
  persistent?: boolean;
}
