/**
 * Configurações → Volume: the speaker's volume (the system's, so BMO's voice, the game, the
 * music and Spotify all follow it). The backend sets PipeWire's default output on the device
 * and only pretends elsewhere (docs/raspberry-pi.md).
 */
import type { ButtonName } from '../../protocol/events';
import { screenCall } from '../../services/screenApi';

export interface VolumeStatus {
  percent: number;
  muted: boolean;
  step: number;
  adapter: 'wpctl' | 'simulated';
}

export const volumeApi = {
  status: () => screenCall<VolumeStatus>('/api/volume'),
  set: (percent: number) => screenCall<VolumeStatus>('/api/volume', { percent }),
};

export const VOLUME_TEXT = {
  title: 'Volume',
  explain: 'O som do BMO todo: a voz, o jogo, as músicas e o Spotify.',
  muted: 'Sem som',
  simulated: '(simulado)',
  unavailable: 'BMO não conseguiu ver o alto-falante.',
  hint: '◀ ▶: mudar · A: testar · B: voltar',
};

export const VOLUME_STEP = 10;

/** Left or down: quieter; right or up: louder; in steps of 10 (0–100). */
export function nextVolume(percent: number, button: ButtonName, step = VOLUME_STEP): number | null {
  const delta =
    button === 'right' || button === 'up'
      ? step
      : button === 'left' || button === 'down'
        ? -step
        : 0;
  if (delta === 0) return null;
  const snapped = Math.round(percent / step) * step;
  const next = Math.max(0, Math.min(100, snapped + delta));
  return next === percent ? null : next;
}

/** "■■■■■■■■□□" (ten blocks). */
export function volumeBar(percent: number): string {
  const full = Math.round(Math.max(0, Math.min(100, percent)) / 10);
  return '■'.repeat(full) + '□'.repeat(10 - full);
}

export function volumeLabel(status: VolumeStatus | null): string {
  if (!status) return '…';
  return status.percent === 0 || status.muted ? VOLUME_TEXT.muted : `${status.percent}%`;
}

export type VolumeEffect = { kind: 'back' } | { kind: 'test' } | { kind: 'set'; percent: number };

export function volumeButton(button: ButtonName, status: VolumeStatus | null): VolumeEffect | null {
  if (button === 'b') return { kind: 'back' };
  if (button === 'a') return { kind: 'test' };
  if (!status) return null;
  const next = nextVolume(status.percent, button, status.step || VOLUME_STEP);
  return next === null ? null : { kind: 'set', percent: next };
}
