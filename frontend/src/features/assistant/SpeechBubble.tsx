import { useEffect, useRef } from 'react';
import type { AssistantView } from './assistantState';

/**
 * BMO's answer written on its screen, growing as it streams. Only when it is not said aloud
 * (App passes null otherwise: VoiceStatus.showText).
 */
export function SpeechBubble({ speech }: { speech: AssistantView['speech'] }) {
  const ref = useRef<HTMLDivElement>(null);
  const text = speech?.text ?? '';
  useEffect(() => {
    // Long answers: keep the newest words in view.
    const el = ref.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [text]);

  if (!speech || !text.trim()) return null;
  return (
    <div
      ref={ref}
      className={`speech ${speech.fallback ? 'speech-fallback' : ''}`}
      role="status"
      aria-live="polite"
    >
      {text}
    </div>
  );
}
