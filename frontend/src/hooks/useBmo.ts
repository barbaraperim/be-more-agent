import { useCallback, useEffect, useReducer, useRef, useState } from 'react';
import type { ClientEvent } from '../protocol/events';
import { buttons } from '../services/input';
import { BmoSocket, defaultSocketUrl, type ConnectionStatus } from '../services/socket';
import { STANDALONE, STANDALONE_GAME } from '../standalone';
import { bmoReducer, initialState } from '../state';

/** Connects the screen to the backend and exposes BMO's UI state. */
export function useBmo() {
  const [state, dispatch] = useReducer(
    bmoReducer,
    STANDALONE ? { ...initialState, gameId: STANDALONE_GAME } : initialState,
  );
  const [status, setStatus] = useState<ConnectionStatus>(STANDALONE ? 'closed' : 'connecting');
  const socketRef = useRef<BmoSocket | null>(null);

  useEffect(() => {
    if (STANDALONE) return; // no backend on a static host
    const socket = new BmoSocket(defaultSocketUrl(), {
      onStatus: (next) => {
        setStatus(next);
        // A GPIO release cannot arrive without the backend: never leave a button stuck down.
        if (next !== 'open') buttons.releaseHardware();
      },
      onEvent: (event) => {
        if (event.type === 'button') buttons.emit(event.button, event.action, 'hardware');
        else if (event.type === 'error') console.warn('[bmo] backend error:', event.message);
        dispatch(event);
      },
    });
    socketRef.current = socket;
    socket.start();

    // Keyboard and virtual presses also go to the backend so device behavior can react
    // (hardware presses came from the backend in the first place).
    const unsubscribe = buttons.subscribe((button, action, source) => {
      if (source !== 'hardware') socket.send({ type: 'button', button, action });
    });

    return () => {
      unsubscribe();
      socket.stop();
      socketRef.current = null;
    };
  }, []);

  const send = useCallback((event: ClientEvent) => socketRef.current?.send(event) ?? false, []);

  return { state, status, dispatch, send };
}
