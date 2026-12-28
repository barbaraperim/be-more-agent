import type Phaser from 'phaser';
import type { SettingsStore } from '../state/settings';
import { soundKey } from './assets';
import { DEFAULT_SOUND, SECRET_SOUND, type LocationDefinition } from './locations';
import { audioFocus } from '../../audio/focus';

const REGISTRY_KEY = 'bmo:audio';

export interface AmbientLoop {
  pause(): void;
  resume(): void;
  stop(): void;
  /** Fades the loop out over `ms`, then stops it. */
  fadeOut(ms: number): void;
}

/**
 * The game's small audio manager (one per game, shared by every map).
 *
 * - Volume and mute live in the settings store (state/settings.ts, never in the adventure save):
 *   master volume and mute apply to every Phaser sound, ambient loops follow the music volume,
 *   effects the effects volume and personal recordings the dialogue volume.
 * - LocationAudioRegistry: each place plays `assets/games/audio/discovery/<sound>.wav`;
 *   missing files fall back to the shared `default.wav` (secret places to `secret.wav`), and
 *   to silence if even that is missing.
 * - Focus: while a personal recording plays (or anything else claims focus), discovery sounds
 *   wait in a queue instead of playing on top. Two discovery sounds never overlap either.
 */
export class GameAudio {
  private focus = 0;
  private playing = false;
  private readonly queue: string[] = [];
  private scene: Phaser.Scene | null = null;

  private readonly off: () => void;

  constructor(private readonly settings: SettingsStore) {
    this.off = settings.subscribe(() => this.applySettings());
  }

  static get(scene: Phaser.Scene, settings: SettingsStore): GameAudio {
    let audio = scene.registry.get(REGISTRY_KEY) as GameAudio | undefined;
    if (!audio) {
      const created = new GameAudio(settings);
      audio = created;
      scene.registry.set(REGISTRY_KEY, created);
      // The settings store outlives this Phaser game (BMO mode switches): unsubscribe with it.
      scene.game.events.once('destroy', () => {
        created.off();
        created.scene = null;
      });
    }
    audio.attach(scene);
    return audio;
  }

  /** The active scene plays the sounds (the sound manager itself is global). */
  attach(scene: Phaser.Scene): void {
    this.scene = scene;
    this.applySettings();
  }

  applySettings(): void {
    if (!this.scene) return;
    const { masterVolume, muted } = this.settings.data;
    this.scene.sound.volume = masterVolume;
    this.scene.sound.mute = muted;
  }

  setVolume(volume: number): void {
    this.settings.update({ masterVolume: Math.min(1, Math.max(0, volume)) });
  }

  setMuted(muted: boolean): void {
    this.settings.update({ muted });
  }

  /** Volume for HTMLAudio recordings (0 when muted). */
  get recordingVolume(): number {
    const { masterVolume, dialogueVolume, muted } = this.settings.data;
    return muted ? 0 : masterVolume * dialogueVolume;
  }

  /**
   * Claim the audio focus (a personal recording or a rhythm song is playing): discovery
   * jingles wait, and the device's focus manager hears about it too, so Spotify on BMO
   * ducks (`game`) or pauses until it ends (`rhythm`, docs/audio-focus.md). Returns the
   * release function.
   */
  claimFocus(owner: 'game' | 'rhythm' = 'game'): () => void {
    this.focus += 1;
    const lease = audioFocus.request(owner);
    let released = false;
    return () => {
      if (released) return;
      released = true;
      lease.release();
      this.focus = Math.max(0, this.focus - 1);
      this.next();
    };
  }

  /** The discovery jingle of a place (queued if something important is playing). */
  playDiscovery(location: LocationDefinition): void {
    this.queue.push(this.resolve(location));
    this.next();
  }

  /**
   * A looping ambient sound (e.g. the record player's vinyl crackle) at `volume` (relative to
   * the master volume, so mute applies). Returns controls; null if the sound is missing.
   */
  loop(key: string, volume = 1): AmbientLoop | null {
    const scene = this.scene;
    if (!scene?.cache.audio.exists(key)) return null;
    try {
      const sound = scene.sound.add(key, {
        loop: true,
        volume: volume * this.settings.data.musicVolume,
      });
      sound.play();
      let stopped = false;
      const stop = () => {
        if (stopped) return;
        stopped = true;
        scene.events.off('shutdown', stop);
        sound.stop();
        sound.destroy();
      };
      return {
        pause: () => sound.pause(),
        resume: () => sound.resume(),
        stop,
        fadeOut: (ms: number) => {
          if (ms <= 0) return stop();
          // The sound manager is global but the tween is the scene's: if the scene closes
          // before the fade ends (a skipped journey), the tween dies and the loop would play on.
          scene.events.once('shutdown', stop);
          scene.tweens.add({ targets: sound, volume: 0, duration: ms, onComplete: stop });
        },
      };
    } catch {
      return null;
    }
  }

  /** A one-shot sound effect, if loaded. */
  playEffect(key: string, volume = 1): void {
    if (!this.scene?.cache.audio.exists(key)) return;
    try {
      this.scene.sound.play(key, { volume: volume * this.settings.data.sfxVolume });
    } catch {
      // Ignore: effects are optional.
    }
  }

  /** Stop pending jingles (e.g. the game is closing). */
  clear(): void {
    this.queue.length = 0;
  }

  private resolve(location: LocationDefinition): string {
    const fallback = location.secret ? SECRET_SOUND : DEFAULT_SOUND;
    const exists = (id: string) => Boolean(this.scene?.cache.audio.exists(soundKey(id)));
    if (exists(location.sound)) return soundKey(location.sound);
    if (exists(fallback)) return soundKey(fallback);
    return exists(DEFAULT_SOUND) ? soundKey(DEFAULT_SOUND) : '';
  }

  private next(): void {
    if (this.playing || this.focus > 0 || !this.scene) return;
    const key = this.queue.shift();
    if (key === undefined) return;
    if (!key) {
      this.next();
      return;
    }
    try {
      const sound = this.scene.sound.add(key);
      this.playing = true;
      const done = () => {
        this.playing = false;
        sound.destroy();
        this.next();
      };
      sound.once('complete', done);
      sound.once('destroy', () => {
        if (this.playing) {
          this.playing = false;
          this.next();
        }
      });
      sound.play();
    } catch {
      this.playing = false;
    }
  }
}
