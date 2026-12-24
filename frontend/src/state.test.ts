import { describe, expect, it } from 'vitest';
import { alarmTitle } from './features/alarms/AlarmOverlay';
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

  it('opens the game to continue the saved adventure', () => {
    const open = bmoReducer(initialState, { type: 'open_game', gameId: 'overworld', resume: true });
    expect(open).toMatchObject({ gameId: 'overworld', resumeGame: true });
    expect(bmoReducer(open, { type: 'close_game' }).resumeGame).toBe(false);
    const plain = bmoReducer(initialState, { type: 'open_game', gameId: 'overworld' });
    expect(plain.resumeGame).toBe(false);
  });

  it('tracks the mode, ringing alarms and memory changes', () => {
    let s = bmoReducer(initialState, { type: 'app_mode', mode: 'sleep' });
    expect(s.mode).toBe('sleep');
    const ring = {
      type: 'alarm_ringing',
      alarmId: 'a1',
      kind: 'timer',
      label: 'macarrão',
      time: '15:35',
    } as const;
    s = bmoReducer(s, ring);
    s = bmoReducer(s, ring); // repeated (reconnect): not duplicated
    s = bmoReducer(s, { ...ring, alarmId: 'b2', kind: 'alarm', label: '' });
    expect(s.ringing.map((a) => a.alarmId)).toEqual(['a1', 'b2']);
    s = bmoReducer(s, { type: 'alarm_stopped', alarmId: 'a1', reason: 'stopped' });
    expect(s.ringing).toEqual([{ alarmId: 'b2', kind: 'alarm', label: '', time: '15:35' }]);
    s = bmoReducer(s, { type: 'memory_changed', action: 'created', memoryId: 'm1' });
    s = bmoReducer(s, { type: 'memory_changed', action: 'cleared', memoryId: null });
    expect(s.memoryRev).toBe(2);
  });

  it('opens the camera for one capture and closes it when that capture ends', () => {
    let s = bmoReducer(initialState, {
      type: 'camera_capture',
      captureId: 'abc1',
      maxSize: 768,
      countdownMs: 2000,
    });
    expect(s.capture).toEqual({
      captureId: 'abc1',
      maxSize: 768,
      countdownMs: 2000,
      purpose: 'look',
      thumbSize: null,
      source: 'screen',
    });
    // An older capture ending does not close the current one.
    s = bmoReducer(s, { type: 'camera_capture_ended', captureId: 'ffff', reason: 'timeout' });
    expect(s.capture?.captureId).toBe('abc1');
    s = bmoReducer(s, { type: 'camera_capture_ended', captureId: 'abc1', reason: 'done' });
    expect(s.capture).toBeNull();
  });

  it('keeps who takes the photo: the screen or the Pi camera module', () => {
    const s = bmoReducer(initialState, {
      type: 'camera_capture',
      captureId: 'abc2',
      maxSize: 640,
      countdownMs: 1000,
      source: 'device',
    });
    expect(s.capture?.source).toBe('device');
  });

  it('remembers a keep capture and counts album changes', () => {
    const s = bmoReducer(initialState, {
      type: 'camera_capture',
      captureId: 'abc2',
      maxSize: 1280,
      countdownMs: 3000,
      purpose: 'keep',
      thumbSize: 192,
    });
    expect(s.capture).toMatchObject({ purpose: 'keep', thumbSize: 192 });
    const after = bmoReducer(s, {
      type: 'photos_changed',
      action: 'added',
      photoId: '20261224-153012-ab12',
      count: 1,
    });
    expect(after.photosRev).toBe(initialState.photosRev + 1);
  });

  it('titles alarms in pt-BR', () => {
    const base = { alarmId: 'a', time: '08:00' };
    expect(alarmTitle({ ...base, kind: 'timer', label: '' })).toBe('O timer acabou!');
    expect(alarmTitle({ ...base, kind: 'alarm', label: 'acordar' })).toBe('Alarme! acordar');
  });
});
