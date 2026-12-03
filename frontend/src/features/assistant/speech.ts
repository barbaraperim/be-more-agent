import { useEffect } from 'react';
import type { ClientEvent } from '../../protocol/events';
import type { AssistantView } from './assistantState';

/**
 * How BMO's answer is "spoken" in Milestone 1: the text stays on screen for a reading time,
 * then the screen reports `speech completed` so the backend returns to idle. Milestone 2
 * replaces this with real text-to-speech, which reports the same event when audio ends.
 * Mirrors `reading_time_s` in backend/app/assistant/orchestrator.py.
 */
export function readingTimeMs(text: string): number {
  return Math.min(12_000, 1_500 + text.length * 60);
}

export function useSpeechPresenter(
  speech: AssistantView['speech'],
  send: (event: ClientEvent) => boolean,
): void {
  const requestId = speech?.done ? speech.requestId : null;
  const text = speech?.done ? speech.text : null;
  useEffect(() => {
    if (requestId === null || text === null) return;
    send({ type: 'speech', requestId, status: 'started' });
    const timer = setTimeout(
      () => send({ type: 'speech', requestId, status: 'completed' }),
      readingTimeMs(text),
    );
    return () => clearTimeout(timer);
  }, [requestId, text, send]);
}
