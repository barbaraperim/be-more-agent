/**
 * Configurações → Hey BMO: turn the wake word on or off, and how easily it wakes, with the
 * buttons (the device has no dashboard). Saved in this screen's voice settings
 * (features/voice/settings.ts), the same ones the dashboard changes.
 */
import type { ButtonName } from '../../protocol/events';
import type { VoiceSettings } from '../voice/settings';

/** Higher sensitivity = a lower score threshold (wakes more easily, and by mistake more). */
export const SENSITIVITY = [
  { label: 'Baixa', threshold: 0.7 },
  { label: 'Média', threshold: 0.5 },
  { label: 'Alta', threshold: 0.3 },
] as const;

/** The level closest to a threshold (the dashboard's slider allows any value). */
export function sensitivityIndex(threshold: number): number {
  const distance = SENSITIVITY.map((level) => Math.abs(level.threshold - threshold));
  return distance.indexOf(Math.min(...distance));
}

export type HeyItem = 'on' | 'sensitivity' | 'back';
export const HEY_ITEMS: HeyItem[] = ['on', 'sensitivity', 'back'];

export const HEY_TEXT = {
  title: 'Hey BMO',
  on: 'Ouvir “Hey BMO”',
  sensitivity: 'Sensibilidade',
  back: 'Voltar',
  yes: 'Ligado',
  no: 'Desligado',
  explain:
    'Com o rosto na tela, diga “Hey Bimo” e BMO começa a ouvir, sem apertar nada. ' +
    'Ele escuta aqui mesmo: nada sai do BMO antes de ele acordar.',
  sensitivityHelp: 'Alta acorda mais fácil, mas também pode acordar sem ninguém chamar.',
  failed: 'Da última vez, BMO não conseguiu ouvir:',
  hint: 'Setas: escolher · ◀ ▶ ou A: mudar · B: voltar',
};

type WakePrefs = Pick<VoiceSettings, 'wakeWord' | 'wakeThreshold'>;

export type HeyEffect = { kind: 'back' } | { kind: 'set'; patch: Partial<WakePrefs> };

export function heyButton(
  index: number,
  button: ButtonName,
  prefs: WakePrefs,
): { index: number; effect?: HeyEffect } {
  const n = HEY_ITEMS.length;
  if (button === 'up') return { index: (index + n - 1) % n };
  if (button === 'down') return { index: (index + 1) % n };
  if (button === 'b') return { index, effect: { kind: 'back' } };
  const item = HEY_ITEMS[index] ?? 'back';
  const change = button === 'a' || button === 'left' || button === 'right';
  if (item === 'on' && change)
    return { index, effect: { kind: 'set', patch: { wakeWord: !prefs.wakeWord } } };
  if (item === 'sensitivity' && change) {
    const step = button === 'left' ? -1 : 1;
    const levels = SENSITIVITY.length;
    const next = (sensitivityIndex(prefs.wakeThreshold) + step + levels) % levels;
    return {
      index,
      effect: { kind: 'set', patch: { wakeThreshold: SENSITIVITY[next]?.threshold ?? 0.5 } },
    };
  }
  if (item === 'back' && button === 'a') return { index, effect: { kind: 'back' } };
  return { index };
}
