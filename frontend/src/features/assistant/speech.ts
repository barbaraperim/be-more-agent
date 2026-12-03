/**
 * How long an answer stays on screen when BMO does not speak it aloud (text-only output):
 * the reading time of the text. Mirrors `reading_time_s` in
 * backend/app/assistant/orchestrator.py. Spoken output lives in features/voice.
 */
export function readingTimeMs(text: string): number {
  return Math.min(12_000, 1_500 + text.length * 60);
}
