import type { ButtonName, VideoItem } from '../../protocol/events';
import {
  keyboardButton,
  newKeyboard,
  tapKey,
  type KeyboardOptions,
  type KeyboardState,
} from '../settings/keyboard';

/**
 * The video mode's menu (docs/video-mode.md), shown while no video list is open (◀ on the
 * face, or B on the player): search by typing on BMO's keyboard, then pick one of the
 * results. Only the model here (the view is VideoMenu.tsx): every screen keeps the typed
 * text, so going back from the results or the player finds it still there.
 */

export const QUERY_MAX = 100;
const KEYBOARD: KeyboardOptions = { secret: false, maxLength: QUERY_MAX };

export type MenuItemId = 'search';
export const MENU: readonly { id: MenuItemId; label: string }[] = [
  { id: 'search', label: 'Buscar vídeo' },
];

export type MenuView =
  | { screen: 'menu'; index: number; keyboard: KeyboardState }
  | { screen: 'keyboard'; keyboard: KeyboardState }
  /** `id`: this search; a late answer to an older one is ignored. */
  | { screen: 'searching'; keyboard: KeyboardState; query: string; id: number }
  | {
      screen: 'results';
      keyboard: KeyboardState;
      query: string;
      items: VideoItem[];
      index: number;
    }
  | { screen: 'error'; keyboard: KeyboardState; query: string; code: string };

export type MenuEffect =
  | { kind: 'none' }
  | { kind: 'leave' }
  | { kind: 'talk' }
  | { kind: 'search'; query: string; id: number }
  | { kind: 'play'; index: number };

export interface MenuStep {
  view: MenuView;
  effect: MenuEffect;
}

/** What a failed search says (the backend's codes, app/api/video.py). */
export const SEARCH_ERRORS: Record<string, string> = {
  not_found: 'Não achei nenhum vídeo com isso.',
  no_network: 'Sem internet: os vídeos precisam dela.',
  quota_exceeded: 'Acabaram as buscas de hoje no YouTube. Tenta de novo mais tarde.',
  key_rejected: 'O YouTube recusou a chave do BMO.',
  not_configured: 'Falta a chave do YouTube no BMO.',
  unavailable: 'O YouTube não respondeu. Tenta de novo.',
  not_available: 'Esse vídeo não abriu. Tenta outro.',
};

export function searchError(code: string): string {
  return SEARCH_ERRORS[code] ?? 'Não deu para buscar agora.';
}

const NONE: MenuEffect = { kind: 'none' };
let searches = 0;

export function newMenu(): MenuView {
  return { screen: 'menu', index: 0, keyboard: newKeyboard() };
}

function stay(view: MenuView): MenuStep {
  return { view, effect: NONE };
}

function wrap(index: number, step: number, length: number): number {
  return (index + step + length) % length;
}

function search(keyboard: KeyboardState, query: string): MenuStep {
  const id = ++searches;
  return {
    view: { screen: 'searching', keyboard, query, id },
    effect: { kind: 'search', query, id },
  };
}

function open(view: Extract<MenuView, { screen: 'menu' }>, index: number): MenuStep {
  const item = MENU[index];
  if (!item) return stay(view);
  return stay({ screen: 'keyboard', keyboard: view.keyboard }); // 'search'
}

function typed(view: Extract<MenuView, { screen: 'keyboard' }>, keyboard: KeyboardState) {
  return { ...view, keyboard };
}

function keyboardResult(
  view: Extract<MenuView, { screen: 'keyboard' }>,
  result: ReturnType<typeof keyboardButton>,
): MenuStep {
  if (result.done === 'cancel') return stay({ screen: 'menu', index: 0, keyboard: result.state });
  if (result.done === 'confirm') {
    const query = result.state.text.split(/\s+/).filter(Boolean).join(' ');
    return query ? search(result.state, query) : stay(typed(view, result.state));
  }
  return stay(typed(view, result.state));
}

/** One physical button. △ (SELECT) talks to BMO, except on the keyboard, where it deletes. */
export function menuButton(view: MenuView, button: ButtonName): MenuStep {
  switch (view.screen) {
    case 'menu':
      if (button === 'up' || button === 'down')
        return stay({ ...view, index: wrap(view.index, button === 'up' ? -1 : 1, MENU.length) });
      if (button === 'a') return open(view, view.index);
      if (button === 'b') return { view, effect: { kind: 'leave' } };
      if (button === 'select') return { view, effect: { kind: 'talk' } };
      return stay(view);
    case 'keyboard':
      return keyboardResult(view, keyboardButton(view.keyboard, button, KEYBOARD));
    case 'searching':
      // B gives up waiting (the answer, when it comes, is ignored).
      if (button === 'b') return stay({ screen: 'keyboard', keyboard: view.keyboard });
      return stay(view);
    case 'results':
      if (button === 'up' || button === 'down')
        return stay({
          ...view,
          index: wrap(view.index, button === 'up' ? -1 : 1, view.items.length),
        });
      if (button === 'a') return { view, effect: { kind: 'play', index: view.index } };
      if (button === 'b') return stay({ screen: 'keyboard', keyboard: view.keyboard });
      if (button === 'select') return { view, effect: { kind: 'talk' } };
      return stay(view);
    case 'error':
      if (button === 'a') return search(view.keyboard, view.query); // try again
      if (button === 'b') return stay({ screen: 'keyboard', keyboard: view.keyboard });
      if (button === 'select') return { view, effect: { kind: 'talk' } };
      return stay(view);
  }
}

/** A tap on the touchscreen: an item of the menu, a key, or a result. */
export type MenuTap =
  | { kind: 'item'; index: number }
  | { kind: 'key'; row: number; col: number }
  | { kind: 'result'; index: number };

export function menuTap(view: MenuView, tap: MenuTap): MenuStep {
  if (view.screen === 'menu' && tap.kind === 'item') return open(view, tap.index);
  if (view.screen === 'keyboard' && tap.kind === 'key')
    return keyboardResult(view, tapKey(view.keyboard, tap.row, tap.col, KEYBOARD));
  if (view.screen === 'results' && tap.kind === 'result' && view.items[tap.index])
    return { view: { ...view, index: tap.index }, effect: { kind: 'play', index: tap.index } };
  return stay(view);
}

/** The backend answered search `id`: its results, or why it failed. */
export function searchAnswered(
  view: MenuView,
  id: number,
  answer: { items: VideoItem[] } | { code: string },
): MenuView {
  if (view.screen !== 'searching' || view.id !== id) return view; // given up, or an older one
  const { keyboard, query } = view;
  if ('code' in answer) return { screen: 'error', keyboard, query, code: answer.code };
  if (answer.items.length === 0) return { screen: 'error', keyboard, query, code: 'not_found' };
  return { screen: 'results', keyboard, query, items: answer.items, index: 0 };
}

/** Playing the picked video failed (the backend said no): say so, the results stay. */
export function playFailed(view: MenuView, code: string): MenuView {
  if (view.screen !== 'results') return view;
  return { screen: 'error', keyboard: view.keyboard, query: view.query, code };
}
