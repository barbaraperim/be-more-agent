import { describe, expect, it, vi } from 'vitest';
import { clientEventSchema } from '../../protocol/events';
import { AudioFocus } from '../audio/focus';
import { faceState } from '../face/look';
import { BrowserRecognizer, RecognitionError } from './browserStt';
import {
  DEFAULT_SPEECH_CONFIG,
  TAP_MS,
  THINKING_SOUNDS,
  VOICE_LINES,
  VoiceController,
  type SpeechConfig,
  type VoiceDeps,
  type WakeListenerLike,
} from './controller';
import { WakeModelMissing, type WakeListenerOptions } from './wakeword/listener';
import { CHUNK, Resampler, WakeWordPipeline, type WakeModels } from './wakeword/pipeline';
import { forSpeech } from './pronounce';
import { MIC_ERROR_LINES, MicCancelled, MicError, type RecorderOptions } from './recorder';
import { DEFAULT_VOICE_SETTINGS, type VoiceSettings } from './settings';
import { SpeechQueue, takeSentences, type SpeechPlaybackEvent } from './speechQueue';
import {
  BrowserTTSProvider,
  MockTTSProvider,
  PiperTTSProvider,
  TextOnlyTTSProvider,
  type TextToSpeechProvider,
} from './tts';
import { EndOfSpeechDetector } from './vad';
import { TARGET_RATE, concat, downsample, encodeWav, rms } from './wav';

const tick = () => new Promise((r) => setTimeout(r, 0));
const settle = async (n = 5) => {
  for (let i = 0; i < n; i++) await tick();
};

describe('wav', () => {
  it('encodes 16-bit mono PCM with a valid header', () => {
    const buf = encodeWav(new Float32Array([0, 1, -1, 0.5]), TARGET_RATE);
    const v = new DataView(buf);
    const tag = (o: number) => String.fromCharCode(...new Uint8Array(buf, o, 4));
    expect(tag(0)).toBe('RIFF');
    expect(tag(8)).toBe('WAVE');
    expect(v.getUint16(20, true)).toBe(1);
    expect(v.getUint16(22, true)).toBe(1);
    expect(v.getUint32(24, true)).toBe(16_000);
    expect(v.getUint16(34, true)).toBe(16);
    expect(v.getUint32(40, true)).toBe(8);
    expect(v.getInt16(46, true)).toBe(0x7fff);
    expect(v.getInt16(48, true)).toBe(-0x8000);
    expect(buf.byteLength).toBe(44 + 8);
  });

  it('downsamples 48 kHz to 16 kHz and concatenates chunks', () => {
    const input = concat([new Float32Array(480).fill(0.5), new Float32Array(480).fill(0.5)]);
    const out = downsample(input, 48_000);
    expect(out.length).toBe(320);
    expect(out[10]).toBeCloseTo(0.5);
    expect(() => downsample(input, 8_000)).toThrow();
    expect(downsample(input, 16_000)).toBe(input);
  });

  it('measures level', () => {
    expect(rms(new Float32Array([]))).toBe(0);
    expect(rms(new Float32Array([0.5, -0.5]))).toBeCloseTo(0.5);
  });
});

describe('end of speech detector', () => {
  const opts = {
    silenceMs: 1000,
    noSpeechMs: 3000,
    maxMs: 10_000,
    minThreshold: 0.02,
    maxThreshold: 0.1,
  };

  it('ends after silence following speech', () => {
    const d = new EndOfSpeechDetector(opts);
    for (let t = 0; t < 300; t += 50) expect(d.push(0.001, t)).toBe('continue');
    expect(d.push(0.2, 400)).toBe('continue');
    expect(d.heardSpeech).toBe(true);
    expect(d.push(0.001, 1300)).toBe('continue');
    expect(d.push(0.001, 1400)).toBe('end');
  });

  it('gives up when nobody speaks, and stops at the limit', () => {
    const quiet = new EndOfSpeechDetector(opts);
    expect(quiet.push(0, 0)).toBe('continue');
    expect(quiet.push(0, 3000)).toBe('no_speech');
    const talker = new EndOfSpeechDetector(opts);
    // Talking from the very first frame (during calibration) still counts as speech.
    for (let t = 0; t <= 9_900; t += 100) expect(talker.push(0.3, t)).toBe('continue');
    expect(talker.heardSpeech).toBe(true);
    expect(talker.push(0.3, 10_000)).toBe('max');
  });

  it('adapts to background noise', () => {
    const d = new EndOfSpeechDetector(opts);
    for (let t = 0; t < 300; t += 20) d.push(0.03, t); // noisy room
    expect(d.push(0.08, 400)).toBe('continue');
    expect(d.heardSpeech).toBe(false); // below 3× the noise floor
    d.push(0.3, 500);
    expect(d.heardSpeech).toBe(true);
  });
});

describe('audio focus', () => {
  it('stops lower priorities, ducks music under speech, ignores higher ones', () => {
    const focus = new AudioFocus();
    const lost: string[] = [];
    focus.request('music', (kind) => lost.push(`music:${kind}`));
    const speech = focus.request('speech', (kind, by) => lost.push(`speech:${kind}:${by}`));
    expect(lost).toEqual(['music:duck']);
    expect(focus.owners()).toEqual(['music', 'speech']);
    focus.request('microphone', () => lost.push('mic'));
    expect(lost).toContain('speech:stop:microphone');
    // Music stays ducked under the microphone (restored afterwards), BMO's voice stops.
    expect(focus.owners()).toEqual(['music', 'microphone']);
    expect(focus.canPlay('speech')).toBe(false);
    speech.release(); // already gone: harmless
    expect(focus.canPlay('microphone')).toBe(true); // a second turn may still listen
  });

  it('notifies listeners and frees on release', () => {
    const focus = new AudioFocus();
    const seen: string[][] = [];
    focus.subscribe((o) => seen.push(o));
    const h = focus.request('microphone', () => undefined);
    h.release();
    expect(seen).toEqual([['microphone'], []]);
    expect(focus.canPlay('effects')).toBe(true);
  });
});

