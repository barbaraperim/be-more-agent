import { useEffect } from 'react';

const VISIBLE_MS = 4000;

interface MessageBubbleProps {
  message: { text: string; id: number } | null;
  onExpire: (id: number) => void;
}

export function MessageBubble({ message, onExpire }: MessageBubbleProps) {
  useEffect(() => {
    if (!message) return;
    const timer = setTimeout(() => onExpire(message.id), VISIBLE_MS);
    return () => clearTimeout(timer);
  }, [message, onExpire]);

  if (!message) return null;
  return (
    <div className="message" role="status">
      {message.text}
    </div>
  );
}
