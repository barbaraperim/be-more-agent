import { parseServerEvent, type ClientEvent, type ServerEvent } from '../protocol/events';

export type ConnectionStatus = 'connecting' | 'open' | 'closed';

export interface SocketHandlers {
  onEvent: (event: ServerEvent) => void;
  onStatus: (status: ConnectionStatus) => void;
}

export interface SocketOptions {
  minDelayMs?: number;
  maxDelayMs?: number;
  /** Injectable for tests. */
  createWebSocket?: (url: string) => WebSocket;
}

/** Same-origin WebSocket URL: Vite proxies it in dev, FastAPI serves it in production. */
export function defaultSocketUrl(loc: Location = window.location): string {
  const protocol = loc.protocol === 'https:' ? 'wss:' : 'ws:';
  return `${protocol}//${loc.host}/ws`;
}

/**
 * A WebSocket that keeps reconnecting with capped exponential backoff.
 * Incoming messages are validated; invalid ones are logged and dropped.
 * Outgoing messages are dropped while disconnected (stale button presses are useless).
 */
export class BmoSocket {
  private ws: WebSocket | null = null;
  private attempt = 0;
  private retryTimer: ReturnType<typeof setTimeout> | null = null;
  private stopped = true;
  private readonly minDelay: number;
  private readonly maxDelay: number;
  private readonly create: (url: string) => WebSocket;

  constructor(
    private readonly url: string,
    private readonly handlers: SocketHandlers,
    options: SocketOptions = {},
  ) {
    this.minDelay = options.minDelayMs ?? 500;
    this.maxDelay = options.maxDelayMs ?? 5000;
    this.create = options.createWebSocket ?? ((u) => new WebSocket(u));
  }

  start(): void {
    if (!this.stopped) return;
    this.stopped = false;
    this.connect();
  }

  stop(): void {
    this.stopped = true;
    if (this.retryTimer) clearTimeout(this.retryTimer);
    this.retryTimer = null;
    this.ws?.close();
    this.ws = null;
    this.handlers.onStatus('closed');
  }

  send(event: ClientEvent): boolean {
    if (this.ws?.readyState !== WebSocket.OPEN) return false;
    this.ws.send(JSON.stringify(event));
    return true;
  }

  private connect(): void {
    this.handlers.onStatus('connecting');
    const ws = this.create(this.url);
    this.ws = ws;

    ws.onopen = () => {
      this.attempt = 0;
      this.handlers.onStatus('open');
    };
    ws.onmessage = (msg: MessageEvent) => {
      const event = typeof msg.data === 'string' ? parseServerEvent(msg.data) : null;
      if (event) this.handlers.onEvent(event);
      else console.warn('[bmo] ignoring invalid server message', msg.data);
    };
    ws.onclose = () => {
      if (this.ws !== ws) return; // superseded or stopped
      this.ws = null;
      if (this.stopped) return;
      this.handlers.onStatus('closed');
      this.scheduleReconnect();
    };
    // onerror is always followed by onclose, which handles the retry.
  }

  private scheduleReconnect(): void {
    const delay = Math.min(this.maxDelay, this.minDelay * 2 ** this.attempt);
    this.attempt += 1;
    this.retryTimer = setTimeout(() => {
      this.retryTimer = null;
      if (!this.stopped) this.connect();
    }, delay);
  }
}
