import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ButtonName, VideoItem } from '../../protocol/events';
import { keysFor, newKeyboard, tapKey } from '../settings/keyboard';
import { VideoMenu, videoMenuApi, type VideoMenuApi } from './VideoMenu';
import {
  answered,
  loginDone,
  loginFailed,
  menuButton,
  menuError,
  menuItems,
  menuTap,
  newMenu,
  playFailed,
  QUERY_MAX,
  MENU_ERRORS,
  top,
  visibleRows,
  type AccountView,
  type MenuEffect,
  type MenuState,
  type MenuStep,
} from './videoMenu';
import { VideoScreen } from './VideoScreen';

const ITEMS: VideoItem[] = [
  { id: 'aaaaaaaaaaa', title: 'Queen – Bohemian Rhapsody', channel: 'Queen Official' },
  { id: 'bbbbbbbbbbb', title: 'Live Aid 1985', channel: '' },
];
const PLAYLISTS = [
  { id: 'PL1', title: 'Pra dançar', count: 12 },
  { id: 'PL2', title: 'Uma só', count: 1 },
];
const CHANNELS = [{ id: 'UCaaaaaaaaaaaaaaaaaaaaaa', title: 'Canal Bom' }];

const NONE: AccountView = {
  configured: false,
  connected: false,
  status: 'idle',
  lost: false,
  login: null,
};
const READY: AccountView = { ...NONE, configured: true };
const CONNECTED: AccountView = { ...READY, connected: true, status: 'connected' };
const WAITING: AccountView = {
  ...READY,
  status: 'waiting',
  login: { code: 'ABCD-EFGH', url: 'https://www.google.com/device', seconds: 1799 },
};

/** Presses in a row; the effects that were not `none`. */
function press(state: MenuState, account: AccountView | null, ...buttons: ButtonName[]) {
  const effects: MenuEffect[] = [];
  for (const b of buttons) {
    const step = menuButton(state, account, b);
    state = step.state;
    if (step.effect.kind !== 'none') effects.push(step.effect);
  }
  return { state, effects };
}

function idOf(step: MenuStep): number {
  if (step.effect.kind !== 'request') throw new Error(`no request: ${step.effect.kind}`);
  return step.effect.id;
}

/** Types `text` by tapping its keys (lower case, digits, space). */
function typeByTaps(state: MenuState, text: string): MenuState {
  const rows = keysFor('lower', false);
  for (const ch of text) {
    const r = rows.findIndex((row) =>
      row.some((k) => (ch === ' ' ? k.kind === 'space' : k.kind === 'char' && k.ch === ch)),
    );
    const c = rows[r]!.findIndex((k) =>
      ch === ' ' ? k.kind === 'space' : k.kind === 'char' && k.ch === ch,
    );
    state = menuTap(state, null, { kind: 'key', row: r, col: c }).state;
  }
  return state;
}

function confirmByTap(state: MenuState): MenuStep {
  const rows = keysFor('lower', false);
  const r = rows.length - 1;
  const c = rows[r]!.findIndex((k) => k.kind === 'confirm');
  return menuTap(state, null, { kind: 'key', row: r, col: c });
}

function keyboard(text = ''): MenuState {
  const menu = newMenu();
  return { stack: [...menu.stack, { kind: 'keyboard' }], keyboard: { ...newKeyboard(), text } };
}

/** The results of a search for `text`. */
function results(text = 'queen', items = ITEMS, list = 7): MenuState {
  const s = confirmByTap(keyboard(text));
  return answered(s.state, idOf(s), { kind: 'videos', list, items });
}

/** Her menu, connected, on row `index` (A opens it). */
function open(index: number): MenuStep {
  const menu = { ...newMenu(), stack: [{ kind: 'menu' as const, index }] };
  return menuButton(menu, CONNECTED, 'a');
}

