import { describe, expect, it } from 'vitest';
import type { ButtonName } from '../../protocol/events';
import {
  dataButton,
  dataError,
  dataExpired,
  DATA_TEXT,
  forgetLocalGameCopies,
  formatBytes,
  formatDate,
  type DataView,
  type Storage,
} from './data';

const storage: Storage = {
  freeBytes: 5_000_000_000,
  adventures: 2,
  adventuresBytes: 40_000,
  photos: 3,
  photosBytes: 900_000,
  memoriesBytes: 20_000,
  backups: 1,
  destinations: [
    { id: 'internal', label: 'Cartão de memória do BMO', kind: 'internal', freeBytes: 1 },
    { id: 'usb:PENDRIVE', label: 'PENDRIVE', kind: 'usb', freeBytes: 2 },
  ],
  backupList: [
    {
      id: 'usb:PENDRIVE/bmo-backup-20261201-101010.zip',
      name: 'bmo-backup-20261201-101010.zip',
      destination: 'usb:PENDRIVE',
      label: 'PENDRIVE',
      sizeBytes: 1000,
      beforeRestore: false,
    },
  ],
};

function press(view: DataView, ...buttons: ButtonName[]) {
  let step: ReturnType<typeof dataButton> = { view };
  for (const b of buttons) step = dataButton(step.view, b, storage);
  return step;
}

const contents = {
  createdAt: '2026-12-01T10:10:10Z',
  adventures: 1,
  photos: 1,
  memories: true,
  totalBytes: 9,
};

describe('Meus dados', () => {
  it('shows the spec line', () => {
    expect(DATA_TEXT.intro).toBe(
      'BMO vai guardar uma cópia das nossas aventuras. Assim elas podem viajar para outro cartão de memória.',
    );
    expect(DATA_TEXT.privacy).toMatch(/não é protegida por senha/);
  });

  it('creates a backup on the chosen destination', () => {
    const list: DataView = { step: 'list', index: 0 };
    expect(press(list, 'a')).toEqual({
      view: { step: 'destinations', index: 0 },
      effect: { kind: 'load' },
    });
    expect(press({ step: 'destinations', index: 0 }, 'down', 'a')).toEqual({
      view: { step: 'working', text: DATA_TEXT.creating },
      effect: { kind: 'create', destination: 'usb:PENDRIVE' },
    });
    // "Voltar" after the destinations, and B.
    expect(press({ step: 'destinations', index: 0 }, 'down', 'down', 'a').view).toEqual({
      step: 'list',
      index: 0,
    });
    expect(press({ step: 'destinations', index: 1 }, 'b').view).toEqual({ step: 'list', index: 0 });
  });

  it('restores only after the token and an explicit "Restaurar"', () => {
    const prepare = press({ step: 'list', index: 1 }, 'a', 'a');
    expect(prepare.effect).toEqual({
      kind: 'prepare',
      backup: 'usb:PENDRIVE/bmo-backup-20261201-101010.zip',
    });
    const confirm: DataView = { step: 'confirm', backup: 'b', token: 't', contents, yes: false };
    // "Ainda não" is selected first: A cancels.
    expect(press(confirm, 'a')).toEqual({
      view: { step: 'list', index: 1 },
      effect: { kind: 'cancel' },
    });
    expect(press(confirm, 'b').effect).toEqual({ kind: 'cancel' });
    expect(press(confirm, 'right', 'a')).toEqual({
      view: { step: 'working', text: DATA_TEXT.restoring },
      effect: { kind: 'confirm', token: 't' },
    });
  });

  it('asks again when the token runs out', () => {
    const confirm: DataView = { step: 'confirm', backup: 'b', token: 't', contents, yes: true };
    expect(dataExpired(confirm, 'other')).toBe(confirm);
    const expired = dataExpired(confirm, 't');
    expect(expired).toEqual({ step: 'expired', backup: 'b', yes: false });
    expect(press(expired, 'a').effect).toEqual({ kind: 'cancel' });
    expect(press(expired, 'left', 'a').effect).toEqual({ kind: 'prepare', backup: 'b' });
  });

  it('nothing interrupts a backup or restore under way', () => {
    const working: DataView = { step: 'working', text: 'x' };
    for (const b of ['a', 'b', 'up', 'start'] as ButtonName[]) {
      expect(press(working, b)).toEqual({ view: working });
    }
  });

  it('reloads after a restore, goes back after other results', () => {
    expect(press({ step: 'result', text: 'x', reload: true }, 'a').effect).toEqual({
      kind: 'reload',
    });
    expect(press({ step: 'result', text: 'x' }, 'b')).toEqual({ view: { step: 'list', index: 0 } });
  });

  it('explains errors without technical words', () => {
    expect(dataError('corrupt')).toMatch(/Nada foi mudado/);
    expect(dataError('busy', 'game')).toBe('Feche o jogo antes de restaurar.');
    expect(dataError('weird')).toBe('Algo deu errado. Nada foi mudado.');
  });

  it('formats sizes and dates', () => {
    expect(formatBytes(2048)).toBe('2 KB');
    expect(formatBytes(5 * 1024 * 1024)).toBe('5,0 MB');
    expect(formatBytes(null)).toBe('?');
    expect(formatDate('2026-12-01T15:10:10Z')).toBe('01/12/2026');
    expect(formatDate('nope')).toBe('data desconhecida');
  });

  it('forgets the game copies in the browser after a restore', () => {
    const removed: string[] = [];
    forgetLocalGameCopies({ removeItem: (k: string) => removed.push(k) });
    expect(removed).toEqual([
      'bmo:be-more-affection:save',
      'bmo:be-more-affection:save:aventura2',
      'bmo:be-more-affection:settings',
      'bmo:be-more-affection:active-slot',
    ]);
  });
});