describe('sentence splitting', () => {
  it('splits finished sentences and keeps the rest', () => {
    expect(takeSentences('Oi! Tudo bem? Eu sou')).toEqual([['Oi!', 'Tudo bem?'], 'Eu sou']);
    expect(takeSentences('Oi! Tudo bem? Eu sou', true)).toEqual([
      ['Oi!', 'Tudo bem?', 'Eu sou'],
      '',
    ]);
    expect(takeSentences('São 15:30 agora')[0]).toEqual([]); // no space after ':'
    expect(takeSentences('Fim.')).toEqual([[], 'Fim.']); // might continue
  });

  it('cuts very long runs without punctuation', () => {
    const long = 'palavra '.repeat(60);
    const [parts, rest] = takeSentences(long);
    expect(parts.length).toBeGreaterThan(0);
    for (const p of parts) expect(p.length).toBeLessThanOrEqual(220);
    expect((parts.join(' ') + ' ' + rest).split(/\s+/).filter(Boolean)).toHaveLength(60);
  });
});

function makeQueue(tts = new MockTTSProvider(1)) {
  const events: SpeechPlaybackEvent[] = [];
  const active: boolean[] = [];
  const focus = new AudioFocus();
  const queue = new SpeechQueue({
    provider: () => tts,
    options: () => ({ voiceId: null, rate: 1, pitch: 1, volume: 1, lang: 'pt-BR' }),
    focus,
    onEvent: (e) => events.push(e),
    onActive: (a) => active.push(a),
  });
  const names = () => events.map((e) => e.name.replace('speech.', ''));
  return { queue, events, names, active, tts, focus };
}

describe('speech queue', () => {
  it('speaks sentences while the answer streams, then completes', async () => {
    const q = makeQueue();
    q.queue.update('r1', 'Oi! Eu', false);
    q.queue.update('r1', 'Oi! Eu sou o BMO. Vamos', false);
    q.queue.update('r1', 'Oi! Eu sou o BMO. Vamos jogar?', true);
    await vi.waitFor(() => expect(q.names()).toContain('completed'));
    expect(q.tts.spoken).toEqual(['Oi!', 'Eu sou o Bimo.', 'Vamos jogar?']);
    expect(q.names()).toEqual([
      'started',
      'chunkStarted',
      'chunkStarted',
      'chunkStarted',
      'completed',
    ]);
    expect(q.active.at(-1)).toBe(false);
    expect(q.focus.owners()).toEqual([]);
  });

  it('is cancelled by a new request and by the microphone taking focus', async () => {
    const q = makeQueue(new MockTTSProvider(20));
    q.queue.update('r1', 'Uma frase bem longa para falar. Outra.', true);
    await tick();
    q.queue.update('r2', 'Nova!', true);
    await vi.waitFor(() => expect(q.names()).toContain('completed'));
    expect(q.events.find((e) => e.name === 'speech.cancelled')?.requestId).toBe('r1');
    expect(q.events.at(-1)).toMatchObject({ name: 'speech.completed', requestId: 'r2' });

    q.queue.update('r3', 'Falando sem parar agora mesmo.', true);
    await tick();
    q.focus.request('microphone', () => undefined);
    expect(q.events.at(-1)).toMatchObject({ name: 'speech.cancelled', requestId: 'r3' });
    expect(q.queue.current).toBeNull();
  });

  it('restarts when the final text replaces a partial answer', async () => {
    const q = makeQueue();
    q.queue.update('r1', 'Começando a ', false);
    q.queue.update('r1', 'BMO precisa recuperar o fôlego.', true);
    await vi.waitFor(() => expect(q.names()).toContain('completed'));
    expect(q.tts.spoken).toEqual(['Bimo precisa recuperar o fôlego.']);
  });

  it('reports completion for an empty answer, and failures', async () => {
    const q = makeQueue();
    q.queue.update('r1', '', true);
    expect(q.events).toEqual([{ name: 'speech.completed', requestId: 'r1' }]);

    const f = makeQueue(new MockTTSProvider(0, true));
    f.queue.update('r2', 'Oi!', true);
    await vi.waitFor(() => expect(f.names()).toContain('failed'));
    expect(f.queue.current).toBeNull();
  });
});

describe('speech queue fallback', () => {
  it('keeps talking with the fallback when the voice breaks mid-answer', async () => {
    const broken = new MockTTSProvider(0, true);
    const spare = new MockTTSProvider(0);
    const events: SpeechPlaybackEvent[] = [];
    const queue = new SpeechQueue({
      provider: () => broken,
      fallback: (failed) => (failed === broken ? spare : null),
      options: () => ({ voiceId: null, rate: 1, pitch: 1, volume: 1, lang: 'pt-BR' }),
      focus: new AudioFocus(),
      onEvent: (e) => events.push(e),
      onActive: () => undefined,
    });
    queue.update('r1', 'Oi! Tudo bem?', true);
    await vi.waitFor(() => expect(events.at(-1)?.name).toBe('speech.completed'));
    expect(spare.spoken).toEqual(['Oi!', 'Tudo bem?']);
    expect(events.some((e) => e.name === 'speech.failed')).toBe(false);
  });
});

/** A voice that takes a while to make each sentence (Piper on the Pi), driven by the test. */
function slowVoice() {
  let calls = 0;
  let startSound = (): void => undefined;
  let endSound = (): void => undefined;
  const provider: TextToSpeechProvider = {
    name: 'piper',
    audible: true,
    available: () => true,
    voices: () => [],
    speak: (_text, options, signal) =>
      new Promise<void>((resolve, reject) => {
        calls += 1;
        startSound = () => options.onStart?.();
        endSound = resolve;
        signal.addEventListener('abort', () => reject(new DOMException('', 'AbortError')));
      }),
  };
  return {
    provider,
    calls: () => calls,
    startSound: () => startSound(),
    endSound: () => endSound(),
  };
}

