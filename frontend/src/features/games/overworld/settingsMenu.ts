import type { SettingsStore, TextSpeed } from '../state/settings';

/**
 * The "Configurações" menu, shared by the pause menu and the title screen. Each row cycles its
 * value with A (BMO buttons: no sliders); "Voltar" closes. Changes apply and persist at once.
 */
export interface MenuItem {
  id: string;
  label: string;
}

const SPEEDS: readonly TextSpeed[] = ['slow', 'normal', 'fast'];
const SPEED_NAMES: Readonly<Record<TextSpeed, string>> = {
  slow: 'lento',
  normal: 'normal',
  fast: 'rápido',
};
const pct = (v: number) => `${Math.round(v * 100)}%`;
/** 0 → 20% → … → 100% → back to `min`. */
const step = (v: number, min = 0) =>
  v >= 0.99 ? min : Math.min(1, Math.round((v + 0.2) * 10) / 10);

export function settingsItems(settings: SettingsStore): MenuItem[] {
  const s = settings.data;
  return [
    { id: 'volume', label: `Volume: ${pct(s.masterVolume)}` },
    { id: 'music', label: `Música e ambiente: ${pct(s.musicVolume)}` },
    { id: 'sfx', label: `Efeitos: ${pct(s.sfxVolume)}` },
    { id: 'dialogue', label: `Gravações: ${pct(s.dialogueVolume)}` },
    { id: 'mute', label: `Som: ${s.muted ? 'desligado' : 'ligado'}` },
    { id: 'text', label: `Texto: ${SPEED_NAMES[s.textSpeed]}` },
    { id: 'brightness', label: `Brilho: ${pct(s.brightness)}` },
    { id: 'motion', label: `Movimento reduzido: ${s.reducedMotion ? 'sim' : 'não'}` },
    {
      id: 'cooking',
      label: `Ajuda na cozinha: ${s.cookingAssist === 'extra' ? 'extra' : 'normal'}`,
    },
    { id: 'back', label: 'Voltar' },
  ];
}

/** Applies one row. False for "Voltar" (or nothing chosen): close the menu. */
export function applySettingsChoice(settings: SettingsStore, choice: string | null): boolean {
  const s = settings.data;
  switch (choice) {
    case 'volume':
      settings.update({ masterVolume: step(s.masterVolume) });
      return true;
    case 'music':
      settings.update({ musicVolume: step(s.musicVolume) });
      return true;
    case 'sfx':
      settings.update({ sfxVolume: step(s.sfxVolume) });
      return true;
    case 'dialogue':
      settings.update({ dialogueVolume: step(s.dialogueVolume) });
      return true;
    case 'mute':
      settings.update({ muted: !s.muted });
      return true;
    case 'text':
      settings.update({ textSpeed: SPEEDS[(SPEEDS.indexOf(s.textSpeed) + 1) % SPEEDS.length] });
      return true;
    case 'brightness':
      settings.update({ brightness: step(s.brightness, 0.5) });
      return true;
    case 'motion':
      settings.update({ reducedMotion: !s.reducedMotion });
      return true;
    case 'cooking':
      settings.update({ cookingAssist: s.cookingAssist === 'extra' ? 'normal' : 'extra' });
      return true;
    default:
      return false;
  }
}
