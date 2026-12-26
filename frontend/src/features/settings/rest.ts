/**
 * Configurações → Descanso (docs/rest-mode.md): rest now, and after how long BMO rests by
 * himself. Resting is not turning off: the app, the music and the wake word keep going.
 */
import type { ButtonName } from '../../protocol/events';
import { screenCall } from '../../services/screenApi';

export const REST_OPTIONS = [0, 5, 10, 15, 30] as const;

export interface RestStatus {
  afterMin: number;
  options: number[];
  resting: boolean;
  brightness: { control: 'backlight' | 'visual'; reason?: string; device?: string };
}

export const restApi = {
  status: () => screenCall<RestStatus>('/api/rest'),
  set: (afterMin: number) =>
    screenCall<{ ok: boolean; afterMin: number }>('/api/rest/settings', { afterMin }),
  start: () => screenCall<{ ok: boolean }>('/api/rest/start', {}),
};

export type RestItem = 'now' | 'auto' | 'back';
export const REST_ITEMS: RestItem[] = ['now', 'auto', 'back'];

export const REST_TEXT = {
  now: 'Descansar agora',
  auto: 'Descansar sozinho',
  back: 'Voltar',
  explain: 'BMO não desliga: ele fecha os olhos e acorda com um botão ou um toque.',
  visual:
    'A tela só fica mais escura na imagem: a luz da tela continua acesa e pode não economizar energia.',
};

export function restOptionLabel(minutes: number): string {
  return minutes === 0 ? 'Nunca' : `${minutes} min`;
}

/** The next option (◀ goes back). */
export function nextOption(current: number, step: 1 | -1): number {
  const i = REST_OPTIONS.indexOf(current as (typeof REST_OPTIONS)[number]);
  const n = REST_OPTIONS.length;
  return REST_OPTIONS[((i < 0 ? 2 : i) + step + n) % n] ?? 10;
}

export type RestEffect = { kind: 'back' } | { kind: 'start' } | { kind: 'set'; afterMin: number };

export function restButton(
  index: number,
  button: ButtonName,
  afterMin: number,
): { index: number; effect?: RestEffect } {
  const n = REST_ITEMS.length;
  if (button === 'up') return { index: (index + n - 1) % n };
  if (button === 'down') return { index: (index + 1) % n };
  if (button === 'b') return { index, effect: { kind: 'back' } };
  const item = REST_ITEMS[index] ?? 'back';
  if (item === 'auto' && (button === 'a' || button === 'right' || button === 'left')) {
    return {
      index,
      effect: { kind: 'set', afterMin: nextOption(afterMin, button === 'left' ? -1 : 1) },
    };
  }
  if (button !== 'a') return { index };
  if (item === 'now') return { index, effect: { kind: 'start' } };
  return { index, effect: { kind: 'back' } };
}