describe('mouth follows the sound', () => {
  function queueWith(voice: TextToSpeechProvider) {
    const active: boolean[] = [];
    const events: SpeechPlaybackEvent[] = [];
    const queue = new SpeechQueue({
      provider: () => voice,
      options: () => ({ voiceId: null, rate: 1, pitch: 1, volume: 1, lang: 'pt-BR' }),
      focus: new AudioFocus(),
      onEvent: (e) => events.push(e),
      onActive: (a) => active.push(a),
    });
    return { queue, active, events };
  }

  it('stays still while the voice is being made, and moves only while it plays', async () => {
    const v = slowVoice();
    const q = queueWith(v.provider);
    q.queue.update('r1', 'Oi! Tudo bem?', true);
    await tick();
    expect(v.calls()).toBe(1); // synthesizing the first sentence: silent
    expect(q.active).not.toContain(true);
    v.startSound();
    expect(q.active.at(-1)).toBe(true);
    v.endSound();
    await vi.waitFor(() => expect(v.calls()).toBe(2));
    // Between sentences (the next one is being made): still again.
    expect(q.active.at(-1)).toBe(false);
    v.startSound();
    expect(q.active.at(-1)).toBe(true);
    v.endSound();
    await vi.waitFor(() => expect(q.events.at(-1)?.name).toBe('speech.completed'));
    expect(q.active.at(-1)).toBe(false);
  });

  it('never starts moving for a sentence that was cancelled before its sound', async () => {
    const v = slowVoice();
    const q = queueWith(v.provider);
    q.queue.update('r1', 'Uma resposta longa.', true);
    await tick();
    q.queue.cancel();
    v.startSound(); // the audio element answers late
    expect(q.active).not.toContain(true);
  });
});

describe('tts providers', () => {
  it('text-only waits a reading time and can be aborted', async () => {
    vi.useFakeTimers();
    try {
      const p = new TextOnlyTTSProvider();
      const ctrl = new AbortController();
      const done = p.speak('Oi', DEFAULT_OPTS, ctrl.signal);
      ctrl.abort();
      await expect(done).rejects.toMatchObject({ name: 'AbortError' });
      expect(p.audible).toBe(false);
    } finally {
      vi.useRealTimers();
    }
  });

  it('browser speech picks a Brazilian voice and stops on abort', async () => {
    const spoken: { text: string; voice: unknown; pitch: number }[] = [];
    let current: { onend?: () => void; onerror?: (e: unknown) => void } | null = null;
    class Utterance {
      voice: unknown = null;
      lang = '';
      rate = 1;
      pitch = 1;
      volume = 1;
      onend?: () => void;
      onerror?: (e: unknown) => void;
      constructor(readonly text: string) {}
    }
    vi.stubGlobal('SpeechSynthesisUtterance', Utterance);
    const voices = [
      { voiceURI: 'en', name: 'English', lang: 'en-US', localService: true },
      { voiceURI: 'pt-pt', name: 'Joana', lang: 'pt-PT', localService: true },
      { voiceURI: 'pt-br', name: 'Luciana', lang: 'pt_BR', localService: false },
    ] as unknown as SpeechSynthesisVoice[];
    const synth = {
      getVoices: () => voices,
      speak: (u: Utterance) => {
        spoken.push({ text: u.text, voice: u.voice, pitch: u.pitch });
        current = u;
      },
      cancel: vi.fn(),
    };
    try {
      const p = new BrowserTTSProvider(synth as never);
      expect(p.available()).toBe(true);
      expect(p.voices().map((v) => v.id)).toEqual(['en', 'pt-pt', 'pt-br']);
      const first = p.speak('Oi!', { ...DEFAULT_OPTS, pitch: 1.4 }, new AbortController().signal);
      current!.onend?.();
      await first;
      expect(spoken[0]).toMatchObject({ text: 'Oi!', pitch: 1.4 });
      expect((spoken[0]!.voice as SpeechSynthesisVoice).voiceURI).toBe('pt-br');

      const ctrl = new AbortController();
      const second = p.speak('Tchau!', DEFAULT_OPTS, ctrl.signal);
      ctrl.abort();
      await expect(second).rejects.toMatchObject({ name: 'AbortError' });
      expect(synth.cancel).toHaveBeenCalled();

      const third = p.speak('Erro', DEFAULT_OPTS, new AbortController().signal);
      current!.onerror?.({ error: 'synthesis-failed' });
      await expect(third).rejects.toMatchObject({ reason: 'synthesis-failed' });
    } finally {
      vi.unstubAllGlobals();
    }
  });
});

const DEFAULT_OPTS = { voiceId: null, rate: 1, pitch: 1, volume: 1, lang: 'pt-BR' };

describe('browser recognizer', () => {
  class FakeRecognition {
    static last: FakeRecognition;
    lang = '';
    interimResults = false;
    continuous = true;
    maxAlternatives = 0;
    onresult: ((e: unknown) => void) | null = null;
    onerror: ((e: { error: string }) => void) | null = null;
    onend: (() => void) | null = null;
    started = false;
    constructor() {
      FakeRecognition.last = this;
    }
    start() {
      this.started = true;
    }
    stop() {
      this.onend?.();
    }
    abort() {
      this.onerror?.({ error: 'aborted' });
      this.onend?.();
    }
    say(text: string, isFinal: boolean) {
      this.onresult?.({ resultIndex: 0, results: [{ isFinal, 0: { transcript: text } }] });
    }
  }

  it('collects interim and final text in pt-BR', async () => {
    const interim: string[] = [];
    const r = new BrowserRecognizer('pt-BR', (t) => interim.push(t), FakeRecognition as never);
    const fake = FakeRecognition.last;
    expect(fake).toMatchObject({ lang: 'pt-BR', interimResults: true, started: true });
    fake.say('oi', false);
    fake.say('oi BMO', true);
    r.stop();
    await expect(r.done).resolves.toBe('oi BMO');
    expect(interim).toEqual(['oi', 'oi BMO']);
  });

  it('keeps interim text when stopped early, and rejects real errors', async () => {
    const r = new BrowserRecognizer('pt-BR', () => undefined, FakeRecognition as never);
    FakeRecognition.last.say('que horas', false);
    r.stop();
    await expect(r.done).resolves.toBe('que horas');

    const denied = new BrowserRecognizer('pt-BR', () => undefined, FakeRecognition as never);
    FakeRecognition.last.onerror?.({ error: 'not-allowed' });
    await expect(denied.done).rejects.toBeInstanceOf(RecognitionError);
    expect(() => new BrowserRecognizer('pt-BR', () => undefined, null)).toThrow(RecognitionError);
  });
});

