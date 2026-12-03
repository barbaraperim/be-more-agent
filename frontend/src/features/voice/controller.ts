import type { AudioFocus, FocusHandle } from '../audio/focus';
import { BrowserRecognizer, RecognitionError, browserRecognitionAvailable } from './browserStt';
import { MIC_ERROR_LINES, MicError, MicRecorder, micErrorFrom } from './recorder';
import { forSpeech } from './pronounce';
import type { VoiceSettings } from './settings';
import { SpeechQueue, type SpeechPlaybackEvent } from './speechQueue';
import {
  BrowserTTSProvider,
  MockTTSProvider,
  TextOnlyTTSProvider,
  type TextToSpeechProvider,
} from './tts';

/**
 * BMO's ears and voice on the screen (milestone 2).
 *
 * Push-to-talk only: the microphone opens when A is held (or tapped, see below) with no
 * game open, and closes when it is released, when the user stops talking, or after the
 * time limit. While it is open the screen shows a red microphone indicator.
 *
 * Transcription happens either in the browser (Web Speech; Chrome sends the audio to
 * Google) or on the backend (the recording is uploaded once as WAV; never streamed).
 * Answers are spoken sentence by sentence through a TextToSpeechProvider.
 */

/** What the backend says about speech (GET /api/speech/config). */
export interface SpeechConfig {
  sttMode: 'browser' | 'backend';
  backendStt: { name: string; local: boolean; configured: boolean; note: string | null };
  ttsProvider: 'browser' | 'text' | 'mock';
  language: string;
  maxSeconds: number;
  microphoneAvailable: boolean;
}

export const DEFAULT_SPEECH_CONFIG: SpeechConfig = {
  sttMode: 'browser',
  backendStt: { name: 'browser', local: false, configured: true, note: null },
  ttsProvider: 'browser',
  language: 'pt-BR',
  maxSeconds: 15,
  microphoneAvailable: true,
};

export type MicPhase = 'off' | 'opening' | 'recording' | 'sending';

export interface VoiceStatus {
  mic: MicPhase;
  /** How it was started: held (release ends it) or tapped (ends on silence / next A). */
  hold: boolean;
  level: number;
  /** Live words from browser recognition. */
  interim: string;
  sttMode: 'browser' | 'backend';
  tts: TextToSpeechProvider['name'];
  /** BMO's voice is actually playing (drives the mouth). */
  talking: boolean;
  /** Recent playback events, newest last (dashboard). */
  log: SpeechPlaybackEvent[];
}

const LOG_MAX = 20;
/** A press shorter than this is a tap: recording continues until silence or the next A. */
export const TAP_MS = 350;

export const VOICE_LINES = {
  noSpeech: 'Hmm, BMO não ouviu nada. Segure A e fale comigo!',
  sendFailed: 'BMO não conseguiu enviar o que você disse. Vamos tentar de novo?',
  recognition: 'BMO não entendeu direito. Pode repetir?',
  recognitionNetwork: 'O reconhecimento de voz do navegador precisa de internet.',
  disabled: 'O microfone do BMO está desligado agora.',
} as const;

export interface VoiceDeps {
  focus: AudioFocus;
  settings: () => VoiceSettings;
  config: () => SpeechConfig;
  /** push_to_talk and speech events to the backend. */
  pushToTalk: (action: 'start' | 'end' | 'cancel') => void;
  speechEvent: (
    requestId: string,
    status: 'started' | 'completed' | 'cancelled' | 'failed',
  ) => void;
  sendText: (text: string) => Promise<unknown>;
  sendAudio: (wav: Blob) => Promise<unknown>;
  /** Show one of BMO's lines on the screen (local problems: no speech, no permission...). */
  say: (line: string) => void;
  /** Factories, replaceable in tests. */
  recorder?: () => Pick<MicRecorder, 'start' | 'stop' | 'abort' | 'heardSpeech'>;
  recognizer?: (
    lang: string,
    onInterim: (t: string) => void,
  ) => Pick<BrowserRecognizer, 'done' | 'stop' | 'abort'>;
  recognitionAvailable?: () => boolean;
  ttsProviders?: Partial<Record<TextToSpeechProvider['name'], TextToSpeechProvider>>;
  now?: () => number;
}

