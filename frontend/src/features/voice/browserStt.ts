/**
 * Browser speech recognition (Web Speech API) for quick development.
 *
 * Not offline: Chrome and Edge send the audio to their vendor's servers; Firefox has no
 * support. The dashboard says which path is in use. Device Mode uses whisper.cpp
 * (milestone 5) on the backend instead.
 */

interface RecognitionResultLike {
  isFinal: boolean;
  0: { transcript: string };
}

interface RecognitionLike {
  lang: string;
  interimResults: boolean;
  continuous: boolean;
  maxAlternatives: number;
  onresult:
    ((e: { resultIndex: number; results: ArrayLike<RecognitionResultLike> }) => void) | null;
  onerror: ((e: { error: string }) => void) | null;
  onend: (() => void) | null;
  start(): void;
  stop(): void;
  abort(): void;
}

type RecognitionCtor = new () => RecognitionLike;

export function recognitionCtor(): RecognitionCtor | null {
  if (typeof window === 'undefined') return null;
  const w = window as unknown as Record<string, RecognitionCtor | undefined>;
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null;
}

export function browserRecognitionAvailable(): boolean {
  return recognitionCtor() !== null;
}

export class RecognitionError extends Error {
  constructor(readonly reason: string) {
    super(`speech recognition: ${reason}`);
    this.name = 'RecognitionError';
  }
}

/** One push-to-talk utterance. `done` resolves with the final text ('' if nothing heard). */
export class BrowserRecognizer {
  readonly done: Promise<string>;
  private readonly rec: RecognitionLike;
  private finalText = '';
  private interimText = '';

  constructor(lang: string, onInterim: (text: string) => void, ctor = recognitionCtor()) {
    if (!ctor) throw new RecognitionError('unsupported');
    const rec = new ctor();
    rec.lang = lang;
    rec.interimResults = true;
    rec.continuous = false; // stops by itself after the user stops talking
    rec.maxAlternatives = 1;
    this.rec = rec;
    this.done = new Promise((resolve, reject) => {
      rec.onresult = (e) => {
        let interim = '';
        for (let i = e.resultIndex; i < e.results.length; i++) {
          const r = e.results[i];
          if (!r) continue;
          if (r.isFinal) this.finalText += r[0].transcript;
          else interim += r[0].transcript;
        }
        this.interimText = interim;
        onInterim((this.finalText + interim).trim());
      };
      rec.onerror = (e) => {
        if (e.error === 'no-speech' || e.error === 'aborted') return; // onend follows
        reject(new RecognitionError(e.error));
      };
      // Some engines end with only interim text when stopped early: keep it.
      rec.onend = () => resolve((this.finalText || this.interimText).trim());
    });
    rec.start();
  }

  /** Stop listening and finish with what was heard. */
  stop(): void {
    this.rec.stop();
  }

  abort(): void {
    this.rec.abort();
  }
}
