import Phaser from 'phaser';

/**
 * A scene that is starting, loading, creating, running, paused or asleep still needs the
 * assets it shares with others (`isActive` is false while it is still loading its files).
 */
export function sceneInUse(game: Phaser.Game, key: string): boolean {
  const status = game.scene.getScene(key)?.sys.settings.status;
  return status !== undefined && status >= Phaser.Scenes.START && status <= Phaser.Scenes.SLEEPING;
}
