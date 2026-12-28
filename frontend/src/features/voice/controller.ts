import type { AudioFocus, FocusHandle } from '../audio/focus';
import { BrowserRecognizer, RecognitionError, browserRecognitionAvailable } from './browserStt';
import { MIC_ERROR_LINES, MicCancelled, MicError, MicRecorder, micErrorFrom } from './recorder';
import { forSpeech } from './pronounce';
import type { BmoVoiceOverrides, VoiceSettings } from './settings';
import { SpeechQueue, type SpeechPlaybackEvent } from './speechQueue';
import {
  BrowserTTSProvider,
  MockTTSProvider,
  PiperTTSProvider,
  TextOnlyTTSProvider,
  type TTSName,
  type TextToSpeechProvider,
} from './tts';
import { wakeChime } from './wakeword/chime';
import {
  WakeModelMissing,
  WakeWordListener,
  loadWakeModels,
  type WakeListenerOptions,
} from './wakeword/listener';
import { WakeWordPipeline } from './wakeword/pipeline';

/**
 * BMO's ears and voice on the screen (milestone 2).
 *
 * Push-to-talk: the microphone opens when A is held (or tapped, see below) with no
 * game open, and closes when it is released, when the user stops talking, or after the
 * time limit. While it is open the screen shows a red microphone indicator.
 *
 * Wake word (milestone 5, opt-in): with BMO's face idle on the screen, the microphone feeds
 * only the local "Hey BMO" models (nothing is recorded or sent; a small indicator shows it).
 * Hearing it plays a chime and starts a hands-free recording, as a tap on A would.
 *
 * Transcription happens either in the browser (Web Speech; Chrome sends the audio to
 * Google) or on the backend (the recording is uploaded once as WAV; never streamed).
 * Answers are spoken sentence by sentence through a TextToSpeechProvider.
 */

/**
 * What BMO sometimes says while thinking (never the answer itself). It is picked before BMO
 * knows what was asked, so it must fit a question and a command alike ("feche o vídeo").
 */
export const THINKING_SOUNDS = [
  'Hmmm...',
  'Humm, deixa o BMO pensar...',
  'Ooh... deixa eu ver.',
  'Hmmm, hmmm...',
  'Deixa o BMO ver...',
];
/** Thinking shorter than this needs no "hmm" (the answer is about to come). */
export const THINKING_DELAY_MS = 700;
/** "Às vezes": about half of the answers. */
export const THINKING_CHANCE = 0.5;

/** What the backend says about speech (GET /api/speech/config). */
export interface SpeechConfig {
  sttMode: 'browser' | 'backend';
  backendStt: { name: string; local: boolean; configured: boolean; note: string | null };
  ttsProvider: TTSName;
  language: string;
  maxSeconds: number;
  microphoneAvailable: boolean;
  /** Piper on the backend (local synthesis), if installed. */
  piper?: { available: boolean; note: string | null };
  /** BMO's voice effect on Piper (backend): installed?, and its BMO_VOICE_* defaults. */
  bmoVoice?: {
    available: boolean;
    note: string | null;
    defaults: Required<BmoVoiceOverrides>;
  };
  /** Local-only mode: nothing goes to the cloud (no Web Speech, no online voices). */
  localOnly?: boolean;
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
/** The wake word listener: `unavailable` (no models) and `error` wait for a change. */
export type WakePhase = 'off' | 'loading' | 'listening' | 'unavailable' | 'error';

/** What the controller needs from a wake word listener (replaceable in tests). */
export interface WakeListenerLike {
  start(options: WakeListenerOptions): Promise<void>;
  stop(): void;
}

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
  /**
   * BMO's answer is not said aloud (no audible voice here, or the voice broke during this
   * answer): the screen shows it as text so it is not lost. With a working voice, no text.
   */
  showText: boolean;
  /** Recent playback events, newest last (dashboard). */
  log: SpeechPlaybackEvent[];
  /** Latest measured latencies on this screen (ms; null: not measured yet). */
  metrics: VoiceMetrics;
  wake: WakePhase;
  /** Which wake word model is loaded ("Hey BMO", or the stand-in). */
  wakeLabel: string | null;
  /** Why the wake word is unavailable (dashboard). */
  wakeError: string | null;
}