describe('the video menu', () => {
  it('offers the search, and her lists only once she is connected', () => {
    const ids = (a: AccountView | null) => menuItems(a).map((i) => i.id);
    expect(ids(null)).toEqual(['search']);
    expect(ids(NONE)).toEqual(['search']); // no login client in the .env
    expect(ids(READY)).toEqual(['search', 'connect']);
    expect(ids(CONNECTED)).toEqual(['search', 'playlists', 'likes', 'channels', 'disconnect']);
  });

  it('opens the keyboard from the menu; B goes back to the face, the triangle talks', () => {
    expect(top(press(newMenu(), null, 'a').state).kind).toBe('keyboard');
    expect(press(newMenu(), null, 'b').effects).toEqual([{ kind: 'leave' }]);
    expect(press(newMenu(), null, 'select').effects).toEqual([{ kind: 'talk' }]);
    expect(top(menuTap(newMenu(), null, { kind: 'row', index: 0 }).state).kind).toBe('keyboard');
    expect(menuTap(newMenu(), null, { kind: 'row', index: 3 }).state).toEqual(newMenu());
  });

  it('types with the buttons, the triangle deletes, and OK searches the tidied text', () => {
    // From "1" (row 1 col 0 is "q"): A types q, ▶ moves to w, A types w.
    const { state } = press(keyboard(), null, 'a', 'right', 'a', 'select', 'a');
    expect(state.keyboard.text).toBe('qw');
    const step = confirmByTap(typeByTaps(keyboard(), '  queen   live '));
    expect(top(step.state)).toMatchObject({ kind: 'loading', title: '“queen live”' });
    expect(step.effect).toMatchObject({
      kind: 'request',
      request: { kind: 'search', query: 'queen live' },
    });
  });

  it('OK with nothing typed does nothing; the text has a limit', () => {
    const step = confirmByTap(keyboard('   '));
    expect(top(step.state).kind).toBe('keyboard');
    expect(step.effect.kind).toBe('none');
    const full = keyboard('x'.repeat(QUERY_MAX));
    expect(menuTap(full, null, { kind: 'key', row: 1, col: 0 }).state.keyboard.text).toHaveLength(
      QUERY_MAX,
    );
  });

  it('B on the keyboard goes back to the menu and keeps the text', () => {
    const { state } = press(keyboard('queen'), null, 'b');
    expect(top(state).kind).toBe('menu');
    expect(state.keyboard.text).toBe('queen');
    expect(press(state, null, 'a').state.keyboard.text).toBe('queen');
  });

  it('shows the results; up/down choose, A or a tap plays that list, B goes back to the text', () => {
    const state = results();
    expect(top(state)).toMatchObject({ kind: 'videos', title: '“queen”', list: 7, index: 0 });
    expect(press(state, null, 'down', 'a').effects).toEqual([{ kind: 'play', list: 7, index: 1 }]);
    expect(top(press(state, null, 'up').state)).toMatchObject({ index: 1 }); // wraps
    expect(menuTap(state, null, { kind: 'row', index: 1 }).effect).toEqual({
      kind: 'play',
      list: 7,
      index: 1,
    });
    expect(menuTap(state, null, { kind: 'row', index: 9 }).effect.kind).toBe('none');
    expect(press(state, null, 'select').effects).toEqual([{ kind: 'talk' }]);
    const back = press(state, null, 'b').state;
    expect(top(back).kind).toBe('keyboard');
    expect(back.keyboard.text).toBe('queen');
  });

  it('an answer to a request given up, or an older one, is ignored', () => {
    const first = confirmByTap(keyboard('queen'));
    const gaveUp = press(first.state, null, 'b').state;
    expect(top(gaveUp).kind).toBe('keyboard');
    const late = { kind: 'videos', list: 1, items: ITEMS } as const;
    expect(answered(gaveUp, idOf(first), late)).toBe(gaveUp);
    const second = confirmByTap(gaveUp);
    expect(answered(second.state, idOf(first), late)).toBe(second.state);
  });

  it('says why a request failed; A tries again, B goes back', () => {
    const s = confirmByTap(keyboard('queen'));
    const none = answered(s.state, idOf(s), { kind: 'videos', list: 1, items: [] });
    expect(top(none)).toMatchObject({ kind: 'error', code: 'not_found' });
    const failed = answered(s.state, idOf(s), { kind: 'error', code: 'quota_exceeded' });
    expect(top(failed)).toMatchObject({ kind: 'error', code: 'quota_exceeded' });
    expect(menuError('quota_exceeded')).toBe(MENU_ERRORS.quota_exceeded);
    expect(menuError('weird')).toBe('Não deu certo agora.');
    const retry = menuButton(failed, null, 'a');
    expect(retry.effect).toMatchObject({ request: { kind: 'search', query: 'queen' } });
    expect(idOf(retry)).not.toBe(idOf(s));
    expect(top(retry.state).kind).toBe('loading');
    expect(top(press(failed, null, 'b').state).kind).toBe('keyboard');
  });

  it('a video the backend could not open says so; A or B goes back to the list', () => {
    const failed = playFailed(results(), 'not_available');
    expect(top(failed)).toMatchObject({ kind: 'error', code: 'not_available', request: null });
    expect(top(press(failed, null, 'a').state).kind).toBe('videos');
    expect(top(press(failed, null, 'b').state).kind).toBe('videos');
    expect(playFailed(newMenu(), 'not_available')).toEqual(newMenu());
  });

  it('a tap on a key presses that key', () => {
    const state = tapKey(newKeyboard(), 1, 2, { secret: false, maxLength: 10 });
    expect(state.state).toMatchObject({ text: 'e', row: 1, col: 2 });
  });
});