export class VoiceController {
  private status: VoiceStatus;
  private readonly listeners = new Set<() => void>();
  private readonly queue: SpeechQueue;
  private readonly tts: Record<TextToSpeechProvider['name'], TextToSpeechProvider>;
  private recorder: ReturnType<NonNullable<VoiceDeps['recorder']>> | null = null;
  private recognizer: ReturnType<NonNullable<VoiceDeps['recognizer']>> | null = null;
  private micFocus: FocusHandle | null = null;
  private pressedAt = 0;
  /** Incremented on every start/cancel: late async results of an old session are dropped. */
  private session = 0;

  constructor(private readonly deps: VoiceDeps) {
    this.tts = {
      browser: deps.ttsProviders?.browser ?? new BrowserTTSProvider(),
      text: deps.ttsProviders?.text ?? new TextOnlyTTSProvider(),
      mock: deps.ttsProviders?.mock ?? new MockTTSProvider(),
    };
    this.status = {
      mic: 'off',
      hold: false,
      level: 0,
      interim: '',
      sttMode: this.sttMode(),
      tts: this.ttsProvider().name,
      talking: false,
      log: [],
    };
    this.queue = new SpeechQueue({
      provider: () => this.ttsProvider(),
      options: () => this.speakOptions(),
      focus: deps.focus,
      onActive: (talking) => this.patch({ talking }),
      onEvent: (event) => {
        this.patch({ log: [...this.status.log, event].slice(-LOG_MAX) });
        if (event.name === 'speech.chunkStarted') return;
        const status = event.name.slice('speech.'.length) as
          'started' | 'completed' | 'cancelled' | 'failed';
        deps.speechEvent(event.requestId, status);
      },
    });
  }

  private speakOptions() {
    const s = this.deps.settings();
    return {
      voiceId: s.voiceId,
      rate: s.rate,
      pitch: s.pitch,
      volume: s.volume,
      lang: this.deps.config().language,
    };
  }

  // --- state for React -----------------------------------------------------------------

  get(): VoiceStatus {
    return this.status;
  }

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  private patch(p: Partial<VoiceStatus>): void {
    this.status = { ...this.status, ...p };
    for (const l of this.listeners) l();
  }

  /** Settings or backend config changed: recompute which providers are in use. */
  refresh(): void {
    this.patch({ sttMode: this.sttMode(), tts: this.ttsProvider().name });
  }

  // --- providers -----------------------------------------------------------------------

  sttMode(): 'browser' | 'backend' {
    const wanted = this.deps.settings().sttMode ?? this.deps.config().sttMode;
    const available = this.deps.recognitionAvailable ?? browserRecognitionAvailable;
    // No Web Speech here (Firefox, some kiosks): record and let the backend transcribe.
    return wanted === 'browser' && !available() ? 'backend' : wanted;
  }

  ttsProvider(): TextToSpeechProvider {
    const name = this.deps.settings().tts ?? this.deps.config().ttsProvider;
    const provider = this.tts[name];
    return provider.available() ? provider : this.tts.text;
  }

  voices() {
    return this.tts.browser.available() ? this.tts.browser.voices() : [];
  }

  // --- speaking ------------------------------------------------------------------------

  /** BMO's answer so far (from the assistant state). `null`: nothing to say anymore. */
  speech(speech: { requestId: string; text: string; done: boolean } | null): void {
    if (!speech) {
      if (this.queue.current) this.queue.cancel();
      return;
    }
    this.queue.update(speech.requestId, speech.text, speech.done);
  }

  /** Stop talking now. */
  silence(): void {
    this.queue.cancel();
  }

  /** Dashboard "test voice": speaks outside any conversation. */
  async preview(text: string): Promise<void> {
    const ctrl = new AbortController();
    const focus = this.deps.focus.request('speech', () => ctrl.abort());
    this.patch({ talking: true });
    try {
      await this.ttsProvider().speak(forSpeech(text), this.speakOptions(), ctrl.signal);
    } finally {
      focus.release();
      this.patch({ talking: false });
    }
  }

  // --- listening -----------------------------------------------------------------------

  get listening(): boolean {
    return this.status.mic !== 'off';
  }

  /** A pressed (companion mode). */
  async press(): Promise<void> {
    if (this.status.mic === 'recording' && !this.status.hold) {
      // Second tap: done talking.
      await this.finish();
      return;
    }
    if (this.listening) return;
    this.pressedAt = (this.deps.now ?? performance.now.bind(performance))();
    await this.start(true);
  }

  /** A released: ends a held recording; a short tap keeps listening (hands-free). */
  async release(): Promise<void> {
    if (this.status.mic !== 'recording' && this.status.mic !== 'opening') return;
    if (!this.status.hold) return;
    const held = (this.deps.now ?? performance.now.bind(performance))() - this.pressedAt;
    if (held < TAP_MS) {
      this.patch({ hold: false });
      return;
    }
    await this.finish();
  }

