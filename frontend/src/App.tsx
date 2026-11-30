import { useCallback, useEffect } from 'react';
import { ConnectionBadge } from './components/ConnectionBadge';
import { DevPanel } from './components/DevPanel';
import { MessageBubble } from './components/MessageBubble';
import { Face } from './features/face/Face';
import { GameHost } from './features/games/core/GameHost';
import type { GameEndReason } from './features/games/core/types';
import { useBmo } from './hooks/useBmo';
import { buttons } from './services/input';

export function App() {
  const { state, status, dispatch, send } = useBmo();

  useEffect(() => buttons.attachKeyboard(window), []);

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
          onTouch={() => send({ type: 'touch', target: 'face' })}
        />
      )}
      <MessageBubble message={state.message} onExpire={expireMessage} />
      <ConnectionBadge status={status} />
      {import.meta.env.DEV && <DevPanel />}
    </main>
  );
}
