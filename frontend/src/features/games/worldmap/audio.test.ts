import type Phaser from 'phaser';
import { describe, expect, it } from 'vitest';
import type { SettingsStore } from '../state/settings';
import { GameAudio } from './audio';

/** A scene whose tweens never finish (as when the scene closes mid-fade). */
function fakeScene() {
  const listeners = new Map<string, (() => void)[]>();
  const sound = { stopped: false, destroyed: false, volume: 1 };
  const scene = {
    cache: { audio: { exists: () => true } },
    sound: {
      volume: 1,
      mute: false,
      add: () => ({
        play: () => undefined,
        stop: () => void (sound.stopped = true),
        destroy: () => void (sound.destroyed = true),
        pause: () => undefined,
        resume: () => undefined,
      }),
    },
    tweens: { add: () => undefined },
    events: {
      once: (name: string, fn: () => void) =>
        listeners.set(name, [...(listeners.get(name) ?? []), fn]),
      off: (name: string, fn: () => void) =>
        listeners.set(
          name,
          (listeners.get(name) ?? []).filter((f) => f !== fn),
        ),
    },
  };
  const emit = (name: string) => {
    const fns = listeners.get(name) ?? [];
    listeners.delete(name);
    for (const f of fns) f();
  };
  return { scene: scene as unknown as Phaser.Scene, sound, emit, listeners };
}

const settings = {
  data: { masterVolume: 1, muted: false, musicVolume: 1, sfxVolume: 1 },
  subscribe: () => () => undefined,
} as unknown as SettingsStore;

describe('GameAudio loops', () => {
  it('a loop fading out stops when its scene closes before the fade ends', () => {
    const { scene, sound, emit } = fakeScene();
    const audio = new GameAudio(settings);
    audio.attach(scene);
    const loop = audio.loop('rails', 0.5);
    loop?.fadeOut(300);
    expect(sound.stopped).toBe(false);
    emit('shutdown');
    expect(sound.stopped).toBe(true);
    expect(sound.destroyed).toBe(true);
  });

  it('stopping a loop leaves no shutdown listener behind', () => {
    const { scene, sound, listeners } = fakeScene();
    const audio = new GameAudio(settings);
    audio.attach(scene);
    const loop = audio.loop('rails');
    loop?.fadeOut(300);
    loop?.stop();
    loop?.stop();
    expect(sound.stopped).toBe(true);
    expect(listeners.get('shutdown') ?? []).toHaveLength(0);
  });
});