describe('her account in the menu', () => {
  it('opens her playlists, then the videos of one; B goes back the same way', () => {
    const loading = open(1);
    expect(loading.effect).toMatchObject({ request: { kind: 'playlists' } });
    const lists = answered(loading.state, idOf(loading), { kind: 'playlists', items: PLAYLISTS });
    expect(top(lists)).toMatchObject({ kind: 'playlists', index: 0 });
    const picked = menuButton(lists, CONNECTED, 'down');
    const opening = menuButton(picked.state, CONNECTED, 'a');
    expect(opening.effect).toMatchObject({
      request: { kind: 'list', list: 'playlist', id: 'PL2', title: 'Uma só' },
    });
    const videos = answered(opening.state, idOf(opening), {
      kind: 'videos',
      list: 3,
      items: ITEMS,
    });
    expect(top(videos)).toMatchObject({ kind: 'videos', title: 'Uma só', list: 3 });
    expect(press(videos, CONNECTED, 'a').effects).toEqual([{ kind: 'play', list: 3, index: 0 }]);
    const back = press(videos, CONNECTED, 'b').state;
    expect(top(back)).toMatchObject({ kind: 'playlists', index: 1 }); // where she was
    expect(top(press(back, CONNECTED, 'b').state)).toMatchObject({ kind: 'menu', index: 1 });
  });

  it('opens her likes and the channels she follows (a tap works too)', () => {
    expect(open(2).effect).toMatchObject({
      request: { kind: 'list', list: 'likes', title: 'Vídeos curtidos' },
    });
    const loading = open(3);
    expect(loading.effect).toMatchObject({ request: { kind: 'channels' } });
    const channels = answered(loading.state, idOf(loading), {
      kind: 'channels',
      items: CHANNELS,
    });
    const tapped = menuTap(channels, CONNECTED, { kind: 'row', index: 0 });
    expect(tapped.effect).toMatchObject({
      request: { kind: 'list', list: 'channel', id: CHANNELS[0]!.id, title: 'Canal Bom' },
    });
    const viaTap = menuTap(newMenu(), CONNECTED, { kind: 'row', index: 2 });
    expect(viaTap.effect).toMatchObject({ request: { list: 'likes' } });
  });

  it('an empty list says so', () => {
    const p = open(1);
    expect(top(answered(p.state, idOf(p), { kind: 'playlists', items: [] }))).toMatchObject({
      code: 'no_playlists',
    });
    const c = open(3);
    expect(top(answered(c.state, idOf(c), { kind: 'channels', items: [] }))).toMatchObject({
      code: 'no_channels',
    });
    expect(menuError('not_connected')).toBe(MENU_ERRORS.not_connected);
  });

  it('B while a list loads gives up waiting', () => {
    const loading = open(1);
    const back = press(loading.state, CONNECTED, 'b').state;
    expect(top(back)).toEqual({ kind: 'menu', index: 1 });
    expect(press(loading.state, CONNECTED, 'a', 'select').effects).toEqual([]);
  });

  it('connects: the login screen asks for a code, B cancels, A asks for a new one', () => {
    const menu = { ...newMenu(), stack: [{ kind: 'menu' as const, index: 1 }] };
    const login = menuButton(menu, READY, 'a');
    expect(top(login.state).kind).toBe('login');
    expect(login.effect).toEqual({ kind: 'login' });
    expect(press(login.state, WAITING, 'a', 'select', 'down').effects).toEqual([]);
    const denied = { ...READY, status: 'denied' as const };
    expect(press(login.state, denied, 'a').effects).toEqual([{ kind: 'login' }]);
    const expired = { ...READY, status: 'expired' as const };
    expect(press(login.state, expired, 'a').effects).toEqual([{ kind: 'login' }]);
    const cancel = press(login.state, WAITING, 'b');
    expect(cancel.effects).toEqual([{ kind: 'cancel_login' }]);
    expect(top(cancel.state).kind).toBe('menu');
  });

  it('once she allows it, back to the menu on her playlists', () => {
    const login = menuButton({ ...newMenu() }, READY, 'down').state;
    const on = menuButton(login, READY, 'a').state;
    expect(top(loginDone(on))).toEqual({ kind: 'menu', index: 1 });
    expect(loginDone(newMenu())).toEqual(newMenu());
  });

  it('a login Google would not start says why; A or B goes back to the menu', () => {
    const on = menuButton(
      { stack: [{ kind: 'menu', index: 1 }], keyboard: newKeyboard() },
      READY,
      'a',
    );
    const failed = loginFailed(on.state, 'client_rejected');
    expect(top(failed)).toMatchObject({ kind: 'error', code: 'client_rejected', request: null });
    expect(top(press(failed, READY, 'a').state).kind).toBe('menu');
    expect(loginFailed(newMenu(), 'client_rejected')).toEqual(newMenu());
  });

  it('disconnecting asks first; A disconnects and goes back to the first row', () => {
    const ask = open(4);
    expect(top(ask.state).kind).toBe('disconnect');
    expect(ask.effect.kind).toBe('none');
    expect(top(press(ask.state, CONNECTED, 'b').state)).toEqual({ kind: 'menu', index: 4 });
    expect(press(ask.state, CONNECTED, 'down', 'select').effects).toEqual([]);
    const done = press(ask.state, CONNECTED, 'a');
    expect(done.effects).toEqual([{ kind: 'disconnect' }]);
    expect(top(done.state)).toEqual({ kind: 'menu', index: 0 });
  });

  it('a long list shows the rows around the selected one', () => {
    expect(visibleRows(3, 2)).toEqual([0, 3]);
    expect(visibleRows(50, 0)).toEqual([0, 6]);
    expect(visibleRows(50, 10)).toEqual([8, 14]);
    expect(visibleRows(50, 49)).toEqual([44, 50]);
  });
});