// --- controller --------------------------------------------------------------------------

class FakeRecorder {
  heardSpeech = true;
  started = false;
  aborted = false;
  options: RecorderOptions = {};
  fail: unknown = null;
  async start(options: RecorderOptions = {}) {
    if (this.fail) throw this.fail;
    this.options = options;
    this.started = true;
  }
  async stop() {
    return new Blob([new Uint8Array(44)], { type: 'audio/wav' });
  }
  abort() {
    this.aborted = true;
  }
}

function makeController(
  opts: {
    stt?: 'browser' | 'backend';
    config?: Partial<SpeechConfig>;
    recognizerText?: string;
    recognizerError?: unknown;
    settings?: Partial<VoiceSettings>;
    deps?: Partial<VoiceDeps>;
  } = {},
) {
  const calls: string[] = [];
  const lines: string[] = [];
  const speech: string[] = [];
  const recorder = new FakeRecorder();
  let clock = 0;
  let resolveRecognition: ((t: string) => void) | null = null;
  const tts = new MockTTSProvider(1);
  const config: SpeechConfig = {
    ...DEFAULT_SPEECH_CONFIG,
    sttMode: opts.stt ?? 'backend',
    ttsProvider: 'mock',
    ...opts.config,
  };
  const deps: VoiceDeps = {
    focus: new AudioFocus(),
    settings: () => ({ ...DEFAULT_VOICE_SETTINGS, ...opts.settings }),
    config: () => config,
    pushToTalk: (a) => calls.push(`ptt:${a}`),
    speechEvent: (rid, s) => speech.push(`${rid}:${s}`),
    sendText: async (t) => calls.push(`text:${t}`),
    sendAudio: async (wav) => calls.push(`audio:${wav.size}`),
    say: (l) => lines.push(l),
    recorder: () => recorder,
    recognitionAvailable: () => true,
    recognizer: () => {
      if (opts.recognizerError) throw opts.recognizerError;
      let reject: (e: unknown) => void = () => undefined;
      const done = new Promise<string>((res, rej) => {
        resolveRecognition = res;
        reject = rej;
      });
      return {
        done,
        stop: () => resolveRecognition?.(opts.recognizerText ?? 'que horas são'),
        abort: () => reject(new RecognitionError('aborted')),
      };
    },
    ttsProviders: { mock: tts },
    now: () => clock,
    ...opts.deps,
  };
  const c = new VoiceController(deps);
  return {
    c,
    calls,
    lines,
    speech,
    recorder,
    tts,
    advance: (ms: number) => (clock += ms),
    endRecognition: (t: string) => resolveRecognition?.(t),
  };
}

describe('voice controller', () => {
  it('hold A to talk: records, uploads WAV on release', async () => {
    const h = makeController();
    await h.c.press();
    expect(h.c.get().mic).toBe('recording');
    expect(h.recorder.started).toBe(true);
    h.advance(TAP_MS + 500);
    await h.c.release();
    expect(h.calls).toEqual(['ptt:start', 'ptt:end', 'audio:44']);
    expect(h.c.get().mic).toBe('off');
  });

  it('tap A: keeps listening until end of speech', async () => {
    const h = makeController();
    await h.c.press();
    h.advance(100);
    await h.c.release();
    expect(h.c.get()).toMatchObject({ mic: 'recording', hold: false });
    h.recorder.options.onAutoStop?.('end');
    await settle();
    expect(h.calls).toEqual(['ptt:start', 'ptt:end', 'audio:44']);
    expect(h.c.get().mic).toBe('off');
  });

  it('a second tap finishes a hands-free recording', async () => {
    const h = makeController();
    await h.c.press();
    await h.c.release(); // tap
    await h.c.press(); // done
    expect(h.calls.at(-1)).toBe('audio:44');
  });

  it('silence is not uploaded', async () => {
    const h = makeController();
    h.recorder.heardSpeech = false;
    await h.c.start(true);
    await h.c.finish();
    expect(h.calls).toEqual(['ptt:start', 'ptt:cancel']);
    expect(h.lines).toEqual([VOICE_LINES.noSpeech]);
  });

  it('asks whether speech was heard only after the recorder finished judging', async () => {
    const h = makeController();
    h.recorder.heardSpeech = false; // the trained VAD is still behind...
    const stop = h.recorder.stop.bind(h.recorder);
    h.recorder.stop = async () => {
      h.recorder.heardSpeech = true; // ...and catches up (or falls back) inside stop()
      return stop();
    };
    await h.c.start(true);
    await h.c.finish();
    expect(h.calls).toEqual(['ptt:start', 'ptt:end', 'audio:44']);
  });

  it('a finish while the microphone opens is not reported as a microphone error', async () => {
    const h = makeController();
    h.recorder.fail = new MicCancelled();
    await h.c.start(true);
    expect(h.lines).toEqual([]);
  });

  it('browser recognition sends the transcript as a voice message', async () => {
    const h = makeController({ stt: 'browser' });
    await h.c.start(true);
    await h.c.finish();
    expect(h.calls).toEqual(['ptt:start', 'ptt:end', 'text:que horas são']);
  });

  it('browser recognition finishing on its own sends too', async () => {
    const h = makeController({ stt: 'browser' });
    await h.c.start(false);
    h.endRecognition('oi BMO');
    await settle();
    expect(h.calls).toEqual(['ptt:start', 'ptt:end', 'text:oi BMO']);
  });

  it('falls back to backend transcription without Web Speech', () => {
    const h = makeController({ stt: 'browser' });
    expect(h.c.sttMode()).toBe('browser');
    const none = new VoiceController({
      ...({} as VoiceDeps),
      focus: new AudioFocus(),
      settings: () => DEFAULT_VOICE_SETTINGS,
      config: () => DEFAULT_SPEECH_CONFIG,
      recognitionAvailable: () => false,
    });
    expect(none.sttMode()).toBe('backend');
  });

  it('settings override the backend default', () => {
    const h = makeController({ stt: 'browser', settings: { sttMode: 'backend', tts: 'text' } });
    expect(h.c.sttMode()).toBe('backend');
    expect(h.c.ttsProvider().name).toBe('text');
  });

  it('cancel discards the recording', async () => {
    const h = makeController();
    await h.c.start(true);
    h.c.cancel();
    expect(h.recorder.aborted).toBe(true);
    expect(h.calls).toEqual(['ptt:start', 'ptt:cancel']);
    await h.c.finish(); // nothing left
    expect(h.calls).toHaveLength(2);
  });

  it('explains microphone problems in pt-BR', async () => {
    const h = makeController();
    h.recorder.fail = new MicError('denied', 'nope');
    await h.c.start(true);
    expect(h.calls).toEqual(['ptt:start', 'ptt:cancel']);
    expect(h.lines).toEqual([MIC_ERROR_LINES.denied]);
    expect(h.c.get().mic).toBe('off');

    const r = makeController({ stt: 'browser', recognizerError: new RecognitionError('network') });
    await r.c.start(true);
    expect(r.lines).toEqual([VOICE_LINES.recognitionNetwork]);
  });

  it('refuses when the microphone is disabled', async () => {
    const h = makeController({ config: { microphoneAvailable: false } });
    await h.c.press();
    expect(h.calls).toEqual([]);
    expect(h.lines).toEqual([VOICE_LINES.disabled]);
  });

  it('speaks answers and reports playback; pressing A interrupts BMO', async () => {
    const h = makeController();
    h.c.speech({ requestId: 'r1', text: 'Oi! Tudo bem?', done: true });
    await vi.waitFor(() => expect(h.speech).toContain('r1:completed'));
    expect(h.speech).toEqual(['r1:started', 'r1:completed']);
    expect(h.tts.spoken).toEqual(['Oi!', 'Tudo bem?']);

    h.c.speech({
      requestId: 'r2',
      text: 'Uma resposta bem comprida, para ser interrompida.',
      done: true,
    });
    await tick();
    expect(h.c.get().talking).toBe(true);
    await h.c.press();
    expect(h.speech.slice(-2)).toEqual(['r2:started', 'r2:cancelled']);
    expect(h.c.get().talking).toBe(false);
    expect(h.c.get().log.map((e) => e.name)).toContain('speech.chunkStarted');
  });
});

