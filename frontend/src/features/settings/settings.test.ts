import { nextVolume, volumeBar, volumeButton, volumeLabel, type VolumeStatus } from './volume';
import { describe, expect, it } from 'vitest';
import { bmoReducer, initialState } from '../../state';
import {
  currentKey,
  keyboardButton,
  keysFor,
  newKeyboard,
  shownText,
  type KeyboardState,
} from './keyboard';
import { networkActions, settingsButton, wifiRows, type View, type WifiData } from './model';
import {
  bars,
  failureLine,
  PHASE_LINES,
  signalBars,
  staleStatus,
  type WifiNetwork,
} from './network';
import { powerButton, powerExpired, shutdownLine, type PowerView } from './power';
import type { ButtonName } from '../../protocol/events';

const net = (ssid: string, extra: Partial<WifiNetwork> = {}): WifiNetwork => ({
  ssid,
  signal: 60,
  secure: true,
  saved: false,
  active: false,
  ...extra,
});
const data: WifiData = {
  status: null,
  networks: [
    net('Casa', { saved: true, active: true }),
    net('Café', { secure: false }),
    net('Nova'),
  ],
  busy: false,
};

function press(view: View, ...seq: ButtonName[]) {
  let v = view;
  let effect;
  for (const b of seq) ({ view: v, effect } = settingsButton(v, b, data));
  return { view: v, effect };
}

function type(state: KeyboardState, secret: boolean, text: string): KeyboardState {
  // Find each character's key on the current layer by walking the grid with the buttons.
  let s = state;
  for (const ch of text) {
    const rows = keysFor(s.layer, secret);
    const r = rows.findIndex((row) => row.some((k) => k.kind === 'char' && k.ch === ch));
    expect(r).toBeGreaterThanOrEqual(0);
    s = { ...s, row: r, col: rows[r]!.findIndex((k) => k.kind === 'char' && k.ch === ch) };
    s = keyboardButton(s, 'a', { secret, maxLength: 64 }).state;
  }
  return s;
}

describe('virtual keyboard', () => {
  it('types, switches case, deletes and hides the password', () => {
    let s = type(newKeyboard(), true, 'bmo');
    expect(s.text).toBe('bmo');
    expect(shownText(s, true)).toBe('•••');
    // bottom row: ABC switches to upper case.
    s = { ...s, row: 4, col: 0 };
    expect(currentKey(s, true)).toMatchObject({ kind: 'layer', layer: 'upper' });
    s = keyboardButton(s, 'a', { secret: true, maxLength: 64 }).state;
    s = type(s, true, 'X1');
    expect(s.text).toBe('bmoX1');
    s = keyboardButton(s, 'select', { secret: true, maxLength: 64 }).state; // the triangle deletes
    expect(s.text).toBe('bmoX');
    const reveal = keysFor(s.layer, true)[4]!.findIndex((k) => k.kind === 'reveal');
    s = keyboardButton({ ...s, row: 4, col: reveal }, 'a', { secret: true, maxLength: 64 }).state;
    expect(shownText(s, true)).toBe('bmoX');
  });

  it('has digits, symbols and space, respects the length limit, and never hides a name', () => {
    expect(keysFor('lower', false)[4]!.some((k) => k.kind === 'reveal')).toBe(false);
    const all = (['lower', 'upper', 'digits', 'symbols'] as const)
      .flatMap((l) => keysFor(l, true).flat())
      .flatMap((k) => (k.kind === 'char' ? [k.ch] : []));
    for (let c = 33; c < 127; c++) expect(all).toContain(String.fromCharCode(c));
    let s: KeyboardState = { ...newKeyboard('x'.repeat(32)), row: 1, col: 0 };
    s = keyboardButton(s, 'a', { secret: false, maxLength: 32 }).state;
    expect(s.text).toHaveLength(32);
    s = { ...newKeyboard(), row: 4, col: 2 };
    expect(currentKey(s, false).kind).toBe('space');
    expect(keyboardButton(s, 'a', { secret: false, maxLength: 32 }).state.text).toBe(' ');
  });

  it('wraps around and keeps the column between rows', () => {
    let s = newKeyboard();
    s = keyboardButton(s, 'left', { secret: true, maxLength: 64 }).state;
    expect(s.col).toBe(9);
    s = keyboardButton(s, 'up', { secret: true, maxLength: 64 }).state;
    expect(s.row).toBe(0);
    s = keyboardButton({ ...s, row: 3, col: 9 }, 'down', { secret: true, maxLength: 64 }).state;
    expect(currentKey(s, true).kind).toBe('confirm');
  });

  it('confirms or cancels', () => {
    const s = newKeyboard('abc');
    expect(keyboardButton(s, 'b', { secret: true, maxLength: 64 }).done).toBe('cancel');
    const ok = keysFor('lower', true)[4]!.findIndex((k) => k.kind === 'confirm');
    expect(
      keyboardButton({ ...s, row: 4, col: ok }, 'a', { secret: true, maxLength: 64 }).done,
    ).toBe('confirm');
  });
});

