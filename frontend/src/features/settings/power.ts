/**
 * The power section (docs/power.md): Voltar, Reiniciar, Desligar, each with an explicit
 * confirmation whose safe answer ("Ainda não") is selected first. Turning off takes two
 * calls: `request` (a one-time token for this dialog) and `confirm` with it. The token
 * lasts `expiresInS`; when it runs out the dialog says so and the safe answer is selected
 * again. Nothing asks for a new token by itself: trying again takes a button.
 */
import type { ButtonName } from '../../protocol/events';
import { screenCall } from '../../services/screenApi';

export type PowerAction = 'poweroff' | 'reboot';

export interface PowerStatus {
  /** `running` (`step` says which part), `accepted` (the system took the command). */
  phase: 'idle' | 'running' | 'accepted' | 'failed';
  step?: string | null;
  action: PowerAction | null;
  steps: { name: string; ok: boolean; error?: string }[];
  error: string | null;
  adapter: string;
  simulated: boolean;
  allowed?: string;
}

export const powerApi = {
  status: () => screenCall<PowerStatus>('/api/power/status'),
  request: (action: PowerAction) =>
    screenCall<{ token: string; action: PowerAction; expiresInS: number }>('/api/power/request', {
      action,
    }),
  cancel: () => screenCall<{ ok: boolean }>('/api/power/cancel', {}),
  confirm: (token: string) =>
    screenCall<{ ok: boolean; error?: string } & Partial<PowerStatus>>('/api/power/confirm', {
      token,
    }),
};

export const POWER_ITEMS: { id: 'back' | PowerAction; label: string }[] = [
  { id: 'back', label: 'Voltar' },
  { id: 'reboot', label: 'Reiniciar' },
  { id: 'poweroff', label: 'Desligar' },
];

export const CONFIRM_TEXT: Record<
  PowerAction,
  { question: string; detail: string; no: string; yes: string }
> = {
  poweroff: {
    question: 'BMO está ficando com soninho. Você quer desligar BMO?',
    detail: 'BMO vai guardar todas as coisas antes de dormir.',
    no: 'Ainda não',
    yes: 'Boa noite, BMO',
  },
  reboot: {
    question: 'BMO vai tirar um cochilo rapidinho e já volta. Reiniciar agora?',
    detail: 'BMO vai guardar todas as coisas antes de reiniciar.',
    no: 'Ainda não',
    yes: 'Reiniciar',
  },
};

export const EXPIRED_TEXT = {
  question:
    'BMO ficou esperando tanto tempo que esqueceu se era para dormir. Vamos tentar novamente?',
  no: 'Ainda não',
  yes: 'Tentar de novo',
};

export type PowerView =
  | { step: 'list'; index: number }
  | { step: 'asking'; action: PowerAction }
  | { step: 'confirm'; action: PowerAction; token: string; yes: boolean }
  | { step: 'expired'; action: PowerAction; yes: boolean };

/** The token ran out (the screen's timer or the backend said `expired`): ask again, with
 * "Ainda não" selected. A view for another token is left alone. */
export function powerExpired(view: PowerView, token: string): PowerView {
  if (view.step !== 'confirm' || view.token !== token) return view;
  return { step: 'expired', action: view.action, yes: false };
}

export type PowerEffect =
  | { kind: 'back' }
  | { kind: 'request'; action: PowerAction }
  | { kind: 'cancel' }
  | { kind: 'confirm'; token: string };

export function powerButton(
  view: PowerView,
  button: ButtonName,
): { view: PowerView; effect?: PowerEffect } {
  if (view.step === 'list') {
    const n = POWER_ITEMS.length;
    if (button === 'up') return { view: { ...view, index: (view.index + n - 1) % n } };
    if (button === 'down') return { view: { ...view, index: (view.index + 1) % n } };
    if (button === 'b') return { view, effect: { kind: 'back' } };
    if (button !== 'a') return { view };
    const item = POWER_ITEMS[view.index]?.id ?? 'back';
    if (item === 'back') return { view, effect: { kind: 'back' } };
    return { view: { step: 'asking', action: item }, effect: { kind: 'request', action: item } };
  }
  const list: PowerView = {
    step: 'list',
    index: POWER_ITEMS.findIndex((i) => i.id === view.action),
  };
  if (view.step === 'asking') {
    return button === 'b' ? { view: list, effect: { kind: 'cancel' } } : { view };
  }
  if (button === 'b') return { view: list, effect: { kind: 'cancel' } };
  if (['up', 'down', 'left', 'right'].includes(button)) {
    return { view: { ...view, yes: !view.yes } };
  }
  if (button !== 'a') return { view };
  if (!view.yes) return { view: list, effect: { kind: 'cancel' } };
  if (view.step === 'expired') {
    return {
      view: { step: 'asking', action: view.action },
      effect: { kind: 'request', action: view.action },
    };
  }
  return { view, effect: { kind: 'confirm', token: view.token } };
}

export function shutdownLine(action: PowerAction | null, phase: PowerStatus['phase']): string {
  if (phase !== 'accepted') return 'BMO está guardando todas as coisas…';
  return action === 'reboot'
    ? 'BMO está reiniciando. Já volta!'
    : 'BMO está desligando. Aguarde antes de desconectar a energia.';
}
