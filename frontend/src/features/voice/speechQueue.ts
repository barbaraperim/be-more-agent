import type { AudioFocus, FocusHandle } from '../audio/focus';
import { forSpeech } from './pronounce';
import type { SpeakOptions, TextToSpeechProvider } from './tts';

/**
 * Speaks BMO's answer sentence by sentence while it is still streaming, so the voice starts
 * after the first sentence instead of the whole answer. Emits the playback events of
 * docs/assistant.md: speech.started / chunkStarted / completed / cancelled / failed.
 * Takes audio focus while talking; anything with higher priority (the microphone) stops it.
 */

export type SpeechEventName =
  | 'speech.started'
  | 'speech.chunkStarted'
  | 'speech.completed'
  | 'speech.cancelled'
  | 'speech.failed';

export interface SpeechPlaybackEvent {
  name: SpeechEventName;
  requestId: string;
  chunk?: string;
  index?: number;
  error?: string;
}

const SENTENCE_END = /[.!?…:;]["”')\]]*\s+/g;
const MAX_CHUNK = 220;

/** Split off complete sentences from `buffer`; returns [sentences, rest]. */
export function takeSentences(buffer: string, flush = false): [string[], string] {
  const out: string[] = [];
  let last = 0;
  for (const m of buffer.matchAll(SENTENCE_END)) {
    const end = (m.index ?? 0) + m[0].length;
    const s = buffer.slice(last, end).trim();
    if (s) out.push(s);
    last = end;
  }
  let rest = buffer.slice(last);
  // A very long run without punctuation: cut at the last comma or space.
  while (rest.length > MAX_CHUNK) {
    const cut = Math.max(rest.lastIndexOf(', ', MAX_CHUNK), rest.lastIndexOf(' ', MAX_CHUNK));
    const at = cut > 40 ? cut + 1 : MAX_CHUNK;
    out.push(rest.slice(0, at).trim());
    rest = rest.slice(at);
  }
  if (flush && rest.trim()) {
    out.push(rest.trim());
    rest = '';
  }
  return [out, rest];
}

export interface SpeechQueueDeps {
  provider: () => TextToSpeechProvider;
  options: () => SpeakOptions;
  focus: AudioFocus;
  onEvent: (event: SpeechPlaybackEvent) => void;
  /** True while sound is actually playing (drives the mouth). */
  onActive: (active: boolean) => void;
  /** Sound of chunk `index` really started (latency metrics). */
  onAudioStart?: (requestId: string, index: number) => void;
  /**
   * Who speaks when `failed` breaks mid-answer (Piper down: the browser's voice, then text
   * on screen). The rest of that answer stays with the fallback. None: the answer stops.
   */
  fallback?: (failed: TextToSpeechProvider) => TextToSpeechProvider | null;
}

export class SpeechQueue {
  private requestId: string | null = null;
  /** Everything received so far for this request. */
  private received = '';
  private buffer = '';
  private queue: string[] = [];
  private closed = false;
  private index = 0;
  private playing = false;
  private started = false;
  private abort: AbortController | null = null;
  private focus: FocusHandle | null = null;

  constructor(private readonly deps: SpeechQueueDeps) {}

  get current(): string | null {
    return this.requestId;
  }

  /**
   * The answer so far for `requestId` (the whole text, not a delta). Usually each call
   * extends the previous one. If the final text replaces it (an error line after a partial
   * answer), BMO stops and says the new text.
   */
  update(requestId: string, fullText: string, done: boolean): void {
    if (requestId !== this.requestId) {
      this.cancel();
      this.requestId = requestId;
    }
    if (this.closed) return;
    let fresh = '';
    if (fullText.startsWith(this.received)) {
      fresh = fullText.slice(this.received.length);
      this.received = fullText;
    } else if (!this.received.startsWith(fullText)) {
      this.stopPlayback();
      this.buffer = '';
      this.queue = [];
      this.received = fullText;
      fresh = fullText;
    } // else: the final text is a trimmed version of what was received: nothing new.
    this.buffer += fresh;
    const [sentences, rest] = takeSentences(this.buffer, done);
    this.buffer = rest;
    this.queue.push(...sentences);
    if (done) this.closed = true;
    if (this.playing) return;
    if (this.queue.length > 0) void this.pump();
    else if (this.closed) this.finish();
  }

  /** Stop talking now (interruption, new request, focus lost). */
  cancel(): void {
    const rid = this.requestId;
    const wasTalking = this.started;
    this.reset();
    if (rid && wasTalking) this.deps.onEvent({ name: 'speech.cancelled', requestId: rid });
  }

  private stopPlayback(): void {
    this.abort?.abort();
    this.abort = null;
    this.playing = false;
    this.deps.onActive(false);
  }

  private reset(): void {
    this.stopPlayback();
    this.focus?.release();
    this.focus = null;
    this.requestId = null;
    this.received = '';
    this.buffer = '';
    this.queue = [];
    this.closed = false;
    this.index = 0;
    this.started = false;
  }

  private finish(): void {
    const rid = this.requestId;
    this.reset();
    // Also reported when nothing was said (empty answer), so the backend can rest.
    if (rid) this.deps.onEvent({ name: 'speech.completed', requestId: rid });
  }

  private async pump(): Promise<void> {
    const rid = this.requestId;
    if (!rid || this.playing) return;
    let provider = this.deps.provider();
    let chunk: string | undefined;
    while (this.requestId === rid && (chunk = this.queue.shift()) !== undefined) {
      if (!this.started) {
        this.started = true;
        this.focus = this.deps.focus.request('speech', () => this.cancel());
        this.deps.onEvent({ name: 'speech.started', requestId: rid });
      }
      const abort = new AbortController();
      this.abort = abort;
      this.playing = true;
      this.deps.onEvent({ name: 'speech.chunkStarted', requestId: rid, chunk, index: this.index });
      this.index += 1;
      try {
        const index = this.index - 1;
        const options = {
          ...this.deps.options(),
          // The mouth moves when the sound starts, not when the sentence is handed over:
          // Piper takes 0.6–1.6 s per sentence on the Pi, and BMO is silent meanwhile.
          onStart: () => {
            if (this.abort === abort && provider.audible) this.deps.onActive(true);
            this.deps.onAudioStart?.(rid, index);
          },
        };
        for (;;) {
          try {
            await provider.speak(forSpeech(chunk), options, abort.signal);
            break;
          } catch (err) {
            const next = abort.signal.aborted ? null : this.deps.fallback?.(provider);
            if (!next || next === provider) throw err;
            // This sentence again with the fallback (and the rest of the answer with it).
            provider = next;
            if (!provider.audible) this.deps.onActive(false);
          }
        }
      } catch (err) {
        if (abort.signal.aborted || this.requestId !== rid) return; // cancelled or replaced
        this.deps.onEvent({
          name: 'speech.failed',
          requestId: rid,
          error: err instanceof Error ? err.message : String(err),
        });
        this.reset();
        return;
      }
      if (this.abort !== abort) return; // replaced by a restart meanwhile
      this.playing = false;
      this.deps.onActive(false);
    }
    if (this.requestId === rid && this.closed && this.queue.length === 0) this.finish();
  }
}
