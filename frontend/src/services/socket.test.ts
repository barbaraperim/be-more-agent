import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ServerEvent } from '../protocol/events';
import { BmoSocket, type ConnectionStatus } from './socket';

/** Minimal stand-in for the browser WebSocket. */
class FakeWebSocket {
  static readonly OPEN = 1;
  static instances: FakeWebSocket[] = [];
  readyState = 0;
  sent: string[] = [];
  onopen: (() => void) | null = null;
  onclose: (() => void) | null = null;
  onmessage: ((msg: { data: unknown }) => void) | null = null;

  constructor(public url: string) {
    FakeWebSocket.instances.push(this);
  }
  send(data: string) {
    this.sent.push(data);
  }
  close() {
    this.readyState = 3;
    this.onclose?.();
  }
  // test helpers
  open() {
    this.readyState = 1;
    this.onopen?.();
  }
  drop() {
    this.readyState = 3;
    this.onclose?.();
  }
  receive(data: unknown) {
    this.onmessage?.({ data });
  }
}

function setup() {
  const statuses: ConnectionStatus[] = [];
  const events: ServerEvent[] = [];
  const socket = new BmoSocket(
    'ws://test/ws',
    { onEvent: (e) => events.push(e), onStatus: (s) => statuses.push(s) },
    {
      minDelayMs: 100,
      maxDelayMs: 400,
      createWebSocket: (url) => new FakeWebSocket(url) as unknown as WebSocket,
    },
  );
  return { socket, statuses, events, latest: () => FakeWebSocket.instances.at(-1)! };
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal('WebSocket', FakeWebSocket);
  FakeWebSocket.instances = [];
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('BmoSocket', () => {
  it('reports status and delivers validated events', () => {
    const { socket, statuses, events, latest } = setup();
    socket.start();
    latest().open();
    latest().receive('{"type":"expression","value":"happy"}');
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    latest().receive('{"type":"expression","value":"furious"}');
    expect(statuses).toEqual(['connecting', 'open']);
    expect(events).toEqual([{ type: 'expression', value: 'happy' }]);
  });

  it('reconnects with capped exponential backoff and resets after success', () => {
    const { socket, statuses, latest } = setup();
    socket.start();
    latest().drop();
    expect(statuses.at(-1)).toBe('closed');

    vi.advanceTimersByTime(99);
    expect(FakeWebSocket.instances).toHaveLength(1);
    vi.advanceTimersByTime(1); // 100ms
    expect(FakeWebSocket.instances).toHaveLength(2);

    latest().drop();
    vi.advanceTimersByTime(200);
    expect(FakeWebSocket.instances).toHaveLength(3);

    latest().drop();
    vi.advanceTimersByTime(400);
    latest().drop();
    vi.advanceTimersByTime(400); // capped at maxDelay
    expect(FakeWebSocket.instances).toHaveLength(5);

    latest().open();
    latest().drop();
    vi.advanceTimersByTime(100); // back to minDelay after a successful open
    expect(FakeWebSocket.instances).toHaveLength(6);
  });

  it('only sends while open and stops reconnecting after stop()', () => {
    const { socket, latest } = setup();
    socket.start();
    expect(socket.send({ type: 'touch', target: 'face' })).toBe(false);
    latest().open();
    expect(socket.send({ type: 'touch', target: 'face' })).toBe(true);
    expect(latest().sent).toEqual(['{"type":"touch","target":"face"}']);

    socket.stop();
    vi.advanceTimersByTime(10_000);
    expect(FakeWebSocket.instances).toHaveLength(1);
  });
});
