import { useSyncExternalStore } from 'react';

/**
 * Voice preferences of this screen (voice, speed, microphone...). Kept in localStorage: a
 * per-browser convenience; everything works without it (private windows, blocked storage).
 * `null` means "use the backend's configuration" (BMO_STT_PROVIDER / BMO_TTS_PROVIDER).
 */
export interface VoiceSettings {
  /** Where speech is transcribed: the browser (Web Speech) or the backend. */
  sttMode: 'browser' | 'backend' | null;
  tts: 'piper' | 'browser' | 'text' | 'mock' | null;
  voiceId: string | null;
  rate: number;
  /** BMO's voice is a bit higher than the default. */
  pitch: number;
  volume: number;
  micDeviceId: string | null;
  /** Sometimes say "Hmmm..." while BMO is thinking about an answer. */
  thinkingSounds: boolean;
  /** Listen for "Hey BMO" on the face (local models; off by default). */
  wakeWord: boolean;
  /** Wake word score (0..1) that counts as "Hey BMO": lower wakes more easily. */
  wakeThreshold: number;
  /**
   * Adjustments to BMO's voice effect on Piper (dashboard). Only what was changed is kept;
   * the rest follows the backend's BMO_VOICE_* defaults.
   */
  bmoVoice: BmoVoiceOverrides;
}

/** BMO's voice effect (backend bmo_voice.py); every field optional = backend default. */
export interface BmoVoiceOverrides {
  enabled?: boolean;
  pitchHz?: number;
  intonation?: number;
  timbre?: number;
  presence?: boolean;
  length?: number;
}

export const DEFAULT_VOICE_SETTINGS: VoiceSettings = {
  sttMode: null,
  tts: null,
  voiceId: null,
  rate: 1.05,
  pitch: 1.35,
  volume: 1,
  micDeviceId: null,
  thinkingSounds: true,
  wakeWord: false,
  wakeThreshold: 0.5,
  bmoVoice: {},
};

const KEY = 'bmo.voice.v1';

function load(): VoiceSettings {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return DEFAULT_VOICE_SETTINGS;
    const parsed = JSON.parse(raw) as Partial<VoiceSettings>;
    return { ...DEFAULT_VOICE_SETTINGS, ...parsed };
  } catch {
    return DEFAULT_VOICE_SETTINGS;
  }
}

let current: VoiceSettings | null = null;
const listeners = new Set<() => void>();

export const voiceSettings = {
  get(): VoiceSettings {
    current ??= typeof localStorage === 'undefined' ? DEFAULT_VOICE_SETTINGS : load();
    return current;
  },
  set(patch: Partial<VoiceSettings>): void {
    current = { ...voiceSettings.get(), ...patch };
    try {
      localStorage.setItem(KEY, JSON.stringify(current));
    } catch {
      // storage unavailable: the setting still applies until the page reloads
    }
    for (const l of listeners) l();
  },
  subscribe(listener: () => void): () => void {
    listeners.add(listener);
    return () => listeners.delete(listener);
  },
};

export function useVoiceSettings(): VoiceSettings {
  return useSyncExternalStore(voiceSettings.subscribe, voiceSettings.get);
}
