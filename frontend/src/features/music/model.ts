/**
 * The music mode's logic, without React (docs/music-mode.md): what each button does, the
 * progress between syncs, how often to ask the backend, BMO's dance, and his few lines.
 */
import type { ButtonName, Expression } from '../../protocol/events';
import { screenCall } from '../../services/screenApi';

export type MusicStatus =
  | 'playing'
  | 'paused'
  | 'idle'
  | 'loading'
  | 'offline'
  | 'no_device'
  | 'not_connected'
  | 'not_configured';

export interface MusicItem {
  name: string | null;
  by: string | null;
  album: string | null;
  image: string | null;
  durationMs: number;
  progressMs: number;
  uri?: string | null;
}

export interface MusicState {
  status: MusicStatus;
  item: MusicItem | null;
  playing: boolean;
  volume: number | null;
  device: { name: string; type?: string | null; isBmo: boolean } | null;
  local: boolean;
  pollS: number;
  error: string | null;
  stale?: boolean;
}

export type MusicAction =
  'play_pause' | 'play' | 'pause' | 'next' | 'previous' | 'volume_up' | 'volume_down';

export const musicApi = {
  state: () => screenCall<MusicState>('/api/music/state'),
  control: (action: MusicAction) => screenCall<MusicState>('/api/music/control', { action }),
};

export type MusicEffect =
  | { kind: 'control'; action: MusicAction }
  | { kind: 'retry' }
  | { kind: 'connect' }
  | { kind: 'talk' }
  | { kind: 'leave' }
  | { kind: 'none' };

/**
 * The buttons (the project's convention: red = A confirms, green = B goes back; the
 * triangle's tap is SELECT; its hold, START, does nothing here: the backend ignores it while
 * an overlay is open):
 * A play/pause · ◀ ▶ previous/next · up/down volume · triangle tap: talk to BMO · B back to the face.
 * Leaving never stops the music.
 */
export function musicButton(button: ButtonName, status: MusicStatus | null): MusicEffect {
  if (button === 'b') return { kind: 'leave' };
  if (button === 'select') return { kind: 'talk' };
  if (button === 'a') {
    if (status === 'offline' || status === 'no_device' || status === null) return { kind: 'retry' };
    if (status === 'not_connected') return { kind: 'connect' };
    if (status === 'not_configured') return { kind: 'none' };
    return { kind: 'control', action: 'play_pause' };
  }
  if (status !== 'playing' && status !== 'paused') return { kind: 'none' };
  const actions: Partial<Record<ButtonName, MusicAction>> = {
    left: 'previous',
    right: 'next',
    up: 'volume_up',
    down: 'volume_down',
  };
  const action = actions[button];
  return action ? { kind: 'control', action } : { kind: 'none' };
}

/** Progress now, estimated locally from the last sync (no request every second). */
export function progressAt(state: MusicState | null, syncedAt: number, now: number): number {
  const item = state?.item;
  if (!item) return 0;
  if (state.status !== 'playing') return item.progressMs;
  return Math.min(item.durationMs, item.progressMs + Math.max(0, now - syncedAt));
}

/** When to ask again: often for BMO's own receiver (free), the backend's pace otherwise,
 * slower after errors. A song about to end is asked right after it ends. `syncedAt` is the
 * moment the shown state refers to (see `SyncGate`), not the moment of this call.
 * `failures` counts requests in a row that did not reach the backend: 4 s, 8 s, 16 s, 30 s. */
export function pollDelayMs(
  state: MusicState | null,
  syncedAt: number,
  now: number,
  failures = 0,
): number {
  if (failures > 0) return Math.min(30_000, 2000 * 2 ** failures);
  if (!state) return 3000;
  if (state.status === 'offline' || state.stale) return 15_000;
  if (state.status === 'not_connected' || state.status === 'not_configured') return 30_000;
  const base = state.local ? 2000 : Math.max(2, state.pollS) * 1000;
  const item = state.item;
  if (state.status === 'playing' && item) {
    const left = item.durationMs - progressAt(state, syncedAt, now);
    if (left > 0 && left < base) return left + 500;
  }
  return base;
}

/**
 * Orders the answers of the music mode's requests (polls and buttons). Each request takes a
 * ticket when it is sent; an answer is shown only if no later request was answered first, so
 * a slow poll never overwrites what a button just did. The state an answer describes is taken
 * as of halfway through the request (the backend measured progress somewhere in between).
 */
export class SyncGate {
  private seq = 0;
  private latest = 0;

  begin(now: number): { id: number; sentAt: number } {
    return { id: ++this.seq, sentAt: now };
  }

  /** `null` for an outdated answer; otherwise the moment its state refers to. */
  accept(ticket: { id: number; sentAt: number }, now: number): number | null {
    if (ticket.id < this.latest) return null;
    this.latest = ticket.id;
    return ticket.sentAt + Math.max(0, now - ticket.sentAt) / 2;
  }
}