export interface VoiceMetrics {
  /** Browser recognition: end of speech to transcript. */
  sttMs: number | null;
  /** First sentence handed to the voice -> sound starts (includes Piper synthesis). */
  ttsMs: number | null;
  /** End of push-to-talk -> BMO's voice starts. */
  e2eMs: number | null;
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
  /** Replaceable in tests (thinking sounds). */
  random?: () => number;
  setTimer?: (fn: () => void, ms: number) => unknown;
  clearTimer?: (handle: unknown) => void;
  /** Loads the wake word models (once) and makes a listener. */
  wakeListener?: () => Promise<{ label: string; listener: WakeListenerLike }>;
  /** The "bi-bip" after the wake word. */
  chime?: () => Promise<void>;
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
  // Thinking sounds: the request we may "hmm" for, its timer, the one playing, and the
  // answer held back until it ends (so BMO never talks over itself).
  private thinkingFor: string | null = null;
  private thinkingTimer: unknown = null;
  private filler: AbortController | null = null;
  private held: { requestId: string; text: string; done: boolean } | null = null;
  private lastFiller = -1;
  // Latency metrics: when the user stopped talking, when the first sentence was handed over.
  private spokeAt: number | null = null;
  private firstChunkAt: number | null = null;
  private decidedFor: string | null = null;
  // Wake word: whether the screen allows it now, the listener, a generation counter that
  // invalidates starts in flight, and a failure that waits for something to change.
  private wakeAllowed = false;
  private wake: WakeListenerLike | null = null;
  private wakeGen = 0;
  private wakeBlocked = false;
  private wakeDevice: string | null = null;
  private waking = false;
  private syncing = false;
  /** The answer being said, and whether its voice broke (then it stays on screen). */
  private answerId: string | null = null;
  private voiceBroke = false;
  private lastWakeScore = 0;

