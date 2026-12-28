import type { ButtonName, VideoItem } from '../../protocol/events';
import {
  keyboardButton,
  newKeyboard,
  tapKey,
  type KeyboardOptions,
  type KeyboardResult,
  type KeyboardState,
} from '../settings/keyboard';

/**
 * The video mode's menu (docs/video-mode.md), shown while no video list is open (◀ on the
 * face, or B on the player): a search typed on BMO's keyboard and, once her YouTube account
 * is connected, her playlists, likes and channels. Only the model here (the view is
 * VideoMenu.tsx). The screens form a stack: B goes back one, and the typed text stays
 * however far she goes.
 */

export const QUERY_MAX = 100;
const KEYBOARD: KeyboardOptions = { secret: false, maxLength: QUERY_MAX };

/** Her account as the backend tells it (app/video/account.py: never a token). */
export interface AccountView {
  configured: boolean;
  connected: boolean;
  status: 'idle' | 'waiting' | 'connected' | 'denied' | 'expired' | 'failed';
  lost: boolean;
  login: { code: string; url: string; seconds: number } | null;
}

export interface PlaylistItem {
  id: string;
  title: string;
  count: number;
}

export interface ChannelItem {
  id: string;
  title: string;
}

export type MenuItemId = 'search' | 'playlists' | 'likes' | 'channels' | 'connect' | 'disconnect';

/** What the menu offers: the search always, her lists once she is connected. */
export function menuItems(account: AccountView | null): { id: MenuItemId; label: string }[] {
  const items: { id: MenuItemId; label: string }[] = [{ id: 'search', label: 'Buscar vídeo' }];
  if (account?.connected) {
    items.push(
      { id: 'playlists', label: 'Minhas playlists' },
      { id: 'likes', label: 'Vídeos curtidos' },
      { id: 'channels', label: 'Inscrições' },
      { id: 'disconnect', label: 'Desconectar o YouTube' },
    );
  } else if (account?.configured) {
    items.push({ id: 'connect', label: 'Conectar o YouTube' });
  }
  return items;
}

/** What the menu asks the backend for (app/api/video.py). */
export type MenuRequest =
  | { kind: 'search'; query: string }
  | { kind: 'playlists' }
  | { kind: 'channels' }
  | { kind: 'list'; list: 'likes' | 'playlist' | 'channel'; id?: string; title: string };

export type MenuAnswer =
  | { kind: 'videos'; list: number; items: VideoItem[] }
  | { kind: 'playlists'; items: PlaylistItem[] }
  | { kind: 'channels'; items: ChannelItem[] }
  | { kind: 'error'; code: string };

export type Screen =
  | { kind: 'menu'; index: number }
  | { kind: 'keyboard' }
  /** `id`: this request; a late answer to an older one, or one given up, is ignored. */
  | { kind: 'loading'; title: string; id: number; request: MenuRequest }
  /** `list`: the backend's number for it; playing names it, so only this list can play. */
  | { kind: 'videos'; title: string; list: number; items: VideoItem[]; index: number }
  | { kind: 'playlists'; items: PlaylistItem[]; index: number }
  | { kind: 'channels'; items: ChannelItem[]; index: number }
  | { kind: 'login' }
  | { kind: 'disconnect' }
  /** `request`: what A tries again (null: A just goes back). */
  | { kind: 'error'; title: string; code: string; request: MenuRequest | null };

export interface MenuState {
  stack: Screen[];
  keyboard: KeyboardState;
}

export type MenuEffect =
  | { kind: 'none' }
  | { kind: 'leave' }
  | { kind: 'talk' }
  | { kind: 'request'; request: MenuRequest; id: number }
  | { kind: 'play'; list: number; index: number }
  | { kind: 'login' }
  | { kind: 'cancel_login' }
  | { kind: 'disconnect' };

export interface MenuStep {
  state: MenuState;
  effect: MenuEffect;
}

/** What a failure says (the backend's codes, app/api/video.py, and the menu's own). */
export const MENU_ERRORS: Record<string, string> = {
  not_found: 'Não achei nenhum vídeo aqui.',
  no_network: 'Sem internet: os vídeos precisam dela.',
  quota_exceeded: 'Acabaram as consultas de hoje ao YouTube. Tenta de novo mais tarde.',
  key_rejected: 'O YouTube recusou a chave do BMO.',
  not_configured: 'Falta configurar o YouTube no BMO.',
  client_rejected: 'O Google recusou o cliente de login do BMO.',
  not_connected: 'A conta do YouTube não está conectada. Conecte de novo no menu.',
  unavailable: 'O YouTube não respondeu. Tenta de novo.',
  not_available: 'Esse vídeo não abriu. Tenta outro.',
  no_playlists: 'Nenhuma playlist na sua conta.',
  no_channels: 'Você não segue nenhum canal.',
};