describe('settings navigation', () => {
  it('opens Wi-Fi with a scan and leaves from the menu with B', () => {
    expect(press({ screen: 'menu', index: 0 }, 'a')).toMatchObject({
      view: { screen: 'wifi' },
      effect: { kind: 'scan' },
    });
    expect(press({ screen: 'menu', index: 0 }, 'b').effect).toEqual({ kind: 'leave' });
    expect(press({ screen: 'menu', index: 0 }, 'up', 'a').effect).toEqual({ kind: 'leave' });
    expect(press({ screen: 'menu', index: 0 }, 'down', 'a').view).toEqual({ screen: 'volume' });
    expect(press({ screen: 'menu', index: 0 }, 'down', 'down', 'a').view).toEqual({
      screen: 'hey',
      index: 0,
    });
    expect(press({ screen: 'menu', index: 0 }, 'down', 'down', 'down', 'a').view).toEqual({
      screen: 'data',
    });
    expect(press({ screen: 'menu', index: 0 }, 'down', 'down', 'down', 'down', 'a').view).toEqual({
      screen: 'rest',
      index: 0,
    });
    expect(press({ screen: 'menu', index: 0 }, 'up', 'up', 'a').view).toEqual({
      screen: 'power',
    });
    // Coming back selects the item the screen was opened from.
    expect(press({ screen: 'volume' }, 'b').view).toEqual({ screen: 'menu', index: 1 });
    expect(press({ screen: 'power' }, 'b').view).toEqual({ screen: 'menu', index: 5 });
    expect(press({ screen: 'rest', index: 1 }, 'b').view).toEqual({ screen: 'menu', index: 4 });
    expect(press({ screen: 'data' }, 'b').view).toEqual({ screen: 'menu', index: 3 });
    expect(press({ screen: 'hey', index: 2 }, 'b').view).toEqual({ screen: 'menu', index: 2 });
  });

  it('lists the networks, then refresh and hidden network', () => {
    expect(wifiRows(data).map((r) => r.kind)).toEqual([
      'network',
      'network',
      'network',
      'refresh',
      'hidden',
    ]);
    expect(press({ screen: 'wifi', index: 3 }, 'a').effect).toEqual({ kind: 'scan' });
    expect(press({ screen: 'wifi', index: 0 }, 'b').view).toEqual({ screen: 'menu', index: 0 });
  });

  it('offers what makes sense for each network', () => {
    expect(networkActions(data.networks[0])).toEqual(['disconnect', 'forget', 'back']);
    expect(networkActions(net('Salva', { saved: true }))).toEqual(['connect', 'forget', 'back']);
    expect(networkActions(data.networks[2])).toEqual(['connect', 'back']);
    expect(press({ screen: 'wifi', index: 0 }, 'a', 'a').effect).toEqual({ kind: 'disconnect' });
    expect(press({ screen: 'wifi', index: 0 }, 'a', 'down', 'a').effect).toEqual({
      kind: 'forget',
      ssid: 'Casa',
    });
  });

  it('connects to an open network directly and asks a password for a new secure one', () => {
    expect(press({ screen: 'wifi', index: 1 }, 'a', 'a').effect).toEqual({
      kind: 'connect',
      ssid: 'Café',
      password: null,
      hidden: false,
    });
    const step = press({ screen: 'wifi', index: 2 }, 'a', 'a');
    expect(step.view).toMatchObject({ screen: 'keyboard', purpose: 'password', ssid: 'Nova' });
    expect(step.effect).toBeUndefined();
    if (step.view.screen !== 'keyboard') throw new Error();
    const typed: View = { ...step.view, keyboard: type(step.view.keyboard, true, 'segredo1') };
    const ok = keysFor('lower', true)[4]!.findIndex((k) => k.kind === 'confirm');
    const done = settingsButton(
      { ...typed, keyboard: { ...typed.keyboard, row: 4, col: ok } } as View,
      'a',
      data,
    );
    expect(done.effect).toEqual({
      kind: 'connect',
      ssid: 'Nova',
      password: 'segredo1',
      hidden: false,
    });
    // The password is not kept in the view after it is sent.
    expect(JSON.stringify(done.view)).not.toContain('segredo1');
  });

  it('a hidden network asks the name, then the password (empty: open)', () => {
    let step: { view: View; effect?: unknown } = press({ screen: 'wifi', index: 4 }, 'a');
    expect(step.view).toMatchObject({ screen: 'keyboard', purpose: 'hidden_ssid' });
    if (step.view.screen !== 'keyboard') throw new Error();
    const ok = keysFor('lower', false)[4]!.findIndex((k) => k.kind === 'confirm');
    // An empty name cannot be confirmed.
    const empty = settingsButton(
      { ...step.view, keyboard: { ...step.view.keyboard, row: 4, col: ok } },
      'a',
      data,
    );
    expect(empty.view).toMatchObject({ screen: 'keyboard', purpose: 'hidden_ssid' });
    const named = type(step.view.keyboard, false, 'oculta');
    step = settingsButton({ ...step.view, keyboard: { ...named, row: 4, col: ok } }, 'a', data);
    expect(step.view).toMatchObject({
      screen: 'keyboard',
      purpose: 'hidden_password',
      ssid: 'oculta',
    });
    if (step.view.screen !== 'keyboard') throw new Error();
    const ok2 = keysFor('lower', true)[4]!.findIndex((k) => k.kind === 'confirm');
    const open = settingsButton(
      { ...step.view, keyboard: { ...step.view.keyboard, row: 4, col: ok2 } },
      'a',
      data,
    );
    expect(open.effect).toEqual({ kind: 'connect', ssid: 'oculta', password: null, hidden: true });
  });

  it('does nothing while a Wi-Fi operation runs', () => {
    expect(settingsButton({ screen: 'wifi', index: 1 }, 'a', { ...data, busy: true }).effect).toBe(
      undefined,
    );
  });
});