describe('answer written on screen', () => {
  it('is not written while BMO says it aloud', () => {
    const h = makeController();
    expect(h.c.get().showText).toBe(false);
    h.c.speech({ requestId: 'r1', text: 'Oi! Tudo bem?', done: true });
    expect(h.c.get().showText).toBe(false);
  });

  it('is written when there is no audible voice', () => {
    const h = makeController({ settings: { tts: 'text' } });
    expect(h.c.get().showText).toBe(true);
  });

  it('is written when the voice breaks, and the next answer is said aloud again', async () => {
    const h = makeController({ deps: { ttsProviders: { mock: new MockTTSProvider(0, true) } } });
    expect(h.c.get().showText).toBe(false);
    h.c.speech({ requestId: 'r1', text: 'Oi! Tudo bem?', done: true });
    await vi.waitFor(() => expect(h.c.get().showText).toBe(true));
    h.c.speech({ requestId: 'r2', text: 'Outra coisa.', done: false });
    expect(h.c.get().showText).toBe(false);
  });
});

describe('face follows the voice', () => {
  it('talks while audio plays and rests between sentences', () => {
    expect(faceState('thinking', true, true)).toBe('speaking');
    expect(faceState('speaking', false, true)).toBe('idle');
    expect(faceState('speaking', true, true)).toBe('speaking');
    expect(faceState('speaking', false, false)).toBe('speaking');
    expect(faceState('listening', false, true)).toBe('listening');
  });
});

describe('protocol', () => {
  it('validates push_to_talk', () => {
    expect(clientEventSchema.safeParse({ type: 'push_to_talk', action: 'start' }).success).toBe(
      true,
    );
    expect(clientEventSchema.safeParse({ type: 'push_to_talk', action: 'hold' }).success).toBe(
      false,
    );
  });
});

