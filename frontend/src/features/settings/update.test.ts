import { describe, expect, it } from 'vitest';
import {
  installing,
  statusLine,
  UPDATE_TEXT,
  updateButton,
  updateItems,
  versionLabel,
  type UpdateStatus,
} from './update';

const LATEST = 'f60c3597f419828e80b929e864c556f8346492df';

function status(patch: Partial<UpdateStatus> = {}): UpdateStatus {
  return {
    enabled: true,
    canInstall: true,
    state: 'available',
    reason: null,
    current: { commit: 'a'.repeat(40), short: 'aaaaaaa', date: '2026-12-28T22:00:00-03:00' },
    latest: { commit: LATEST, short: 'f60c359', date: '2026-12-29T00:40:00-03:00' },
    behind: 2,
    notes: ['Belly: oito conversas novas', 'Pi: rosto do BMO no fundo'],
    checkedAt: 1,
    offer: true,
    upgrade: null,
    ...patch,
  };
}

describe('Atualizar BMO', () => {
  it('asks with "Depois" selected first, and installs only on A over "Atualizar agora"', () => {
    const s = status();
    expect(updateItems(s)).toEqual(['later', 'now']);
    expect(updateButton(0, 'a', s).effect).toEqual({ kind: 'later' });
    const moved = updateButton(0, 'down', s);
    expect(moved.index).toBe(1);
    expect(updateButton(moved.index, 'a', s).effect).toEqual({ kind: 'start', commit: LATEST });
  });

  it('B is "Depois" when BMO offered it, and just back otherwise', () => {
    expect(updateButton(1, 'b', status()).effect).toEqual({ kind: 'later' });
    expect(updateButton(0, 'b', status({ offer: false, state: 'up_to_date' })).effect).toEqual({
      kind: 'back',
    });
  });

  it('nothing to install: look again or go back; off the device: only back', () => {
    expect(updateItems(status({ state: 'up_to_date', offer: false }))).toEqual(['again', 'back']);
    expect(updateButton(0, 'a', status({ state: 'error' })).effect).toEqual({ kind: 'check' });
    expect(updateItems(status({ canInstall: false }))).toEqual(['again', 'back']);
    expect(updateItems(status({ enabled: false }))).toEqual(['back']);
    expect(updateItems(null)).toEqual(['back']);
  });

  it('no way out while it installs', () => {
    const s = status({ upgrade: { phase: 'installing' } });
    expect(installing(s)).toBe(true);
    for (const b of ['a', 'b', 'up', 'down'] as const)
      expect(updateButton(0, b, s).effect).toBe(undefined);
    expect(installing(status({ upgrade: { phase: 'done' } }))).toBe(false);
  });

  it("says what it found in BMO's words, with a short version label", () => {
    expect(statusLine(status())).toBe(UPDATE_TEXT.available(2));
    expect(statusLine(status({ behind: 1 }))).toBe('Tem uma novidade para o BMO!');
    expect(statusLine(status({ state: 'error', reason: 'offline' }))).toBe(UPDATE_TEXT.offline);
    expect(statusLine(status({ state: 'blocked' }))).toBe(UPDATE_TEXT.blocked);
    expect(statusLine(status({ enabled: false }))).toBe(UPDATE_TEXT.off);
    expect(versionLabel(status().latest)).toBe('29/12 · f60c359');
  });
});
