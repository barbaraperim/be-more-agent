import { useCallback, useEffect, useReducer, useRef, useState } from 'react';
import type { ClientEvent } from '../protocol/events';
import { buttons } from '../services/input';
import { BmoSocket, defaultSocketUrl, type ConnectionStatus } from '../services/socket';
import { bmoReducer, initialState } from '../state';

/** Connects the screen to the backend and exposes BMO's UI state. */
export function useBmo() {
  const [state, dispatch] = useReducer(bmoReducer, initialState);
  const [status, setStatus] = useState<ConnectionStatus>('connecting');
  const socketRef = useRef<BmoSocket | null>(null);

  useEffect(() => {
    const socket = new BmoSocket(defaultSocketUrl(), {
      onStatus: setStatus,
      onEvent: (event) => {
        if (event.type === 'button') buttons.emit(event.button, event.action, 'hardware');
        else if (event.type === 'error') console.warn('[bmo] backend error:', event.message);
        dispatch(event);
      },
    });
    socketRef.current = socket;
    socket.start();

    // Keyboard presses also go to the backend so device behavior can react.
    const unsubscribe = buttons.subscribe((button, action, source) => {
      if (source === 'keyboard') socket.send({ type: 'button', button, action });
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