describe('pronunciation', () => {
  it('says BMO as "Bimo" and leaves other words alone', () => {
    expect(forSpeech('BMO acha que sim! O bmo, BMO.')).toBe('Bimo acha que sim! O Bimo, Bimo.');
    expect(forSpeech('BMOX e SUBMODO')).toBe('BMOX e SUBMODO');
  });

  it('hums "hmm" instead of spelling it', () => {
    expect(forSpeech('Hmmm...')).toBe('Humm...');
    expect(forSpeech('Hmm, boa pergunta!')).toBe('Humm, boa pergunta!');
    expect(forSpeech('Hmmm, hmmm...')).toBe('Humm, Humm...');
    expect(forSpeech('Mmm, que delícia')).toBe('Humm, que delícia');
    expect(forSpeech('hm')).toBe('Humm');
    // Words with a vowel are said as they are.
    expect(forSpeech('Humm, deixa o BMO pensar...')).toBe('Humm, deixa o Bimo pensar...');
    expect(forSpeech('Hum, hambúrguer a 5 km')).toBe('Hum, hambúrguer a 5 km');
  });

  it('says common English words the Brazilian way', () => {
    expect(forSpeech('O Wi-Fi caiu.')).toBe('O uai-fai caiu.');
    for (const w of ['wifi', 'WI-FI', 'Wi Fi', 'wi-fi']) expect(forSpeech(w)).toBe('uai-fai');
    expect(forSpeech('Toca no Spotify, BMO!')).toBe('Toca no Spótifai, Bimo!');
    expect(forSpeech('Dei like em três cookies.')).toBe('Dei láiqui em três cúquis.');
    expect(forSpeech('Hip-hop ou jazz?')).toBe('rip róp ou djéz?');
    expect(forSpeech('Conecta o fone Bluetooth no iPhone')).toBe(
      'Conecta o fone blutúfi no aifône',
    );
  });

  it('says temperatures in "graus célsius", not "graus cê"', () => {
    expect(forSpeech('Está 25ºC lá fora.')).toBe('Está 25 graus célsius lá fora.');
    expect(forSpeech('Está 25 °C lá fora.')).toBe('Está 25 graus célsius lá fora.');
    expect(forSpeech('Entre 18°C e 22,5 °c.')).toBe('Entre 18 graus célsius e 22,5 graus célsius.');
    expect(forSpeech('Fez 1°C, depois -1 ºC e 21°C.')).toBe(
      'Fez 1 grau célsius, depois -1 grau célsius e 21 graus célsius.',
    );
    expect(forSpeech('Uns 30° hoje, 1° ontem.')).toBe('Uns 30 graus hoje, 1 grau ontem.');
    // º without a C is an ordinal, and a C that starts a word is not Celsius.
    const same = 'Ficou em 1º lugar, no 2º Clube.';
    expect(forSpeech(same)).toBe(same);
  });

  it('leaves alone words the voice already says well, and words that only contain one', () => {
    const same =
      'Estou online: o game, a playlist, o e-mail, o app e o site. Likely, wowza, Spotifyzinho.';
    expect(forSpeech(same)).toBe(same);
  });

  it('leaves nothing for Piper to spell in the thinking sounds', () => {
    for (const sound of THINKING_SOUNDS) {
      expect(forSpeech(sound)).not.toMatch(/\bh+m+\b|\bm{3,}\b|\bBMO\b/i);
    }
  });

  it('is applied to what the speech queue says, not to what it reports', async () => {
    const q = makeQueue();
    q.queue.update('r1', 'Oi, eu sou o BMO! O Wi-Fi voltou.', true);
    await vi.waitFor(() => expect(q.names()).toContain('completed'));
    expect(q.tts.spoken).toEqual(['Oi, eu sou o Bimo!', 'O uai-fai voltou.']);
    expect(q.events.find((e) => e.chunk)?.chunk).toBe('Oi, eu sou o BMO!');
    expect(q.events.filter((e) => e.chunk).at(-1)?.chunk).toBe('O Wi-Fi voltou.');
  });
});

describe('thinking sounds', () => {
  function thinker(roll = 0, settings: Partial<VoiceSettings> = {}) {
    const timers: (() => void)[] = [];
    // A deterministic dice and timers.
    const h = makeController({
      settings,
      deps: {
        random: () => roll,
        setTimer: (fn) => timers.push(fn),
        clearTimer: () => timers.splice(0),
      },
    });
    return { ...h, fire: () => timers.splice(0).forEach((f) => f()), timers };
  }

  it('has thinking sounds that also fit a command, not only a question', () => {
    // "BMO, feche o vídeo" once got "Hmm, boa pergunta!" before the video closed.
    for (const sound of THINKING_SOUNDS) expect(sound).not.toMatch(/pergunta|perguntou/i);
  });

  it('sometimes says a short "hmm" when thinking takes a moment, then the answer', async () => {
    const h = thinker(0);
    h.c.thinking('r1');
    expect(h.timers).toHaveLength(1);
    h.fire();
    expect(h.c.get().talking).toBe(true);
    expect(THINKING_SOUNDS.map(forSpeech)).toContain(h.tts.spoken[0]); // said as pronounced
    // The answer arrives while BMO is still saying "hmm": it waits, it is not cut.
    h.c.speech({ requestId: 'r1', text: 'Oi! Tudo bem.', done: true });
    expect(h.speech).toEqual([]);
    await vi.waitFor(() => expect(h.speech).toEqual(['r1:started', 'r1:completed']));
    expect(h.tts.spoken.slice(1)).toEqual(['Oi!', 'Tudo bem.']);
  });

  it('only sometimes, once per request, and never when the answer is quick', () => {
    const quiet = thinker(0.9);
    quiet.c.thinking('r1');
    expect(quiet.timers).toHaveLength(0);

    const h = thinker(0);
    h.c.thinking('r1');
    h.c.speech({ requestId: 'r1', text: 'Oi', done: false }); // answer before the delay
    expect(h.timers).toHaveLength(0);
    h.c.thinking(null);
    h.c.thinking('r1'); // thinking again after a tool: still quiet
    expect(h.timers).toHaveLength(0);
  });

  it('can be turned off, and the microphone stops it at once', async () => {
    const off = thinker(0, { thinkingSounds: false });
    off.c.thinking('r1');
    expect(off.timers).toHaveLength(0);

    const h = thinker(0);
    h.c.thinking('r2');
    h.fire();
    expect(h.c.get().talking).toBe(true);
    await h.c.press();
    await vi.waitFor(() => expect(h.c.get().talking).toBe(false));
  });
});

