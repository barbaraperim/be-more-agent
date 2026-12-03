import { useEffect, useRef, useState } from 'react';
import { buttons } from '../../../services/input';
import { games } from '../registry';
import type { GameEndReason } from './types';

interface GameHostProps {
  gameId: string;
  /** Continue the saved adventure directly (asked by voice). */
  resume?: boolean;
  onStarted: (gameId: string) => void;
  onEnded: (gameId: string, reason: GameEndReason, score?: number) => void;
}

/**
 * Mounts a Phaser game while `gameId` is set and fully destroys it on unmount,
 * so the Pi only pays for Phaser's memory while a game is actually open.
 * Pressing B exits back to the face (games marked `handlesBackButton` do that themselves once
 * running, so B can also cancel their menus), so games work without the backend.
 */
export function GameHost({ gameId, resume = false, onStarted, onEnded }: GameHostProps) {
  const parentRef = useRef<HTMLDivElement>(null);
  const [error, setError] = useState<string | null>(null);
  const callbacks = useRef({ onStarted, onEnded });
  callbacks.current = { onStarted, onEnded };
  // Read once when the game starts (not a reason to restart it).
  const resumeRef = useRef(resume);
  resumeRef.current = resume;

  useEffect(() => {
    const definition = games[gameId];
    let cancelled = false;
    let ended = false;
    let started = false;
    let game: { destroy(removeCanvas: boolean): void } | undefined;

    const end = (reason: GameEndReason, score?: number) => {
      if (ended) return;
      ended = true;
      callbacks.current.onEnded(gameId, reason, score);
    };

    if (!definition) {
      console.warn(`[bmo] unknown game "${gameId}"`);
      end('exited');
      return;
    }

    const unsubscribe = buttons.subscribe((button, action) => {
      if (button !== 'b' || action !== 'press') return;
      if (!definition.handlesBackButton || !started) end('exited');
    });

    // Persistent games: the save session boots first (load, recover, migrate) and outlives the
    // Phaser game, so switching BMO modes and coming back keeps the adventure.
    const bootSession = definition.persistent
      ? import('../state/session').then(({ GameSession }) => GameSession.boot())
      : Promise.resolve(undefined);
    let session: Awaited<typeof bootSession>;

    void Promise.all([import('./createGame'), definition.loadScenes(), bootSession])
      .then(([{ createPhaserGame }, scenes, booted]) => {
        session = booted;
        if (cancelled || !parentRef.current) return;
        session?.resume();
        game = createPhaserGame(parentRef.current, { input: buttons, end }, scenes, session, {
          resume: resumeRef.current,
        });
        started = true;
        callbacks.current.onStarted(gameId);
      })
      .catch((err: unknown) => {
        console.error(err);
        setError(String(err));
      });

    return () => {
      cancelled = true;
      unsubscribe();
      // Leaving the game (back to the face, the assistant, music...): flush pending saves before
      // Phaser goes away. The checkpoint/position were captured during play.
      // The title screen may have switched save slots: suspend the session in use now.
      if (session) {
        const used = session;
        void import('../state/session').then(({ GameSession }) =>
          (GameSession.current ?? used).suspend(),
        );
      }
      game?.destroy(true);
    };
  }, [gameId]);

  return (
    <div className="game" ref={parentRef}>
      {error && <p className="game-error">Could not start game: {error}</p>}
    </div>
  );
}
