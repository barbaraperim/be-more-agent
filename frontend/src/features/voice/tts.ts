import type { BmoVoiceOverrides } from './settings';
import { readingTimeMs } from '../assistant/speech';

/**
 * Text-to-speech on the screen (docs/assistant.md §4b). Providers are interchangeable:
 *
 * - `BrowserTTSProvider`: the browser's speechSynthesis (development; voices depend on the
 *   OS and browser, some are online voices).
 * - `TextOnlyTTSProvider`: no audio; the answer stays on screen for a reading time.
 * - `MockTTSProvider`: deterministic, for tests.
 * - `PiperTTSProvider`: Piper on the backend synthesizes each sentence (local, offline);
 *   the screen plays the WAV.
 */

export interface VoiceInfo {
  id: string;
  name: string;
  lang: string;
  local: boolean;
}

export interface SpeakOptions {
  voiceId: string | null;
  rate: number;
  pitch: number;
  volume: number;
  lang: string;
  /** Local-only mode: never an online browser voice. */
  localOnly?: boolean;
  /** Piper: adjustments to BMO's voice effect (empty: the backend's defaults). */
  bmoVoice?: BmoVoiceOverrides;
  /** Called when sound actually starts (the mouth starts moving; latency metrics). */
  onStart?: () => void;
}

export type TTSName = 'piper' | 'browser' | 'text' | 'mock';

export interface TextToSpeechProvider {
  readonly name: TTSName;
  /** Produces sound (the mouth then follows real playback). */
  readonly audible: boolean;
  available(): boolean;
  voices(): VoiceInfo[];
  /** Resolves when this utterance finished; rejects on failure; `signal` stops it. */
  speak(text: string, options: SpeakOptions, signal: AbortSignal): Promise<void>;
}

export class TTSError extends Error {
  constructor(
    readonly reason: string,
    message: string,
  ) {
    super(message);
    this.name = 'TTSError';
  }
}

function abortError(): DOMException {
  return new DOMException('speech cancelled', 'AbortError');
}

/** Wait `ms`, or reject when aborted. */
export function wait(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal.aborted) return reject(abortError());
    const timer = setTimeout(resolve, ms);
    signal.addEventListener(
      'abort',
      () => {
        clearTimeout(timer);
        reject(abortError());
      },
      { once: true },
    );
  });
}

export class TextOnlyTTSProvider implements TextToSpeechProvider {
  readonly name = 'text' as const;
  readonly audible = false;
  available() {
    return true;
  }
  voices() {
    return [];
  }
  speak(text: string, _options: SpeakOptions, signal: AbortSignal): Promise<void> {
    return wait(readingTimeMs(text), signal);
  }
}

export class MockTTSProvider implements TextToSpeechProvider {
  readonly name = 'mock' as const;
  readonly audible = true;
  spoken: string[] = [];
  constructor(
    private readonly msPerChar = 0,
    private readonly fail = false,
  ) {}
  available() {
    return true;
  }
  voices() {
    return [{ id: 'mock', name: 'Mock', lang: 'pt-BR', local: true }];
  }
  async speak(text: string, options: SpeakOptions, signal: AbortSignal): Promise<void> {
    if (this.fail) throw new TTSError('mock', 'mock failure');
    this.spoken.push(text);
    options.onStart?.();
    await wait(text.length * this.msPerChar, signal);
  }
}

interface SynthLike {
  speak(u: SpeechSynthesisUtterance): void;
  cancel(): void;
  getVoices(): SpeechSynthesisVoice[];
}

export class BrowserTTSProvider implements TextToSpeechProvider {
  readonly name = 'browser' as const;
  readonly audible = true;

  constructor(
    private readonly synth: SynthLike | undefined = typeof speechSynthesis === 'undefined'
      ? undefined
      : speechSynthesis,
  ) {}

  available() {
    return this.synth !== undefined && typeof SpeechSynthesisUtterance !== 'undefined';
  }

  voices(): VoiceInfo[] {
    return (this.synth?.getVoices() ?? []).map((v) => ({
      id: v.voiceURI,
      name: v.name,
      lang: v.lang,
      local: v.localService,
    }));
  }

  /** A Brazilian Portuguese voice if there is one, then any Portuguese voice. */
  pickVoice(id: string | null, lang: string, localOnly = false): SpeechSynthesisVoice | null {
    const all = (this.synth?.getVoices() ?? []).filter((v) => !localOnly || v.localService);
    const norm = (l: string) => l.replace('_', '-').toLowerCase();
    return (
      all.find((v) => v.voiceURI === id) ??
      all.find((v) => norm(v.lang) === lang.toLowerCase()) ??
      all.find((v) => norm(v.lang).startsWith('pt')) ??
      null
    );
  }