describe('hybrid routing: local voice and latency', () => {
  it('local-only mode never uses Web Speech, even when asked to', async () => {
    const h = makeController({ stt: 'browser', config: { localOnly: true } });
    await h.c.press();
    h.advance(TAP_MS + 500);
    await h.c.release();
    expect(h.calls).toEqual(['ptt:start', 'ptt:end', 'audio:44']);
  });

  it('local-only browser speech refuses online voices', async () => {
    vi.stubGlobal(
      'SpeechSynthesisUtterance',
      class {
        constructor(readonly text: string) {}
      },
    );
    const voices = [
      { voiceURI: 'pt-br', name: 'Luciana', lang: 'pt-BR', localService: false },
      { voiceURI: 'en', name: 'English', lang: 'en-US', localService: true },
    ] as unknown as SpeechSynthesisVoice[];
    const synth = { getVoices: () => voices, speak: vi.fn(), cancel: vi.fn() };
    try {
      const p = new BrowserTTSProvider(synth as never);
      expect(p.pickVoice(null, 'pt-BR', true)).toBeNull();
      expect(p.pickVoice(null, 'pt-BR')?.voiceURI).toBe('pt-br');
      const res = p.speak('Oi', { ...DEFAULT_OPTS, localOnly: true }, new AbortController().signal);
      await expect(res).rejects.toMatchObject({ reason: 'no_local_voice' });
      expect(synth.speak).not.toHaveBeenCalled();
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('Piper: synthesized on the backend, played as audio, stops on abort', async () => {
    const played: { src: string; paused: boolean; onended?: () => void }[] = [];
    class FakeAudio {
      volume = 1;
      playbackRate = 1;
      paused = false;
      onplaying?: () => void;
      onended?: () => void;
      onerror?: () => void;
      constructor(readonly src: string) {
        played.push(this);
      }
      play() {
        queueMicrotask(() => this.onplaying?.());
        return Promise.resolve();
      }
      pause() {
        this.paused = true;
      }
    }
    vi.stubGlobal('Audio', FakeAudio);
    const revoke = vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => undefined);
    vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:wav');
    const bodies: string[] = [];
    const fetchImpl = vi.fn(async (_url: unknown, init?: RequestInit) => {
      bodies.push(String(init?.body));
      return new Response(new Blob(['RIFF']), { status: 200 });
    });
    try {
      const p = new PiperTTSProvider(() => true, fetchImpl as unknown as typeof fetch);
      expect(p.available()).toBe(true);
      expect(new PiperTTSProvider(() => false).available()).toBe(false);
      const onStart = vi.fn();
      const first = p.speak('Oi!', { ...DEFAULT_OPTS, onStart }, new AbortController().signal);
      await vi.waitFor(() => expect(onStart).toHaveBeenCalled());
      played[0]?.onended?.();
      await first;
      expect(bodies).toEqual([JSON.stringify({ text: 'Oi!' })]);
      expect(fetchImpl.mock.calls[0]?.[0]).toBe('/api/speech/synthesize');
      expect(p.lastSynthesisMs).not.toBeNull();
      expect(revoke).toHaveBeenCalledWith('blob:wav');

      const ctrl = new AbortController();
      const second = p.speak('Tchau', DEFAULT_OPTS, ctrl.signal);
      await vi.waitFor(() => expect(played).toHaveLength(2));
      ctrl.abort();
      await expect(second).rejects.toMatchObject({ name: 'AbortError' });
      expect(played[1]?.paused).toBe(true);

      // The dashboard's adjustments to BMO's voice go with each sentence.
      const tuned = p.speak(
        'Oba!',
        { ...DEFAULT_OPTS, bmoVoice: { pitchHz: 300, presence: false } },
        new AbortController().signal,
      );
      await vi.waitFor(() => expect(played).toHaveLength(3));
      played[2]?.onended?.();
      await tuned;
      expect(bodies.at(-1)).toBe(
        JSON.stringify({ text: 'Oba!', voice: { pitchHz: 300, presence: false } }),
      );
      // Nothing changed in the dashboard: the backend's defaults, no `voice` field.
      const plain = p.speak('Oi', { ...DEFAULT_OPTS, bmoVoice: {} }, new AbortController().signal);
      await vi.waitFor(() => expect(played).toHaveLength(4));
      played[3]?.onended?.();
      await plain;
      expect(bodies.at(-1)).toBe(JSON.stringify({ text: 'Oi' }));

      const broken = new PiperTTSProvider(
        () => true,
        (async () => new Response('x', { status: 503 })) as unknown as typeof fetch,
      );
      await expect(
        broken.speak('Oi', DEFAULT_OPTS, new AbortController().signal),
      ).rejects.toMatchObject({ reason: 'piper' });

      // A speaker that never plays nor ends: a playback failure, not "talking" forever.
      vi.useFakeTimers();
      FakeAudio.prototype.play = () => Promise.resolve();
      const stuck = p.speak('Oi', DEFAULT_OPTS, new AbortController().signal);
      const failed = expect(stuck).rejects.toMatchObject({ reason: 'playback' });
      await vi.advanceTimersByTimeAsync(9000);
      await failed;
    } finally {
      vi.useRealTimers();
      vi.restoreAllMocks();
      vi.unstubAllGlobals();
    }
  });

  it('without Piper installed, the browser voice speaks instead', () => {
    const browser = new MockTTSProvider();
    const h = makeController({
      config: { ttsProvider: 'piper', piper: { available: false, note: 'não instalado' } },
      deps: { ttsProviders: { browser: browser as never } },
    });
    // The mock stands in the browser slot here.
    expect(h.c.get().tts).toBe('mock');
  });

  it('measures how long until BMO starts talking after the user stops', async () => {
    const h = makeController();
    await h.c.press();
    h.advance(TAP_MS + 500);
    await h.c.release(); // the user stopped talking at this moment
    h.advance(900); // transcription + model
    h.c.speech({ requestId: 'r1', text: 'Oi!', done: true });
    await vi.waitFor(() => expect(h.speech).toContain('r1:completed'));
    expect(h.c.get().metrics.e2eMs).toBe(900);
    expect(h.c.get().metrics.ttsMs).toBe(0);
  });
});

class FakeWake implements WakeListenerLike {
  options: WakeListenerOptions | null = null;
  starts = 0;
  stops = 0;
  fail: unknown = null;
  async start(options: WakeListenerOptions) {
    this.starts += 1;
    if (this.fail) throw this.fail;
    this.options = options;
  }
  stop() {
    this.stops += 1;
    this.options = null;
  }
  get active() {
    return this.options !== null;
  }
}

function makeWake(settings: Partial<VoiceSettings> = { wakeWord: true }, wake = new FakeWake()) {
  const chimes: number[] = [];
  const h = makeController({
    settings,
    deps: {
      wakeListener: async () => ({ label: 'Hey BMO', listener: wake }),
      chime: async () => {
        chimes.push(1);
      },
    },
  });
  return { ...h, wake, chimes };
}

describe('wake word (controller)', () => {
  it('is off unless turned on in the settings', async () => {
    const h = makeWake({ wakeWord: false });
    h.c.wakeWord(true);
    await settle();
    expect(h.wake.starts).toBe(0);
    expect(h.c.get().wake).toBe('off');
  });

  it('listens on the idle face; "Hey BMO" chimes and starts a hands-free recording', async () => {
    const h = makeWake();
    h.c.wakeWord(true);
    await settle();
    expect(h.c.get()).toMatchObject({ wake: 'listening', wakeLabel: 'Hey BMO' });
    expect(h.wake.options?.threshold()).toBe(0.5);
    h.wake.options?.onWake(0.9);
    await settle();
    expect(h.chimes).toHaveLength(1);
    expect(h.wake.active).toBe(false); // the wake listener closed before recording
    expect(h.c.get()).toMatchObject({ mic: 'recording', hold: false, wake: 'off' });
    expect(h.calls).toEqual(['ptt:start']);
    // The recording ends: back to waiting for the wake word.
    h.recorder.options.onAutoStop?.('end');
    await settle();
    expect(h.calls).toEqual(['ptt:start', 'ptt:end', 'audio:44']);
    expect(h.c.get().wake).toBe('listening');
    expect(h.wake.starts).toBe(2);
  });

  it('stops when the screen no longer allows it (game, conversation)', async () => {
    const h = makeWake();
    h.c.wakeWord(true);
    await settle();
    h.c.wakeWord(false);
    expect(h.wake.active).toBe(false);
    expect(h.c.get().wake).toBe('off');
  });

  it('never listens while BMO talks (its own voice)', async () => {
    const h = makeWake();
    h.c.wakeWord(true);
    await settle();
    h.c.speech({ requestId: 'r1', text: 'Oi! Tudo bem?', done: true });
    await settle();
    expect(h.c.get().talking).toBe(true);
    expect(h.wake.active).toBe(false);
    await new Promise((r) => setTimeout(r, 80)); // the mock voice: 1 ms per character
    await settle();
    expect(h.c.get().talking).toBe(false);
    expect(h.wake.active).toBe(true);
  });

  it('push-to-talk takes over the microphone', async () => {
    const h = makeWake();
    h.c.wakeWord(true);
    await settle();
    await h.c.press();
    expect(h.wake.active).toBe(false);
    expect(h.c.get().mic).toBe('recording');
  });

  it('missing models: unavailable, quietly, and not retried in a loop', async () => {
    const h = makeController({
      settings: { wakeWord: true },
      deps: {
        wakeListener: async () => {
          throw new WakeModelMissing('no models');
        },
      },
    });
    h.c.wakeWord(true);
    await settle();
    expect(h.c.get().wake).toBe('unavailable');
    expect(h.lines).toEqual([]);
    h.c.wakeWord(false);
    h.c.wakeWord(true);
    await settle();
    expect(h.c.get().wake).toBe('unavailable');
  });

  it('microphone denied: BMO says so once', async () => {
    const wake = new FakeWake();
    wake.fail = new MicError('denied', 'nope');
    const h = makeWake({ wakeWord: true }, wake);
    h.c.wakeWord(true);
    await settle();
    h.c.wakeWord(false);
    h.c.wakeWord(true);
    await settle();
    expect(h.c.get().wake).toBe('error');
    expect(h.lines).toEqual([MIC_ERROR_LINES.denied]);
    expect(wake.starts).toBe(1);
  });
});

describe('wake word pipeline', () => {
  /** Fake models: ~1 mel frame per 10 ms, embeddings tagged with a counter, score = last tag. */
  function fakeModels(featureFrames = 16) {
    let n = 0;
    const seen: number[] = [];
    const models: WakeModels = {
      featureFrames,
      mel: async (samples) =>
        new Float32Array(Math.max(0, Math.floor(samples.length / 160) - 3) * 32).fill(-20),
      embed: async (windows, count) => {
        expect(windows.length).toBe(count * 76 * 32);
        return new Float32Array(count * 96).fill(++n);
      },
      classify: async (features) => {
        seen.push(features.length);
        return (features.at(-1) ?? 0) / 1000;
      },
    };
    return { models, seen };
  }

  it('scores one 80 ms chunk at a time, across uneven pieces, after a warm-up', async () => {
    const { models, seen } = fakeModels();
    const p = new WakeWordPipeline(models, () => 0.5);
    const scores: number[] = [];
    for (let i = 0; i < 10; i++) scores.push(...(await p.push(new Float32Array(1000))));
    expect(scores).toHaveLength(Math.floor(10_000 / CHUNK)); // 7
    expect(scores.slice(0, 5)).toEqual([0, 0, 0, 0, 0]);
    expect(scores[5]).toBeGreaterThan(0);
    expect(new Set(seen)).toEqual(new Set([16 * 96]));
  });

  it('resets between listening sessions', async () => {
    const { models } = fakeModels();
    const p = new WakeWordPipeline(models, () => 0.5);
    await p.push(new Float32Array(CHUNK * 7));
    p.reset();
    expect(await p.push(new Float32Array(CHUNK))).toEqual([0]); // warm-up again
  });

  it('resamples 48 kHz and 44.1 kHz streams to 16 kHz without gaps', () => {
    const r = new Resampler(48_000);
    let out = 0;
    for (let i = 0; i < 100; i++) out += r.push(new Float32Array(128).fill(0.25)).length;
    expect(Math.abs(out - (100 * 128) / 3)).toBeLessThanOrEqual(1);
    const r2 = new Resampler(44_100);
    let out2 = 0;
    let last: Float32Array = new Float32Array(0);
    for (let i = 0; i < 100; i++) {
      last = r2.push(new Float32Array(128).fill(0.5));
      out2 += last.length;
    }
    expect(Math.abs(out2 - (100 * 128 * 16_000) / 44_100)).toBeLessThanOrEqual(2);
    expect(last[0]).toBeCloseTo(0.5);
    expect(() => new Resampler(8_000)).toThrow();
  });
});