describe('the video menu, drawn', () => {
  const API: VideoMenuApi = {
    account: () => Promise.resolve(null),
    login: () => Promise.resolve(WAITING),
    cancelLogin: () => Promise.resolve(),
    disconnect: () => Promise.resolve(),
    request: () => Promise.resolve({ kind: 'error', code: 'unavailable' }),
    play: () => Promise.resolve(),
  };
  const render = (state: MenuState, account: AccountView | null = null, blocked = false) =>
    renderToStaticMarkup(
      createElement(VideoMenu, {
        state,
        setState: () => undefined,
        blocked,
        onLeave: () => undefined,
        onTalk: () => undefined,
        api: API,
        initialAccount: account,
      }),
    );

  it('draws the menu as her account allows', () => {
    expect(render(newMenu())).toContain('Buscar vídeo');
    expect(render(newMenu())).not.toContain('Conectar');
    expect(render(newMenu(), READY)).toContain('Conectar o YouTube');
    const mine = render(newMenu(), CONNECTED);
    expect(mine).toContain('Minhas playlists');
    expect(mine).toContain('Desconectar o YouTube');
    expect(render(newMenu(), { ...READY, lost: true })).toContain('expirou');
  });

  it('draws the keyboard, the lists and the errors, with rows that can be tapped', () => {
    const kb = render(keyboard('queen'));
    expect(kb).toContain('queen');
    expect(kb).toContain('role="button"');
    const html = render(results());
    expect(html).toContain('Queen – Bohemian Rhapsody');
    expect(html).toContain('Queen Official');
    const p = open(1);
    const lists = render(answered(p.state, idOf(p), { kind: 'playlists', items: PLAYLISTS }));
    expect(lists).toContain('12 vídeos');
    expect(lists).toContain('1 vídeo<');
    const s = confirmByTap(keyboard('queen'));
    expect(render(s.state)).toContain('Buscando “queen”…');
    const failed = answered(s.state, idOf(s), { kind: 'error', code: 'no_network' });
    expect(render(failed)).toContain(MENU_ERRORS.no_network);
    expect(render(open(4).state)).toContain('Desconectar o YouTube?');
  });

  it('a list of 50 draws 6 rows and where she is', () => {
    const many = Array.from({ length: 50 }, (_, i) => ({
      id: `v${String(i).padStart(10, '0')}`,
      title: `Vídeo ${i}`,
      channel: '',
    }));
    let state = results('muitos', many);
    state = press(state, null, ...Array<ButtonName>(10).fill('down')).state;
    const html = render(state);
    expect(html.match(/<li/g)).toHaveLength(6);
    expect(html).toContain('Vídeo 10');
    expect(html).not.toContain('Vídeo 20');
    expect(html).toContain('11/50');
  });

  it('draws the login: the QR code, the code and the time left', () => {
    const login = menuButton(newMenu(), READY, 'down').state;
    const on = menuButton(login, READY, 'a').state;
    const html = render(on, WAITING);
    expect(html).toContain('ABCD-EFGH');
    expect(html).toContain('google.com/device');
    expect(html).toContain('<svg');
    expect(html).toContain('29:59');
    expect(render(on, READY)).toContain('Pedindo um código');
    expect(render(on, { ...READY, status: 'denied' })).toContain('não foi permitido');
  });

  it("hides while BMO's face is needed, like the video", () => {
    expect(render(newMenu(), null, true)).toContain('video-menu video-hidden');
  });

  it('the mode shows the menu without a list, the player with one', () => {
    const screen = (queue: { seq: number; items: VideoItem[]; index: number } | null) =>
      renderToStaticMarkup(
        createElement(VideoScreen, {
          queue,
          control: null,
          blocked: false,
          wakeListening: false,
          onLeave: () => undefined,
          onMenu: () => undefined,
          onTalk: () => undefined,
          report: () => undefined,
          menuApi: API,
        }),
      );
    expect(screen(null)).toContain('video-menu');
    expect(screen({ seq: 1, items: ITEMS, index: 0 })).toContain('video-strip');
  });
});

