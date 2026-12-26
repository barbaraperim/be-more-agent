import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ButtonName } from '../../protocol/events';
import {
  checkRestore,
  dataButton,
  dataError,
  dataExpired,
  DATA_TEXT,
  forgetLocalGameCopies,
  formatBytes,
  formatDate,
  markRestored,
  RESTORE_SEEN_KEY,
  resumedResult,
  resumeView,
  syncRestore,
  type DataStatus,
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

const idle: DataStatus = {
  phase: 'idle',
  progress: 0,
  job: null,
  last: null,
  restoreId: null,
  awaitingConfirmation: false,
};

function memory(): Pick<globalThis.Storage, 'getItem' | 'setItem' | 'removeItem'> & {
  items: Map<string, string>;
} {
  const items = new Map<string, string>([
    ['bmo:be-more-affection:save', '{"journal":1}'],
    ['bmo:be-more-affection:active-slot', 'main'],
  ]);
  return {
    items,
    getItem: (k) => items.get(k) ?? null,
    setItem: (k, v) => void items.set(k, v),
    removeItem: (k) => void items.delete(k),
  };
}

describe('Meus dados after the screen comes back', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('shows an operation still running as working', () => {
    const list: DataView = { step: 'list', index: 0 };
    expect(resumeView(list, idle)).toBe(list);
    const restoring: DataStatus = {
      ...idle,
      phase: 'restoring',
      progress: 0.4,
      job: { id: 'j1', action: 'restore' },
    };
    expect(resumeView(list, restoring)).toEqual({
      step: 'working',
      text: DATA_TEXT.restoring,
      job: 'j1',
    });
    const mine: DataView = { step: 'working', text: DATA_TEXT.creating };
    expect(resumeView(mine, restoring)).toBe(mine); // this screen's own request: left alone
  });

  it('shows how a resumed operation ended', () => {
    const resumed: DataView = { step: 'working', text: DATA_TEXT.restoring, job: 'j1' };
    expect(resumedResult(resumed, { ...idle, phase: 'restoring' })).toBe(resumed); // not yet
    expect(
      resumedResult(resumed, { ...idle, last: { action: 'restore', id: 'j1', ok: true } }),
    ).toEqual({ step: 'result', text: DATA_TEXT.restored, reload: true });
    expect(
      resumedResult(resumed, {
        ...idle,
        last: { action: 'restore', id: 'j1', ok: false, error: 'restore_failed' },
      }),
    ).toEqual({ step: 'result', text: dataError('restore_failed') });
    expect(
      resumedResult(
        { ...resumed, job: 'j2' },
        { ...idle, last: { action: 'create', id: 'j2', ok: true, sizeBytes: 2048 } },
      ),
    ).toEqual({ step: 'result', text: 'Pronto! BMO guardou a cópia (2 KB).' });
    // A check has no result to show here: choose the backup again.
    expect(resumedResult({ ...resumed, job: 'j3' }, idle)).toEqual({ step: 'list', index: 1 });
    // A screen's own request (no job) gets its answer from the request.
    const own: DataView = { step: 'working', text: DATA_TEXT.creating };
    expect(resumedResult(own, idle)).toBe(own);
  });

  it('forgets the game copies once for a restore it did not see end', () => {
    const store = memory();
    expect(syncRestore(store, null)).toBe(false);
    expect(store.items.size).toBe(2);
    expect(syncRestore(store, 'r1')).toBe(true);
    expect(store.items.get('bmo:be-more-affection:save')).toBeUndefined();
    expect(store.items.get(RESTORE_SEEN_KEY)).toBe('r1');
    store.items.set('bmo:be-more-affection:save', '{"journal":2}'); // played since
    expect(syncRestore(store, 'r1')).toBe(false);
    expect(store.items.get('bmo:be-more-affection:save')).toBe('{"journal":2}');
    markRestored(store, 'r2'); // seen ending on this screen
    expect(syncRestore(store, 'r2')).toBe(false);
  });

  it('asks BMO on start, and does nothing without a backend', async () => {
    const store = memory();
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response(JSON.stringify({ ...idle, restoreId: 'r9' }))),
    );
    expect(await checkRestore(store)).toBe(true);
    expect(store.items.get(RESTORE_SEEN_KEY)).toBe('r9');
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => {
        throw new TypeError('offline');
      }),
    );
    expect(await checkRestore(memory())).toBe(false);
  });

  it('explains an unfinished restore and a stop in the middle', () => {
    expect(dataError('recovering')).toMatch(/não terminou/);
    expect(dataError('cancelled')).toMatch(/Nada foi mudado/);
  });
});