  speak(text: string, o: SpeakOptions, signal: AbortSignal): Promise<void> {
    const synth = this.synth;
    if (!synth || !this.available()) {
      return Promise.reject(new TTSError('unsupported', 'este navegador não tem síntese de voz'));
    }
    return new Promise((resolve, reject) => {
      if (signal.aborted) return reject(abortError());
      const u = new SpeechSynthesisUtterance(text);
      const voice = this.pickVoice(o.voiceId, o.lang, o.localOnly);
      if (!voice && o.localOnly) {
        // The default voice might be an online one: in local-only mode, stay silent.
        return reject(new TTSError('no_local_voice', 'nenhuma voz local em português'));
      }
      if (voice) u.voice = voice;
      u.onstart = () => o.onStart?.();
      u.lang = voice?.lang ?? o.lang;
      u.rate = o.rate;
      u.pitch = o.pitch;
      u.volume = o.volume;
      // Some engines never fire `end` (a known Chrome bug): never wait forever.
      const guard = setTimeout(
        () => finish(() => resolve()),
        5000 + (text.length * 150) / Math.max(0.5, o.rate),
      );
      let done = false;
      const finish = (fn: () => void) => {
        if (done) return;
        done = true;
        clearTimeout(guard);
        fn();
      };
      u.onend = () => finish(resolve);
      u.onerror = (e) => {
        const reason = (e as SpeechSynthesisErrorEvent).error ?? 'unknown';
        if (reason === 'interrupted' || reason === 'canceled') finish(() => reject(abortError()));
        else finish(() => reject(new TTSError(reason, `síntese de voz falhou: ${reason}`)));
      };
      signal.addEventListener(
        'abort',
        () => {
          synth.cancel();
          finish(() => reject(abortError()));
        },
        { once: true },
      );
      synth.speak(u);
    });
  }
}

/**
 * Piper, on the backend: each sentence becomes a WAV (``POST /api/speech/synthesize``) that
 * the screen plays. Local synthesis: the text never leaves the device.
 */
/** Piper's WAV must start playing within this, or it counts as a playback failure. */
const PLAYBACK_START_MS = 8000;

export class PiperTTSProvider implements TextToSpeechProvider {
  readonly name = 'piper' as const;
  readonly audible = true;
  lastSynthesisMs: number | null = null;

  constructor(
    private readonly installed: () => boolean,
    private readonly fetchImpl: typeof fetch = (...args) => fetch(...args),
  ) {}

  available() {
    return this.installed() && typeof Audio !== 'undefined';
  }

  voices(): VoiceInfo[] {
    return [{ id: 'piper', name: 'Piper (local)', lang: 'pt-BR', local: true }];
  }

  async speak(text: string, o: SpeakOptions, signal: AbortSignal): Promise<void> {
    const started = performance.now();
    const res = await this.fetchImpl('/api/speech/synthesize', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(
        o.bmoVoice && Object.keys(o.bmoVoice).length > 0 ? { text, voice: o.bmoVoice } : { text },
      ),
      signal,
    });
    if (!res.ok) throw new TTSError('piper', `Piper falhou (${res.status})`);
    const url = URL.createObjectURL(await res.blob());
    this.lastSynthesisMs = Math.round(performance.now() - started);
    try {
      await new Promise<void>((resolve, reject) => {
        if (signal.aborted) return reject(abortError());
        const audio = new Audio(url);
        audio.volume = o.volume;
        audio.playbackRate = o.rate;
        // A speaker that vanished may never fire `ended`: never stay "talking" forever.
        let guard = setTimeout(() => stalled(), PLAYBACK_START_MS);
        const settle = (fn: () => void) => {
          clearTimeout(guard);
          audio.onended = audio.onerror = audio.onplaying = null;
          fn();
        };
        const stalled = () => {
          audio.pause();
          settle(() => reject(new TTSError('playback', 'o áudio travou')));
        };
        audio.onplaying = () => {
          o.onStart?.();
          clearTimeout(guard);
          const seconds = Number.isFinite(audio.duration) ? audio.duration : 30;
          guard = setTimeout(stalled, (seconds / Math.max(0.5, o.rate)) * 1000 + 3000);
        };
        audio.onended = () => settle(resolve);
        audio.onerror = () =>
          settle(() => reject(new TTSError('playback', 'não deu para tocar o áudio')));
        signal.addEventListener(
          'abort',
          () => {
            audio.pause();
            settle(() => reject(abortError()));
          },
          { once: true },
        );
        audio
          .play()
          .catch((err: unknown) =>
            settle(() =>
              reject(err instanceof Error ? err : new TTSError('playback', String(err))),
            ),
          );
      });
    } finally {
      URL.revokeObjectURL(url);
    }
  }
}
