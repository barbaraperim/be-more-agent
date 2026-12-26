import { useCallback, useEffect, useRef, useState } from 'react';
import { buttons } from '../../services/input';
import { spotifyApi } from '../assistant/api';
import { Face } from '../face/Face';
import {
  danceFor,
  formatTime,
  MOVE_EVERY_MS,
  musicApi,
  musicButton,
  pollDelayMs,
  progressAt,
  QuipLimiter,
  quipKind,
  STATUS_HINTS,
  STATUS_LINES,
  SyncGate,
  type MusicState,
} from './model';
import './music.css';

/**
 * The music mode (docs/music-mode.md): BMO listening along, dancing while it plays. Shows
 * the song, the artist, the cover, progress, volume, and where it plays when that is not
 * BMO himself. Asks the backend for the state only while open; B goes back to the face and
 * the music keeps playing.
 */
export function MusicMode({
  onLeave,
  onTalk,
  say,
}: {
  onLeave: () => void;
  onTalk: () => void;
  say: (line: string) => void;
}) {
  const [state, setState] = useState<MusicState | null>(null);
  const [syncedAt, setSyncedAt] = useState(() => performance.now());
  const [now, setNow] = useState(() => performance.now());
  const [busy, setBusy] = useState(false);
  const [step, setStep] = useState(0);
  const stateRef = useRef<MusicState | null>(null);
  const syncedAtRef = useRef(performance.now());
  const failures = useRef(0); // requests in a row that did not reach the backend
  const gate = useRef(new SyncGate());
  const quips = useRef(new QuipLimiter());
  const alive = useRef(true);

  const accept = useCallback(
    (next: MusicState, ticket: { id: number; sentAt: number }) => {
      if (!alive.current) return;
      const at = gate.current.accept(ticket, performance.now());
      if (at === null) return; // a later request already answered: this one is old news
      const line = quips.current.pick(quipKind(stateRef.current, next), Date.now());
      if (line) say(line);
      stateRef.current = next;
      syncedAtRef.current = at;
      setState(next);
      setSyncedAt(at);
    },
    [say],
  );

  const refresh = useCallback(async () => {
    const ticket = gate.current.begin(performance.now());
    try {
      const next = await musicApi.state();
      failures.current = 0;
      accept(next, ticket);
    } catch {
      failures.current += 1;
      accept(
        {
          status: 'offline',
          item: null,
          playing: false,
          volume: null,
          device: null,
          local: false,
          pollS: 5,
          error: 'backend',
        },
        ticket,
      );
    }
  }, [accept]);

  // Poll while open, at the pace the state asks for; nothing once closed.
  useEffect(() => {
    alive.current = true;
    let timer: ReturnType<typeof setTimeout> | null = null;
    let stopped = false;
    const loop = async () => {
      await refresh();
      if (stopped) return;
      const delay = pollDelayMs(
        stateRef.current,
        syncedAtRef.current,
        performance.now(),
        failures.current,
      );
      timer = setTimeout(() => void loop(), delay);
    };
    void loop();
    return () => {
      stopped = true;
      alive.current = false;
      if (timer) clearTimeout(timer);
    };
  }, [refresh]);

  // The progress bar ticks locally once a second; the dance changes moves now and then.
  useEffect(() => {
    const t = setInterval(() => setNow(performance.now()), 1000);
    return () => clearInterval(t);
  }, []);
  const playing = state?.status === 'playing';
  useEffect(() => {
    if (!playing) return;
    const t = setInterval(() => setStep((s) => s + 1), MOVE_EVERY_MS);
    return () => clearInterval(t);
  }, [playing]);

  useEffect(
    () =>
      buttons.subscribe((button, action) => {
        if (action !== 'press') return;
        const effect = musicButton(button, stateRef.current?.status ?? null);
        switch (effect.kind) {
          case 'leave':
            onLeave();
            return;
          case 'talk':
            onTalk();
            return;
          case 'retry':
            void refresh();
            return;
          case 'connect':
            void spotifyApi.startPairing().catch(() => say('BMO não conseguiu mostrar o QR code.'));
            return;
          case 'control': {
            setBusy(true);
            const ticket = gate.current.begin(performance.now());
            void musicApi
              .control(effect.action)
              .then(
                (next) => accept(next, ticket),
                () => void refresh(),
              )
              .finally(() => alive.current && setBusy(false));
            return;
          }
          case 'none':
            return;
        }
      }),
    [accept, onLeave, onTalk, refresh, say],
  );

  const status = busy && state?.status !== 'playing' ? 'loading' : (state?.status ?? 'loading');
  const dance = danceFor(status, step);
  const item = state?.item ?? null;
  const progress = progressAt(state, syncedAt, now);
  const elsewhere = state?.device && !state.device.isBmo ? state.device.name : null;
  const line = STATUS_LINES[status];

  return (
    <div className={`music music-${status}`} role="region" aria-label="Modo música">
      <div className={`music-bmo dance-${dance.move}`}>
        <Face expression={dance.expression} speaking={false} animation={null} onTouch={() => {}} />
        {status === 'playing' && (
          <div className="music-notes" aria-hidden="true">
            <span>♪</span>
            <span>♫</span>
            <span>♪</span>
          </div>
        )}
      </div>
      <div className="music-panel">
        {item ? (
          <>
            <div className="music-track">
              {item.image ? (
                <img className="music-cover" src={item.image} alt="" />
              ) : (
                <div className="music-cover music-cover-empty" aria-hidden="true">
                  ♫
                </div>
              )}
              <div className="music-titles">
                <p className="music-name">{item.name ?? 'Música'}</p>
                {item.by && <p className="music-by">{item.by}</p>}
              </div>
            </div>
            <div className="music-progress" aria-label="Progresso">
              <span>{formatTime(progress)}</span>
              <div className="music-bar">
                <div
                  className="music-bar-fill"
                  style={{ width: `${item.durationMs ? (progress / item.durationMs) * 100 : 0}%` }}
                />
              </div>
              <span>{formatTime(item.durationMs)}</span>
            </div>
            <div className="music-meta">
              <span className="music-state">
                {status === 'playing' ? '▶ tocando' : '❚❚ pausado'}
              </span>
              {state?.volume != null && (
                <span className="music-volume" aria-label={`Volume ${state.volume}%`}>
                  🔊
                  <span className="music-volume-bar">
                    <span style={{ width: `${state.volume}%` }} />
                  </span>
                </span>
              )}
            </div>
            {elsewhere && <p className="music-device">Tocando em: {elsewhere}</p>}
          </>
        ) : (
          <p className="music-empty">{line || STATUS_LINES.idle}</p>
        )}
      </div>
      <div className="music-hint">{STATUS_HINTS[status]}</div>
    </div>
  );
}