describe('Wi-Fi words', () => {
  it('shows signal as bars and explains failures', () => {
    expect([0, 10, 30, 60, 90].map(signalBars)).toEqual([0, 1, 2, 3, 4]);
    expect(bars(90)).toBe('▮▮▮▮');
    expect(failureLine('auth_failed')).toMatch(/senha/);
    expect(failureLine('weird')).toBe(failureLine('failed'));
    expect(failureLine('scan_unavailable')).toMatch(/procurar/);
  });

  it('keeps the last known status, marked stale, when it cannot be fetched', () => {
    expect(staleStatus(null)).toBeNull();
    const known = {
      available: true,
      connected: true,
      ssid: 'Casa',
      signal: 80,
      internet: 'full' as const,
      adapter: 'nmcli',
      phase: 'connected' as const,
      lastError: null,
      simulated: false,
    };
    expect(staleStatus(known)).toEqual({ ...known, stale: true });
    expect(PHASE_LINES.unknown).toMatch(/não sabe/);
  });
});

describe('power', () => {
  it('needs an explicit yes; the safe answer is selected first', () => {
    let v: PowerView = { step: 'list', index: 0 };
    expect(powerButton(v, 'a').effect).toEqual({ kind: 'back' });
    let step = powerButton(powerButton(powerButton(v, 'down').view, 'down').view, 'a');
    expect(step).toEqual({
      view: { step: 'asking', action: 'poweroff' },
      effect: { kind: 'request', action: 'poweroff' },
    });
    v = { step: 'confirm', action: 'poweroff', token: 't', yes: false };
    expect(powerButton(v, 'a')).toMatchObject({
      view: { step: 'list' },
      effect: { kind: 'cancel' },
    });
    expect(powerButton(v, 'b').effect).toEqual({ kind: 'cancel' });
    step = powerButton(powerButton(v, 'right').view, 'a');
    expect(step.effect).toEqual({ kind: 'confirm', token: 't' });
    // While the token is being asked for, A does nothing.
    expect(powerButton({ step: 'asking', action: 'reboot' }, 'a').effect).toBeUndefined();
  });

  it('an expired token asks again with the safe answer selected, never renewing alone', () => {
    const v: PowerView = { step: 'confirm', action: 'poweroff', token: 't', yes: true };
    expect(powerExpired(v, 'other')).toBe(v); // an older timer
    const expired = powerExpired(v, 't');
    expect(expired).toEqual({ step: 'expired', action: 'poweroff', yes: false });
    expect(powerExpired({ step: 'list', index: 0 }, 't')).toEqual({ step: 'list', index: 0 });
    // A on "Ainda não" goes back; on "Tentar de novo" asks for a fresh token.
    expect(powerButton(expired, 'a').effect).toEqual({ kind: 'cancel' });
    expect(powerButton(powerButton(expired, 'right').view, 'a')).toEqual({
      view: { step: 'asking', action: 'poweroff' },
      effect: { kind: 'request', action: 'poweroff' },
    });
    expect(powerButton(expired, 'b').effect).toEqual({ kind: 'cancel' });
  });

  it('says what is happening', () => {
    expect(shutdownLine('poweroff', 'running')).toMatch(/guardando/);
    expect(shutdownLine('poweroff', 'accepted')).toBe(
      'BMO está desligando. Aguarde antes de desconectar a energia.',
    );
    expect(shutdownLine('reboot', 'accepted')).toMatch(/reiniciando/);
  });

  it('a voice request is kept only while the settings are open', () => {
    let s = bmoReducer(initialState, { type: 'app_mode', mode: 'settings' });
    s = bmoReducer(s, { type: 'power_confirm', action: 'poweroff' });
    expect(s.powerConfirm?.action).toBe('poweroff');
    s = bmoReducer(s, { type: 'app_mode', mode: 'companion' });
    expect(s.powerConfirm).toBeNull();
  });
});