export function menuError(code: string): string {
  return MENU_ERRORS[code] ?? 'Não deu certo agora.';
}

const NONE: MenuEffect = { kind: 'none' };
let requests = 0;

export function newMenu(): MenuState {
  return { stack: [{ kind: 'menu', index: 0 }], keyboard: newKeyboard() };
}

export function top(state: MenuState): Screen {
  return state.stack[state.stack.length - 1] ?? { kind: 'menu', index: 0 };
}

function step(state: MenuState, effect: MenuEffect = NONE): MenuStep {
  return { state, effect };
}

function push(state: MenuState, screen: Screen, effect?: MenuEffect): MenuStep {
  return step({ ...state, stack: [...state.stack, screen] }, effect);
}

function replaceTop(state: MenuState, screen: Screen, effect?: MenuEffect): MenuStep {
  return step({ ...state, stack: [...state.stack.slice(0, -1), screen] }, effect);
}

function pop(state: MenuState, effect?: MenuEffect): MenuStep {
  if (state.stack.length <= 1) return step(state, { kind: 'leave' });
  return step({ ...state, stack: state.stack.slice(0, -1) }, effect);
}

function titleOf(request: MenuRequest): string {
  switch (request.kind) {
    case 'search':
      return `“${request.query}”`;
    case 'playlists':
      return 'Minhas playlists';
    case 'channels':
      return 'Inscrições';
    case 'list':
      return request.title;
  }
}

function loading(request: MenuRequest): { screen: Screen; effect: MenuEffect } {
  const id = ++requests;
  return {
    screen: { kind: 'loading', title: titleOf(request), id, request },
    effect: { kind: 'request', request, id },
  };
}

function ask(state: MenuState, request: MenuRequest, how: 'push' | 'replace'): MenuStep {
  const { screen, effect } = loading(request);
  return how === 'push' ? push(state, screen, effect) : replaceTop(state, screen, effect);
}

function clamp(index: number, length: number): number {
  return Math.max(0, Math.min(index, length - 1));
}

function wrap(index: number, delta: number, length: number): number {
  return length === 0 ? 0 : (clamp(index, length) + delta + length) % length;
}

function openItem(state: MenuState, account: AccountView | null, index: number): MenuStep {
  const item = menuItems(account)[index];
  switch (item?.id) {
    case 'search':
      return push(state, { kind: 'keyboard' });
    case 'playlists':
      return ask(state, { kind: 'playlists' }, 'push');
    case 'likes':
      return ask(state, { kind: 'list', list: 'likes', title: 'Vídeos curtidos' }, 'push');
    case 'channels':
      return ask(state, { kind: 'channels' }, 'push');
    case 'connect':
      return push(state, { kind: 'login' }, { kind: 'login' });
    case 'disconnect':
      return push(state, { kind: 'disconnect' });
    default:
      return step(state);
  }
}

/** A row picked in a list (A or a tap): play, or open what it holds. */
function pick(state: MenuState, index: number): MenuStep {
  const screen = top(state);
  if (screen.kind === 'videos' && screen.items[index]) {
    return replaceTop(state, { ...screen, index }, { kind: 'play', list: screen.list, index });
  }
  if (screen.kind === 'playlists' && screen.items[index]) {
    const p = screen.items[index];
    const kept = replaceTop(state, { ...screen, index }).state;
    return ask(kept, { kind: 'list', list: 'playlist', id: p.id, title: p.title }, 'push');
  }
  if (screen.kind === 'channels' && screen.items[index]) {
    const c = screen.items[index];
    const kept = replaceTop(state, { ...screen, index }).state;
    return ask(kept, { kind: 'list', list: 'channel', id: c.id, title: c.title }, 'push');
  }
  return step(state);
}

function typed(state: MenuState, result: KeyboardResult): MenuStep {
  const next = { ...state, keyboard: result.state };
  if (result.done === 'cancel') return pop(next);
  if (result.done === 'confirm') {
    const query = result.state.text.split(/\s+/).filter(Boolean).join(' ');
    return query ? ask(next, { kind: 'search', query }, 'push') : step(next);
  }
  return step(next);
}

function rows(screen: Screen, account: AccountView | null): number {
  if (screen.kind === 'menu') return menuItems(account).length;
  if (screen.kind === 'videos' || screen.kind === 'playlists' || screen.kind === 'channels')
    return screen.items.length;
  return 0;
}