describe('the menu talks to the backend', () => {
  afterEach(() => vi.unstubAllGlobals());

  function backend(answer: unknown, status = 200) {
    const fetch = vi.fn<(url: string, init: RequestInit) => Promise<Response>>(() =>
      Promise.resolve(
        status === 204
          ? new Response(null, { status })
          : new Response(JSON.stringify(answer), { status }),
      ),
    );
    vi.stubGlobal('fetch', fetch);
    return (i = 0) => {
      const [url, init] = fetch.mock.calls[i]!;
      return { url, method: init.method, body: init.body ? JSON.parse(String(init.body)) : null };
    };
  }

  it('asks for each list at its route, only as the screen', async () => {
    let call = backend({ list: 4, items: ITEMS });
    expect(await videoMenuApi.request({ kind: 'search', query: 'queen' })).toEqual({
      kind: 'videos',
      list: 4,
      items: ITEMS,
    });
    expect(call()).toEqual({ url: '/api/video/search', method: 'POST', body: { query: 'queen' } });

    call = backend({ list: 5, items: ITEMS });
    await videoMenuApi.request({ kind: 'list', list: 'playlist', id: 'PL1', title: 'x' });
    expect(call()).toMatchObject({ url: '/api/video/list', body: { kind: 'playlist', id: 'PL1' } });
    call = backend({ list: 6, items: ITEMS });
    await videoMenuApi.request({ kind: 'list', list: 'likes', title: 'x' });
    expect(call().body).toEqual({ kind: 'likes' });

    call = backend({ items: PLAYLISTS });
    expect(await videoMenuApi.request({ kind: 'playlists' })).toEqual({
      kind: 'playlists',
      items: PLAYLISTS,
    });
    expect(call()).toMatchObject({ url: '/api/video/playlists', method: 'GET' });
    call = backend({ items: CHANNELS });
    await videoMenuApi.request({ kind: 'channels' });
    expect(call()).toMatchObject({ url: '/api/video/subscriptions', method: 'GET' });
  });

  it('plays a list by its number, and handles her login', async () => {
    let call = backend(null, 204);
    await videoMenuApi.play(5, 2);
    expect(call()).toEqual({ url: '/api/video/play', method: 'POST', body: { list: 5, index: 2 } });
    call = backend({ configured: true, account: WAITING });
    expect(await videoMenuApi.account()).toEqual(WAITING);
    call = backend(WAITING);
    expect(await videoMenuApi.login()).toEqual(WAITING);
    expect(call().url).toBe('/api/video/account/login');
    call = backend(null, 204);
    await videoMenuApi.disconnect();
    expect(call()).toMatchObject({ url: '/api/video/account/disconnect', method: 'POST' });
    call = backend(null, 204);
    await videoMenuApi.cancelLogin();
    expect(call().url).toBe('/api/video/account/cancel');
  });

  it('a strange answer is a failure, not a broken menu', async () => {
    backend({ list: 4, items: [{ id: 'x' }] });
    await expect(videoMenuApi.request({ kind: 'search', query: 'q' })).rejects.toThrow();
    backend({ detail: 'not_connected' }, 409);
    await expect(videoMenuApi.request({ kind: 'playlists' })).rejects.toMatchObject({
      code: 'not_connected',
    });
  });
});