  /** Open the microphone. `hold`: the caller will call `finish()` (button release). */
  async start(hold = false): Promise<void> {
    if (this.listening) return;
    if (!this.deps.config().microphoneAvailable) {
      this.deps.say(VOICE_LINES.disabled);
      return;
    }
    const session = ++this.session;
    // The microphone outranks everything: BMO stops talking so it doesn't hear itself.
    this.queue.cancel();
    this.micFocus = this.deps.focus.request('microphone', () => undefined);
    const mode = this.sttMode();
    this.patch({ mic: 'opening', hold, level: 0, interim: '', sttMode: mode });
    this.deps.pushToTalk('start');
    try {
      if (mode === 'browser') {
        const make = this.deps.recognizer ?? ((lang, cb) => new BrowserRecognizer(lang, cb));
        this.recognizer = make(this.deps.config().language, (interim) => {
          if (session === this.session) this.patch({ interim });
        });
        // Recognition ends by itself after a pause (or fails): finish then.
        const ended = () => {
          if (session === this.session && this.status.mic === 'recording') void this.finish();
        };
        void this.recognizer.done.then(ended, ended);
      } else {
        const rec = this.deps.recorder?.() ?? new MicRecorder();
        this.recorder = rec;
        await rec.start({
          deviceId: this.deps.settings().micDeviceId,
          vad: { maxMs: this.deps.config().maxSeconds * 1000 },
          onLevel: (level) => {
            if (session === this.session) this.patch({ level });
          },
          onAutoStop: () => {
            if (session === this.session) void this.finish();
          },
        });
      }
      if (session !== this.session) return; // cancelled while opening
      this.patch({ mic: 'recording' });
    } catch (err) {
      if (session !== this.session) return;
      this.close();
      this.deps.pushToTalk('cancel');
      this.deps.say(lineFor(err));
    }
  }

  /** Close the microphone and send what was heard. */
  async finish(): Promise<void> {
    if (this.status.mic !== 'recording' && this.status.mic !== 'opening') return;
    const session = this.session;
    this.patch({ mic: 'sending', level: 0 });
    try {
      if (this.recognizer) {
        const recognizer = this.recognizer;
        recognizer.stop();
        const text = await recognizer.done;
        if (session !== this.session) return;
        if (!text) return this.nothingHeard();
        this.deps.pushToTalk('end');
        await this.deps.sendText(text);
      } else if (this.recorder) {
        const recorder = this.recorder;
        const heard = recorder.heardSpeech;
        const wav = await recorder.stop();
        if (session !== this.session) return;
        // Silence is not uploaded: no cost and no point.
        if (!heard) return this.nothingHeard();
        this.deps.pushToTalk('end');
        await this.deps.sendAudio(wav);
      }
    } catch (err) {
      if (session !== this.session) return;
      this.deps.pushToTalk('cancel');
      this.deps.say(err instanceof RecognitionError ? lineFor(err) : VOICE_LINES.sendFailed);
    } finally {
      if (session === this.session) this.close();
    }
  }

  /** B, or leaving companion mode: discard the recording. */
  cancel(notify = true): void {
    if (!this.listening) return;
    this.session += 1;
    this.recognizer?.abort();
    this.recorder?.abort();
    this.close();
    if (notify) this.deps.pushToTalk('cancel');
  }

  dispose(): void {
    this.cancel();
    this.queue.cancel();
  }

  private nothingHeard(): void {
    this.deps.pushToTalk('cancel');
    this.deps.say(VOICE_LINES.noSpeech);
  }

  private close(): void {
    this.recognizer = null;
    this.recorder = null;
    this.micFocus?.release();
    this.micFocus = null;
    this.patch({ mic: 'off', hold: false, level: 0, interim: '' });
  }
}

function lineFor(err: unknown): string {
  if (err instanceof RecognitionError) {
    if (err.reason === 'not-allowed' || err.reason === 'service-not-allowed') {
      return MIC_ERROR_LINES.denied;
    }
    if (err.reason === 'audio-capture') return MIC_ERROR_LINES.missing;
    if (err.reason === 'network') return VOICE_LINES.recognitionNetwork;
    if (err.reason === 'unsupported') return MIC_ERROR_LINES.unsupported;
    return VOICE_LINES.recognition;
  }
  const mic = err instanceof MicError ? err : micErrorFrom(err);
  return MIC_ERROR_LINES[mic.reason];
}