/** One physical button. The triangle (SELECT) talks to BMO, except on the keyboard, where it deletes. */
export function menuButton(
  state: MenuState,
  account: AccountView | null,
  button: ButtonName,
): MenuStep {
  const screen = top(state);
  switch (screen.kind) {
    case 'keyboard':
      return typed(state, keyboardButton(state.keyboard, button, KEYBOARD));
    case 'loading':
      return button === 'b' ? pop(state) : step(state); // B gives up waiting
    case 'login':
      if (button === 'b') return pop(state, { kind: 'cancel_login' });
      if (button === 'a' && account && ['denied', 'expired', 'failed'].includes(account.status))
        return step(state, { kind: 'login' }); // a new code
      return step(state);
    case 'disconnect':
      if (button === 'a') return atMenu(pop(state).state, 0, { kind: 'disconnect' });
      return button === 'b' ? pop(state) : step(state);
    case 'error':
      if (button === 'a')
        return screen.request ? ask(state, screen.request, 'replace') : pop(state);
      if (button === 'b') return pop(state);
      return button === 'select' ? step(state, { kind: 'talk' }) : step(state);
    case 'menu':
    case 'videos':
    case 'playlists':
    case 'channels': {
      const length = rows(screen, account);
      if (button === 'up' || button === 'down') {
        const index = wrap(screen.index, button === 'up' ? -1 : 1, length);
        return replaceTop(state, { ...screen, index });
      }
      if (button === 'a') {
        const index = clamp(screen.index, length);
        return screen.kind === 'menu' ? openItem(state, account, index) : pick(state, index);
      }
      if (button === 'b') return pop(state);
      return button === 'select' ? step(state, { kind: 'talk' }) : step(state);
    }
  }
}

/** A tap on the touchscreen: a row (of the menu or a list) or a key. */
export type MenuTap = { kind: 'row'; index: number } | { kind: 'key'; row: number; col: number };

export function menuTap(state: MenuState, account: AccountView | null, tap: MenuTap): MenuStep {
  const screen = top(state);
  if (tap.kind === 'key')
    return screen.kind === 'keyboard'
      ? typed(state, tapKey(state.keyboard, tap.row, tap.col, KEYBOARD))
      : step(state);
  if (screen.kind === 'menu') {
    if (tap.index >= menuItems(account).length) return step(state);
    return openItem(replaceTop(state, { ...screen, index: tap.index }).state, account, tap.index);
  }
  return pick(state, tap.index);
}

/** The backend answered request `id`. */
export function answered(state: MenuState, id: number, answer: MenuAnswer): MenuState {
  const screen = top(state);
  if (screen.kind !== 'loading' || screen.id !== id) return state; // given up, or older
  const { title, request } = screen;
  const fail = (code: string) => replaceTop(state, { kind: 'error', title, code, request }).state;
  switch (answer.kind) {
    case 'error':
      return fail(answer.code);
    case 'videos':
      if (answer.items.length === 0) return fail('not_found');
      return replaceTop(state, {
        kind: 'videos',
        title,
        list: answer.list,
        items: answer.items,
        index: 0,
      }).state;
    case 'playlists':
      if (answer.items.length === 0) return fail('no_playlists');
      return replaceTop(state, { kind: 'playlists', items: answer.items, index: 0 }).state;
    case 'channels':
      if (answer.items.length === 0) return fail('no_channels');
      return replaceTop(state, { kind: 'channels', items: answer.items, index: 0 }).state;
  }
}

/** Playing the picked video failed (the backend said no): say so over the list. */
export function playFailed(state: MenuState, code: string): MenuState {
  const screen = top(state);
  if (screen.kind !== 'videos') return state;
  return push(state, { kind: 'error', title: screen.title, code, request: null }).state;
}

/** Starting the login failed (no code from Google): say so instead of the login screen. */
export function loginFailed(state: MenuState, code: string): MenuState {
  if (top(state).kind !== 'login') return state;
  return replaceTop(state, { kind: 'error', title: 'Conectar o YouTube', code, request: null })
    .state;
}

/** She allowed it on her phone: back to the menu, on her playlists (its second row). */
export function loginDone(state: MenuState): MenuState {
  return top(state).kind === 'login' ? atMenu(pop(state).state, 1).state : state;
}

/** The menu (under what was on top) on row `index`: the rows change with the account. */
function atMenu(state: MenuState, index: number, effect?: MenuEffect): MenuStep {
  const screen = top(state);
  return screen.kind === 'menu'
    ? replaceTop(state, { ...screen, index }, effect)
    : step(state, effect);
}

/** The rows a list shows around the selected one (a list may hold 50; the screen ~6). */
export function visibleRows(length: number, index: number, size = 6): [number, number] {
  if (length <= size) return [0, length];
  const start = Math.max(0, Math.min(index - 2, length - size));
  return [start, start + size];
}
