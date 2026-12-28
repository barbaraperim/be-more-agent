import { DAYLIGHT_CHOICES, type DaylightChoice } from '../core/daylight';
import { defaultStorage, type StorageLike } from './save';

/**
 * Game preferences, kept apart from the adventure: starting a new adventure never resets them,
 * and they never hold device data (Spotify, the assistant's history) or credentials.
 * Persisted to localStorage and, on the BMO, to the backend (see session.ts).
 */
export type TextSpeed = 'slow' | 'normal' | 'fast';
export type RhythmEffects = 'full' | 'reduced' | 'off';
export const NOTE_SPEEDS = [1, 2, 3, 4, 5] as const;

export interface GameSettings {
  version: 1;
  masterVolume: number;
  musicVolume: number;
  sfxVolume: number;
  dialogueVolume: number;
  muted: boolean;
  textSpeed: TextSpeed;
  /** 0.5–1 (a dimming veil over the game). */
  brightness: number;
  reducedMotion: boolean;
  /** Cooking timing assistance: 'extra' widens every timing window and target range. */
  cookingAssist: 'normal' | 'extra';
  /**
   * Rhythm minigame ("Calibrar ritmo"): ms the player's presses arrive late (screen, speakers,
   * BMO's buttons). Subtracted from input times. -300..300.
   */
  rhythmOffsetMs: number;
  /** How fast notes travel (1 = slow ... 5 = very fast). Never changes the judgment. */
  noteSpeed: number;
  /** Rhythm effects: sparks, flashes of the receptors, the dancers' bounce. */
  rhythmEffects: RhythmEffects;
  /** The light over the town (BMO's menu, "Luz do dia"): 'auto' follows the device's clock. */
  daylight: DaylightChoice;
  /** Player-facing language. Only Brazilian Portuguese exists for now. */
  language: 'pt-BR';
  /** Future remapping: action → button. Empty = defaults. */
  inputs: Record<string, string>;
}

export const TEXT_SPEEDS: Readonly<Record<TextSpeed, number>> = { slow: 30, normal: 55, fast: 110 };
export const SETTINGS_KEY = 'bmo:be-more-affection:settings';

export function defaultSettings(): GameSettings {
  return {
    version: 1,
    masterVolume: 0.8,
    musicVolume: 1,
    sfxVolume: 1,
    dialogueVolume: 1,
    muted: false,
    textSpeed: 'normal',
    brightness: 1,
    reducedMotion: false,
    cookingAssist: 'normal',
    rhythmOffsetMs: 0,
    noteSpeed: 3,
    rhythmEffects: 'full',
    daylight: 'auto',
    language: 'pt-BR',
    inputs: {},
  };
}

const unit = (v: unknown, d: number, min = 0): number =>
  typeof v === 'number' && Number.isFinite(v) ? Math.min(1, Math.max(min, v)) : d;

export function parseSettings(raw: unknown): GameSettings {
  const d = defaultSettings();
  const r =
    raw && typeof raw === 'object' && !Array.isArray(raw) ? (raw as Record<string, unknown>) : {};
  const inputs: Record<string, string> = {};
  for (const [k, v] of Object.entries((r.inputs as Record<string, unknown>) ?? {})) {
    if (/^[a-z_]{1,32}$/.test(k) && typeof v === 'string' && /^[a-z_]{1,32}$/.test(v))
      inputs[k] = v;
  }
  return {
    version: 1,
    masterVolume: unit(r.masterVolume, d.masterVolume),
    musicVolume: unit(r.musicVolume, d.musicVolume),
    sfxVolume: unit(r.sfxVolume, d.sfxVolume),
    dialogueVolume: unit(r.dialogueVolume, d.dialogueVolume),
    muted: typeof r.muted === 'boolean' ? r.muted : d.muted,
    textSpeed: r.textSpeed === 'slow' || r.textSpeed === 'fast' ? r.textSpeed : 'normal',
    brightness: unit(r.brightness, d.brightness, 0.5),
    reducedMotion: r.reducedMotion === true,
    cookingAssist: r.cookingAssist === 'extra' ? 'extra' : 'normal',
    rhythmOffsetMs:
      typeof r.rhythmOffsetMs === 'number' && Number.isFinite(r.rhythmOffsetMs)
        ? Math.max(-300, Math.min(300, Math.round(r.rhythmOffsetMs)))
        : d.rhythmOffsetMs,
    noteSpeed:
      typeof r.noteSpeed === 'number' && NOTE_SPEEDS.includes(r.noteSpeed as 1)
        ? r.noteSpeed
        : d.noteSpeed,
    rhythmEffects:
      r.rhythmEffects === 'reduced' || r.rhythmEffects === 'off' ? r.rhythmEffects : 'full',
    daylight: DAYLIGHT_CHOICES.includes(r.daylight as DaylightChoice)
      ? (r.daylight as DaylightChoice)
      : 'auto',
    language: 'pt-BR',
    inputs,
  };
}

export class SettingsStore {
  private state: GameSettings;
  private readonly listeners = new Set<(s: GameSettings) => void>();

  constructor(
    private readonly storage: StorageLike | null = defaultStorage(),
    private readonly key = SETTINGS_KEY,
  ) {
    let raw: unknown = null;
    try {
      const text = storage?.getItem(key);
      raw = text ? JSON.parse(text) : null;
    } catch {
      raw = null;
    }
    this.state = parseSettings(raw);
  }

  get data(): Readonly<GameSettings> {
    return this.state;
  }

  /** True when nothing was ever stored (so legacy settings may be imported). */
  get isEmpty(): boolean {
    try {
      return !this.storage?.getItem(this.key);
    } catch {
      return true;
    }
  }

  update(change: Partial<Omit<GameSettings, 'version' | 'language'>>): void {
    this.replace({ ...this.state, ...change });
  }

  replace(raw: unknown): void {
    this.state = parseSettings(raw);
    try {
      this.storage?.setItem(this.key, JSON.stringify(this.state));
    } catch {
      // In-memory settings still apply.
    }
    for (const l of this.listeners) l(this.state);
  }

  subscribe(listener: (s: GameSettings) => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }
}
