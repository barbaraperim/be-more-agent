import { useEffect, useState } from 'react';
import { buttonNames, expressions, type ServerEvent } from '../protocol/events';
import { SaveDevTools } from './SaveDevTools';

/**
 * Development-only panel (toggle with the backtick key). Sends mock events through
 * the backend's dev API, so they take the exact same path as real backend events.
 * Not included in production builds: App only renders it when `import.meta.env.DEV`.
 */
export function DevPanel() {
  const [open, setOpen] = useState(false);
  const [lastError, setLastError] = useState<string | null>(null);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.code === 'Backquote') setOpen((o) => !o);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const post = async (url: string, body?: unknown) => {
    try {
      const res = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: body === undefined ? undefined : JSON.stringify(body),
      });
      setLastError(res.ok ? null : `${res.status} ${await res.text()}`);
    } catch (err) {
      setLastError(String(err));
    }
  };
  const sendEvent = (event: ServerEvent) => post('/api/dev/events', event);

  if (!open) return <div className="dev-hint">` dev</div>;

  return (
    <div className="dev-panel">
      <strong>Mock backend events</strong>
      <div>
        {expressions.map((value) => (
          <button key={value} onClick={() => sendEvent({ type: 'expression', value })}>
            {value}
          </button>
        ))}
      </div>
      <div>
        <button onClick={() => sendEvent({ type: 'speaking', active: true })}>speak on</button>
        <button onClick={() => sendEvent({ type: 'speaking', active: false })}>speak off</button>
        <button
          onClick={() => sendEvent({ type: 'show_message', text: 'Hello from the backend!' })}
        >
          message
        </button>
        <button onClick={() => sendEvent({ type: 'animation', name: 'wiggle' })}>wiggle</button>
        <button onClick={() => sendEvent({ type: 'open_game', gameId: 'overworld' })}>
          open overworld
        </button>
        <button onClick={() => sendEvent({ type: 'open_game', gameId: 'demo' })}>open demo</button>
        <button onClick={() => sendEvent({ type: 'open_game', gameId: 'characters' })}>
          open characters
        </button>
        <button onClick={() => sendEvent({ type: 'close_game' })}>close game</button>
      </div>
      <strong>Simulated GPIO buttons</strong>
      <div>
        {buttonNames.map((b) => (
          <button key={b} onClick={() => post(`/api/dev/hardware/buttons/${b}`)}>
            {b}
          </button>
        ))}
      </div>
      <SaveDevTools />
      {lastError && <pre className="dev-error">{lastError}</pre>}
    </div>
  );
}