describe('volume', () => {
  const status = (percent: number): VolumeStatus => ({
    percent,
    muted: percent === 0,
    step: 10,
    adapter: 'simulated',
  });

  it('◀ ▶ (and ▼ ▲) move in steps of ten, between 0 and 100', () => {
    expect(volumeButton('right', status(80))).toEqual({ kind: 'set', percent: 90 });
    expect(volumeButton('up', status(80))).toEqual({ kind: 'set', percent: 90 });
    expect(volumeButton('left', status(80))).toEqual({ kind: 'set', percent: 70 });
    expect(volumeButton('down', status(10))).toEqual({ kind: 'set', percent: 0 });
    expect(volumeButton('right', status(100))).toBeNull();
    expect(volumeButton('left', status(0))).toBeNull();
    // a volume set elsewhere (e.g. 43%) snaps to the steps
    expect(nextVolume(43, 'right')).toBe(50);
    expect(nextVolume(47, 'left')).toBe(40);
  });

  it('A plays a test sound, B goes back; nothing moves before the status arrives', () => {
    expect(volumeButton('a', status(50))).toEqual({ kind: 'test' });
    expect(volumeButton('b', null)).toEqual({ kind: 'back' });
    expect(volumeButton('right', null)).toBeNull();
  });

  it('shows ten blocks and says when there is no sound', () => {
    expect(volumeBar(80)).toBe('■■■■■■■■□□');
    expect(volumeBar(0)).toBe('□□□□□□□□□□');
    expect(volumeLabel(status(60))).toBe('60%');
    expect(volumeLabel(status(0))).toBe('Sem som');
    expect(volumeLabel(null)).toBe('…');
  });
});