export function formatTime(ms: number): string {
  const s = Math.max(0, Math.floor(ms / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

// --- BMO dancing -----------------------------------------------------------------------------

export type DanceMove = 'bob' | 'sway' | 'hop' | 'groove' | 'still';

/** A few moves, changed now and then (no audio analysis: Spotify gives no beat to an app
 * like this one; a steady ~110 BPM feel is close enough for most songs). */
export const DANCE_MOVES: DanceMove[] = ['bob', 'sway', 'bob', 'groove', 'hop', 'sway'];
export const BEAT_MS = 545; // ~110 BPM
export const MOVE_EVERY_MS = BEAT_MS * 16;

export interface Dance {
  move: DanceMove;
  expression: Expression;
}

/** What BMO does for a status, `step` counting the move changes (deterministic, testable). */
export function danceFor(status: MusicStatus | null, step: number): Dance {
  switch (status) {
    case 'playing': {
      const move = DANCE_MOVES[step % DANCE_MOVES.length] ?? 'bob';
      // Eyes closed in joy, a focused smile, and starry eyes once in a while (Rosto-20).
      const expression: Expression =
        step % 6 === 5 ? 'starry' : step % 3 === 1 ? 'neutral' : 'happy';
      return { move, expression };
    }
    case 'loading':
      return { move: 'still', expression: 'surprised' };
    case 'paused':
    case 'idle':
      return { move: 'still', expression: 'neutral' };
    case 'offline':
    case 'no_device':
      return { move: 'still', expression: 'worried' };
    case 'not_connected':
    case 'not_configured':
      return { move: 'still', expression: 'neutral' };
    default:
      return { move: 'still', expression: 'neutral' };
  }
}

// --- BMO's lines -----------------------------------------------------------------------------

const LINES: Record<'start' | 'pause' | 'resume' | 'no_device' | 'offline', string[]> = {
  start: ['BMO está pronto para dançar!', 'Essa é boa! BMO vai dançar.', 'Música! Música!'],
  pause: ['Intervalo para os pequenos dançarinos.', 'BMO vai descansar os pezinhos.'],
  resume: ['O show continua!', 'De volta à pista!'],
  no_device: ['BMO encontrou a música, mas não encontrou onde colocar o som.'],
  offline: ['A música ficou presa do outro lado da internet.'],
};

/** What changed between two states that deserves a line (most changes do not). */
export function quipKind(prev: MusicState | null, next: MusicState): keyof typeof LINES | null {
  if (next.status === 'no_device' && prev?.status !== 'no_device') return 'no_device';
  if (next.status === 'offline' && prev?.status !== 'offline') return 'offline';
  if (!prev) return null;
  const newSong = next.item?.uri && next.item.uri !== prev.item?.uri;
  if (next.status === 'playing' && (prev.status === 'idle' || newSong)) return 'start';
  if (next.status === 'paused' && prev.status === 'playing') return 'pause';
  if (next.status === 'playing' && prev.status === 'paused') return 'resume';
  return null;
}

/**
 * At most one line per `gapMs` (BMO does not comment over every song), problems always
 * get through, and the same line is not said twice in a row.
 */
export class QuipLimiter {
  private last = -Infinity;
  private lastLine = '';
  private turn = 0;

  constructor(private readonly gapMs = 90_000) {}

  pick(kind: keyof typeof LINES | null, now: number): string | null {
    if (!kind) return null;
    const urgent = kind === 'no_device' || kind === 'offline';
    if (!urgent && now - this.last < this.gapMs) return null;
    const options = LINES[kind];
    let line = options[this.turn++ % options.length] ?? '';
    if (line === this.lastLine && options.length > 1)
      line = options[this.turn++ % options.length] ?? line;
    this.last = now;
    this.lastLine = line;
    return line;
  }
}

/** What the mode says when there is nothing to dance to (no voice: shown on screen). */
export const STATUS_LINES: Record<MusicStatus, string> = {
  playing: '',
  paused: '',
  loading: 'BMO está esperando a música começar…',
  idle: 'Nenhuma música tocando. Peça uma para o BMO!',
  offline: 'A música ficou presa do outro lado da internet.',
  no_device: 'BMO encontrou a música, mas não encontrou onde colocar o som.',
  not_connected: 'O Spotify ainda não está conectado.',
  not_configured: 'O Spotify não foi configurado neste BMO.',
};

export const STATUS_HINTS: Record<MusicStatus, string> = {
  playing: 'A: pausar · ◀ ▶: faixa · Setas: volume · ▲: falar · B: sair',
  paused: 'A: tocar · ◀ ▶: faixa · Setas: volume · ▲: falar · B: sair',
  loading: 'B: sair',
  idle: '▲: pedir uma música · B: sair',
  offline: 'A: tentar de novo · B: sair',
  no_device: 'A: tentar de novo · abra o Spotify em um aparelho · B: sair',
  not_connected: 'A: conectar pelo celular · B: sair',
  not_configured: 'B: sair',
};
