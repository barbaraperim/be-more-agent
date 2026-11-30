import { useCallback, useEffect } from 'react';
import { ConnectionBadge } from './components/ConnectionBadge';
import { DevPanel } from './components/DevPanel';
import { MessageBubble } from './components/MessageBubble';
import { Face } from './features/face/Face';
import { GameHost } from './features/games/core/GameHost';
import type { GameEndReason } from './features/games/core/types';
import { useBmo } from './hooks/useBmo';
import { buttons } from './services/input';
import { STANDALONE, STANDALONE_GAME } from './standalone';

export function App() {
  const { state, status, dispatch, send } = useBmo();

  useEffect(() => buttons.attachKeyboard(window), []);

  // Standalone (GitHub Pages): back on the face, START / A or a tap opens the game again.
  const openGame = useCallback(
    () => dispatch({ type: 'open_game', gameId: STANDALONE_GAME }),
    [dispatch],
  );
  useEffect(() => {
    if (!STANDALONE || state.gameId) return;
    return buttons.subscribe((button, action) => {
      if (action === 'press' && (button === 'start' || button === 'a')) openGame();
    });
  }, [state.gameId, openGame]);

  const expireMessage = useCallback(
    (id: number) => dispatch({ type: 'message_expired', id }),
    [dispatch],
  );
  const gameStarted = useCallback(
    (gameId: string) => send({ type: 'game_started', gameId }),
    [send],
  );
  const gameEnded = useCallback(
    (gameId: string, reason: GameEndReason, score?: number) => {
      dispatch({ type: 'game_closed_locally' });
      send({ type: 'game_ended', gameId, reason, ...(score !== undefined && { score }) });
    },
    [dispatch, send],
  );

  return (
    <main className="screen">
      {state.gameId ? (
        <GameHost
          key={state.gameId}
          gameId={state.gameId}
          onStarted={gameStarted}
          onEnded={gameEnded}
        />
      ) : (
        <Face
          expression={state.expression}
          speaking={state.speaking}
          animation={state.animation}
          onTouch={() => (STANDALONE ? openGame() : send({ type: 'touch', target: 'face' }))}
        />
      )}
      <MessageBubble message={state.message} onExpire={expireMessage} />
      {!STANDALONE && <ConnectionBadge status={status} />}
      {import.meta.env.DEV && <DevPanel />}
    </main>
  );
}
