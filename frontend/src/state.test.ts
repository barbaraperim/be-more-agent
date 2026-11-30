import { describe, expect, it } from 'vitest';
import { bmoReducer, initialState } from './state';

describe('bmoReducer', () => {
  it('changes expression from a backend event', () => {
    const next = bmoReducer(initialState, { type: 'expression', value: 'surprised' });
    expect(next.expression).toBe('surprised');
  });

  it('applies the connect-time snapshot', () => {
    const next = bmoReducer(initialState, {
      type: 'state',
      protocolVersion: 1,
      expression: 'sleepy',
      gameId: 'demo',
    });
    expect(next).toMatchObject({ expression: 'sleepy', gameId: 'demo' });
  });

  it('opens and closes games from either side', () => {
    const open = bmoReducer(initialState, { type: 'open_game', gameId: 'demo' });
    expect(open.gameId).toBe('demo');
    expect(bmoReducer(open, { type: 'close_game' }).gameId).toBeNull();
    expect(bmoReducer(open, { type: 'game_closed_locally' }).gameId).toBeNull();
  });

  it('only expires the message it was scheduled for', () => {
    const first = bmoReducer(initialState, { type: 'show_message', text: 'one' });
    const second = bmoReducer(first, { type: 'show_message', text: 'two' });
    const stale = bmoReducer(second, { type: 'message_expired', id: first.message!.id });
    expect(stale.message?.text).toBe('two');
    expect(bmoReducer(stale, { type: 'message_expired', id: second.message!.id }).message).toBe(
      null,
    );
  });

  it('ignores events that are not UI state', () => {
    expect(bmoReducer(initialState, { type: 'error', message: 'x' })).toBe(initialState);
  });
});