  constructor(private readonly deps: VoiceDeps) {
    this.tts = {
      piper:
        deps.ttsProviders?.piper ??
        new PiperTTSProvider(() => this.deps.config().piper?.available ?? false),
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
      showText: !this.ttsProvider().audible,
      log: [],
      metrics: { sttMs: null, ttsMs: null, e2eMs: null },
      wake: 'off',
      wakeLabel: null,
      wakeError: null,
    };
    this.queue = new SpeechQueue({
      provider: () => this.ttsProvider(),
      fallback: (failed) => this.ttsFallback(failed),
      options: () => this.speakOptions(),
      focus: deps.focus,
      onActive: (talking) => this.patch({ talking }),
      onAudioStart: (_rid, index) => {
        if (index !== 0) return;
        const now = this.clock();
        const metrics = { ...this.status.metrics };
        if (this.firstChunkAt !== null) metrics.ttsMs = Math.round(now - this.firstChunkAt);
        if (this.spokeAt !== null) metrics.e2eMs = Math.round(now - this.spokeAt);
        this.firstChunkAt = null;
        this.spokeAt = null;
        this.patch({ metrics });
      },
      onEvent: (event) => {
        this.patch({ log: [...this.status.log, event].slice(-LOG_MAX) });
        if (event.name === 'speech.chunkStarted') {
          if (event.index === 0) this.firstChunkAt = this.clock();
          return;
        }
        const status = event.name.slice('speech.'.length) as
          'started' | 'completed' | 'cancelled' | 'failed';
        deps.speechEvent(event.requestId, status);
        if (status === 'failed') this.brokeVoice();
        // The queue is empty only now (onActive(false) comes first): maybe listen again.
        this.syncWake();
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
      localOnly: this.deps.config().localOnly ?? false,
      bmoVoice: s.bmoVoice,
    };
  }

  private clock(): number {
    return (this.deps.now ?? performance.now.bind(performance))();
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
    // The microphone or the voice changed: maybe start or stop listening for "Hey BMO".
    if ('mic' in p || 'talking' in p) this.syncWake();
  }

  /** Settings or backend config changed: recompute which providers are in use. */
  refresh(): void {
    const s = this.deps.settings();
    // Another microphone chosen, or the wake word turned off and on: try again from scratch.
    const otherMic = (s.micDeviceId ?? null) !== this.wakeDevice;
    if (!s.wakeWord || otherMic) this.wakeBlocked = false;
    if (this.wakeOn && otherMic) this.closeWake();
    this.patch({
      sttMode: this.sttMode(),
      tts: this.ttsProvider().name,
      showText: this.textShown(),
    });
    this.syncWake();
  }

  // --- providers -----------------------------------------------------------------------

  sttMode(): 'browser' | 'backend' {
    // Web Speech sends audio to the browser vendor: never in local-only mode.
    if (this.deps.config().localOnly) return 'backend';
    const wanted = this.deps.settings().sttMode ?? this.deps.config().sttMode;
    const available = this.deps.recognitionAvailable ?? browserRecognitionAvailable;
    // No Web Speech here (Firefox, some kiosks): record and let the backend transcribe.
    return wanted === 'browser' && !available() ? 'backend' : wanted;
  }

  ttsProvider(): TextToSpeechProvider {
    const name = this.deps.settings().tts ?? this.deps.config().ttsProvider;
    const provider = this.tts[name];
    if (provider.available()) return provider;
    // Piper not installed: the browser's voices (only local ones in local-only mode).
    if (name === 'piper' && this.tts.browser.available()) return this.tts.browser;
    return this.tts.text;
  }

  /** Piper failed mid-answer: the browser's voice if there is one, else text on screen. */
  private ttsFallback(failed: TextToSpeechProvider): TextToSpeechProvider | null {
    if (failed.name === 'text') return null;
    if (failed.name === 'piper' && this.tts.browser.available()) return this.tts.browser;
    this.brokeVoice(); // the rest of the answer only on screen
    return this.tts.text;
  }

  /** Whether BMO's answer goes on screen as text (see `VoiceStatus.showText`). */
  private textShown(): boolean {
    return this.voiceBroke || !this.ttsProvider().audible;
  }

  private brokeVoice(): void {
    this.voiceBroke = true;
    this.patch({ showText: true });
  }

  voices() {
    return this.tts.browser.available() ? this.tts.browser.voices() : [];
  }

  // --- speaking ------------------------------------------------------------------------

  /** BMO's answer so far (from the assistant state). `null`: nothing to say anymore. */
  speech(speech: { requestId: string; text: string; done: boolean } | null): void {
    if (!speech) {
      this.held = null;
      if (this.queue.current) this.queue.cancel();
      return;
    }
    this.clearThinkingTimer(); // the answer is here: no "hmm" anymore
    if (speech.requestId !== this.answerId) {
      // A new answer: said aloud again, unless there is no voice at all.
      this.answerId = speech.requestId;
      this.voiceBroke = false;
      this.patch({ showText: this.textShown() });
    }
    if (this.filler) {
      this.held = speech; // finish the "hmm" first, then answer
      return;
    }
    this.queue.update(speech.requestId, speech.text, speech.done);
  }

  /**
   * BMO is thinking about `requestId` (null: not thinking). If that takes a moment, BMO
   * sometimes says a short "Hmmm..." (only with an audible voice and the microphone closed).
   */
  thinking(requestId: string | null): void {
    if (requestId === this.thinkingFor) return;
    this.thinkingFor = requestId;
    this.clearThinkingTimer();
    // Once per request: thinking again after a tool (a photo, a timer) stays quiet.
    if (!requestId || requestId === this.decidedFor || !this.deps.settings().thinkingSounds) return;
    this.decidedFor = requestId;
    const random = this.deps.random ?? Math.random;
    if (random() >= THINKING_CHANCE) return;
    const set = this.deps.setTimer ?? ((fn, ms) => setTimeout(fn, ms));
    this.thinkingTimer = set(() => {
      this.thinkingTimer = null;
      if (this.thinkingFor === requestId) void this.hmm(random);
    }, THINKING_DELAY_MS);
  }

  private clearThinkingTimer(): void {
    if (this.thinkingTimer === null) return;
    const clear = this.deps.clearTimer ?? ((h) => clearTimeout(h as ReturnType<typeof setTimeout>));
    clear(this.thinkingTimer);
    this.thinkingTimer = null;
  }

  private async hmm(random: () => number): Promise<void> {
    const provider = this.ttsProvider();
    if (!provider.audible || this.listening || this.filler || this.queue.current) return;
    let i = Math.floor(random() * THINKING_SOUNDS.length) % THINKING_SOUNDS.length;
    if (i === this.lastFiller) i = (i + 1) % THINKING_SOUNDS.length; // vary it
    this.lastFiller = i;
    const abort = new AbortController();
    this.filler = abort;
    const focus = this.deps.focus.request('speech', () => abort.abort());
    // The mouth moves with the sound, not during synthesis (the wake word stays closed
    // meanwhile: `this.filler` is set).
    const onStart = () => {
      if (this.filler === abort) this.patch({ talking: true });
    };
    try {
      const text = forSpeech(THINKING_SOUNDS[i] ?? 'Hmmm...'); // "Humm", "Bimo": never spelled
      await provider.speak(text, { ...this.speakOptions(), onStart }, abort.signal);
    } catch {
      // Interrupted or no voice: the answer does not depend on it.
    } finally {
      focus.release();
      if (this.filler === abort) this.filler = null;
      this.patch({ talking: false });
      const held = this.held;
      this.held = null;
      if (held && !abort.signal.aborted) this.queue.update(held.requestId, held.text, held.done);
      // Something louder took over (the microphone): the held answer is not said; tell the backend.
      else if (held) this.deps.speechEvent(held.requestId, 'cancelled');
    }
  }

  private stopThinkingSound(): void {
    this.clearThinkingTimer();
    this.held = null;
    this.filler?.abort();
    this.filler = null;
  }

  /** Stop talking now. */
  silence(): void {
    this.stopThinkingSound();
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

  // --- wake word -----------------------------------------------------------------------

  /**
   * Whether the screen allows listening for "Hey BMO" now: BMO's face, idle, no game (the
   * setting must be on too). Called by useVoice whenever that changes.
   */
  wakeWord(allowed: boolean): void {
    if (allowed === this.wakeAllowed) return;
    this.wakeAllowed = allowed;
    this.syncWake();
  }

  /** The latest wake word score (0..1; dashboard meter). */
  wakeScore(): number {
    return this.status.wake === 'listening' ? this.lastWakeScore : 0;
  }

  private get wakeOn(): boolean {
    return this.status.wake === 'loading' || this.status.wake === 'listening';
  }

  private wakeWanted(): boolean {
    return (
      this.wakeAllowed &&
      !this.wakeBlocked &&
      !this.waking &&
      this.deps.settings().wakeWord &&
      this.deps.config().microphoneAvailable &&
      this.status.mic === 'off' &&
      // BMO talking (or about to): its own voice must not wake it.
      !this.status.talking &&
      !this.filler &&
      !this.queue.current
    );
  }

  private syncWake(): void {
    if (this.syncing) return;
    this.syncing = true;
    try {
      const want = this.wakeWanted();
      if (want && !this.wakeOn) void this.openWake();
      else if (!want && this.wakeOn) this.closeWake();
      else if (!want && !this.deps.settings().wakeWord && this.status.wake !== 'off') {
        this.patch({ wake: 'off', wakeError: null });
      }
    } finally {
      this.syncing = false;
    }
  }

  private async openWake(): Promise<void> {
    const gen = ++this.wakeGen;
    this.wakeDevice = this.deps.settings().micDeviceId ?? null;
    this.lastWakeScore = 0;
    this.patch({ wake: 'loading', wakeError: null });
    let loaded: Awaited<ReturnType<NonNullable<VoiceDeps['wakeListener']>>>;
    try {
      loaded = await (this.deps.wakeListener ?? defaultWakeListener)();
    } catch (err) {
      // Missing files or a model/runtime problem: not the microphone's fault.
      this.wakeFailed(
        gen,
        err instanceof WakeModelMissing ? err : new WakeModelMissing(String(err)),
      );
      return;
    }
    const { label, listener } = loaded;
    try {
      if (gen !== this.wakeGen) return;
      this.wake = listener;
      await listener.start({
        deviceId: this.wakeDevice,
        threshold: () => this.deps.settings().wakeThreshold,
        onScore: (score) => {
          this.lastWakeScore = score;
        },
        onWake: () => void this.heard(gen),
        onError: (err) => this.wakeFailed(gen, err),
      });
      if (gen !== this.wakeGen) {
        listener.stop(); // closed while the microphone was opening
        return;
      }
      this.patch({ wake: 'listening', wakeLabel: label });
    } catch (err) {
      this.wakeFailed(gen, err);
    }
  }

  private closeWake(): void {
    this.wakeGen += 1;
    this.wake?.stop();
    this.lastWakeScore = 0;
    this.patch({ wake: 'off' });
  }

  private wakeFailed(gen: number, err: unknown): void {
    if (gen !== this.wakeGen) return;
    this.wakeGen += 1;
    this.wake?.stop();
    this.wakeBlocked = true; // until the setting, the microphone or the screen changes
    if (err instanceof WakeModelMissing) {
      const missing = err.message.includes('not found');
      this.patch({
        wake: 'unavailable',
        wakeError: missing ? 'modelos não encontrados' : `modelos não carregaram: ${err.message}`,
      });
      return;
    }
    const line = lineFor(err);
    this.patch({ wake: 'error', wakeError: line });
    this.deps.say(line);
  }

  /** "Hey BMO!": chime, then listen hands-free (as a tap on A). */
  private async heard(gen: number): Promise<void> {
    if (gen !== this.wakeGen) return;
    this.waking = true;
    this.closeWake();
    try {
      await (this.deps.chime ?? wakeChime)();
    } catch {
      // no sound: listen anyway
    } finally {
      this.waking = false;
    }
    if (this.wakeAllowed && !this.listening) await this.start(false);
    else this.syncWake();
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

  /**
   * One tap of a button that has no "hold" (the triangle in the music mode): listen
   * hands-free until the person stops talking; a second tap ends it.
   */
  async tap(): Promise<void> {
    if (this.status.mic === 'recording' && !this.status.hold) {
      await this.finish();
      return;
    }
    if (this.listening) return;
    await this.start(false);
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
    this.stopThinkingSound();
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
      if (this.status.mic === 'opening') this.patch({ mic: 'recording' });
    } catch (err) {
      // Cancelled or finished while the microphone was opening: nothing to report.
      if (session !== this.session || err instanceof MicCancelled) return;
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
    this.spokeAt = this.clock();
    try {
      if (this.recognizer) {
        const recognizer = this.recognizer;
        recognizer.stop();
        const text = await recognizer.done;
        if (session !== this.session) return;
        this.patch({
          metrics: { ...this.status.metrics, sttMs: Math.round(this.clock() - this.spokeAt) },
        });
        if (!text) return this.nothingHeard();
        this.deps.pushToTalk('end');
        await this.deps.sendText(text);
      } else if (this.recorder) {
        const recorder = this.recorder;
        const wav = await recorder.stop();
        if (session !== this.session) return;
        // Read after stop(): it lets the trained VAD judge the last frames (or hands the
        // verdict back to the level detector), which can change the answer.
        const heard = recorder.heardSpeech;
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
    this.wakeAllowed = false;
    if (this.wakeOn) this.closeWake();
    this.cancel();
    this.stopThinkingSound();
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

let sharedWake: Promise<{ label: string; listener: WakeListenerLike }> | null = null;

/** One listener per page: the models load once, the microphone opens on each start. */
function defaultWakeListener(): Promise<{ label: string; listener: WakeListenerLike }> {
  sharedWake ??= loadWakeModels().then(({ models, label }) => ({
    label,
    listener: new WakeWordListener(new WakeWordPipeline(models)),
  }));
  sharedWake.catch(() => {
    sharedWake = null;
  });
  return sharedWake;
}
