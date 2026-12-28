/**
 * BMO's on-screen keyboard, driven by the physical buttons (docs/network.md): the D-pad
 * moves, A presses the key, B cancels, the triangle deletes. Lower and upper case, digits, symbols,
 * space, delete, show/hide (for passwords), confirm and cancel. A tap on a key (the
 * touchscreen) presses it too, where the screen offers it (the video search).
 *
 * The text lives only in the component that shows the keyboard (React state): never in the
 * app's store, local storage, logs or anything sent to the assistant.
 */
import type { ButtonName } from '../../protocol/events';

export type Layer = 'lower' | 'upper' | 'digits' | 'symbols';

export type Key =
  | { kind: 'char'; ch: string }
  | { kind: 'layer'; layer: Layer; label: string }
  | { kind: 'space' }
  | { kind: 'delete' }
  | { kind: 'reveal' }
  | { kind: 'confirm' }
  | { kind: 'cancel' };

const CHARS: Record<Layer, string[]> = {
  lower: ['1234567890', 'qwertyuiop', 'asdfghjkl', 'zxcvbnm-_.'],
  upper: ['1234567890', 'QWERTYUIOP', 'ASDFGHJKL', 'ZXCVBNM-_.'],
  digits: ['1234567890', '@#$%&*+=/?', '!"\'():;,.', '-_~^<>[]{}'],
  symbols: ['1234567890', '\\|`~^<>[]{}', '!?@#$%&*()', '-_+=.,:;"\''],
};

export interface KeyboardState {
  text: string;
  layer: Layer;
  row: number;
  col: number;
  reveal: boolean;
}

export interface KeyboardOptions {
  secret: boolean;
  maxLength: number;
}

export function newKeyboard(text = ''): KeyboardState {
  return { text, layer: 'lower', row: 1, col: 0, reveal: false };
}

export function keysFor(layer: Layer, secret: boolean): Key[][] {
  const rows: Key[][] = CHARS[layer].map((r) => [...r].map((ch) => ({ kind: 'char', ch }) as Key));
  const shift: Key =
    layer === 'lower'
      ? { kind: 'layer', layer: 'upper', label: 'ABC' }
      : { kind: 'layer', layer: 'lower', label: 'abc' };
  const other: Key =
    layer === 'digits'
      ? { kind: 'layer', layer: 'symbols', label: '#+=' }
      : { kind: 'layer', layer: 'digits', label: '?!@' };
  const bottom: Key[] = [shift, other, { kind: 'space' }, { kind: 'delete' }];
  if (secret) bottom.push({ kind: 'reveal' });
  bottom.push({ kind: 'cancel' }, { kind: 'confirm' });
  rows.push(bottom);
  return rows;
}

export function keyLabel(key: Key, reveal: boolean): string {
  switch (key.kind) {
    case 'char':
      return key.ch;
    case 'layer':
      return key.label;
    case 'space':
      return 'espaço';
    case 'delete':
      return '⌫';
    case 'reveal':
      return reveal ? 'ocultar' : 'mostrar';
    case 'cancel':
      return 'cancelar';
    case 'confirm':
      return 'OK';
  }
}

export function currentKey(state: KeyboardState, secret: boolean): Key {
  const rows = keysFor(state.layer, secret);
  const row = rows[Math.min(state.row, rows.length - 1)] ?? [];
  return row[Math.min(state.col, row.length - 1)] ?? { kind: 'cancel' };
}

/** What the text field shows: dots for a hidden password. */
export function shownText(state: KeyboardState, secret: boolean): string {
  return secret && !state.reveal ? '•'.repeat([...state.text].length) : state.text;
}

export type KeyboardResult =
  { state: KeyboardState; done?: undefined } | { state: KeyboardState; done: 'confirm' | 'cancel' };

function move(state: KeyboardState, dRow: number, dCol: number, secret: boolean): KeyboardState {
  const rows = keysFor(state.layer, secret);
  if (dRow !== 0) {
    const from = rows[state.row] ?? [];
    const row = (state.row + dRow + rows.length) % rows.length;
    const to = rows[row] ?? [];
    // Keep roughly the same horizontal position between rows of different lengths.
    const ratio = from.length > 1 ? state.col / (from.length - 1) : 0;
    return { ...state, row, col: Math.round(ratio * (to.length - 1)) };
  }
  const length = (rows[state.row] ?? []).length;
  return { ...state, col: (state.col + dCol + length) % length };
}

function type(state: KeyboardState, ch: string, maxLength: number): KeyboardState {
  if ([...state.text].length >= maxLength) return state;
  return { ...state, text: state.text + ch };
}

function deleteLast(state: KeyboardState): KeyboardState {
  return { ...state, text: [...state.text].slice(0, -1).join('') };
}

export function press(state: KeyboardState, opts: KeyboardOptions): KeyboardResult {
  const key = currentKey(state, opts.secret);
  switch (key.kind) {
    case 'char':
      return { state: type(state, key.ch, opts.maxLength) };
    case 'space':
      return { state: type(state, ' ', opts.maxLength) };
    case 'delete':
      return { state: deleteLast(state) };
    case 'reveal':
      return { state: { ...state, reveal: !state.reveal } };
    case 'layer': {
      // Same position in the new layer (rows have the same shape).
      return { state: { ...state, layer: key.layer } };
    }
    case 'cancel':
      return { state, done: 'cancel' };
    case 'confirm':
      return { state, done: 'confirm' };
  }
}

/** A tap on a key (the touchscreen): that key, pressed. */
export function tapKey(
  state: KeyboardState,
  row: number,
  col: number,
  opts: KeyboardOptions,
): KeyboardResult {
  return press({ ...state, row, col }, opts);
}

/** One physical button on the keyboard. */
export function keyboardButton(
  state: KeyboardState,
  button: ButtonName,
  opts: KeyboardOptions,
): KeyboardResult {
  switch (button) {
    case 'up':
      return { state: move(state, -1, 0, opts.secret) };
    case 'down':
      return { state: move(state, 1, 0, opts.secret) };
    case 'left':
      return { state: move(state, 0, -1, opts.secret) };
    case 'right':
      return { state: move(state, 0, 1, opts.secret) };
    case 'a':
      return press(state, opts);
    case 'b':
      return { state, done: 'cancel' };
    case 'select':
      return { state: deleteLast(state) };
    default:
      return { state };
  }
}
