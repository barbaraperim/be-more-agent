import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import type { ButtonName, VideoItem } from '../../protocol/events';
import { keysFor, newKeyboard, tapKey } from '../settings/keyboard';
import { VideoMenu } from './VideoMenu';
import {
  menuButton,
  menuTap,
  newMenu,
  playFailed,
  QUERY_MAX,
  searchAnswered,
  searchError,
  SEARCH_ERRORS,
  type MenuEffect,
  type MenuView,
} from './videoMenu';
import { VideoScreen } from './VideoScreen';

const ITEMS: VideoItem[] = [
  { id: 'aaaaaaaaaaa', title: 'Queen – Bohemian Rhapsody', channel: 'Queen Official' },
  { id: 'bbbbbbbbbbb', title: 'Live Aid 1985', channel: '' },
];

/** Presses in a row; the effects that were not `none`. */
function press(view: MenuView, ...buttons: ButtonName[]) {
  const effects: MenuEffect[] = [];
  for (const b of buttons) {
    const step = menuButton(view, b);
    view = step.view;
    if (step.effect.kind !== 'none') effects.push(step.effect);
  }
  return { view, effects };
}

/** Types `text` by tapping its keys (lower case, digits, space). */
function typeByTaps(view: MenuView, text: string): MenuView {
  const rows = keysFor('lower', false);
  for (const ch of text) {
    const r = rows.findIndex((row) =>
      row.some((k) => (ch === ' ' ? k.kind === 'space' : k.kind === 'char' && k.ch === ch)),
    );
    const c = rows[r]!.findIndex((k) =>
      ch === ' ' ? k.kind === 'space' : k.kind === 'char' && k.ch === ch,
    );
    view = menuTap(view, { kind: 'key', row: r, col: c }).view;
  }
  return view;
}

function confirmByTap(view: MenuView) {
  const rows = keysFor('lower', false);
  const r = rows.length - 1;
  const c = rows[r]!.findIndex((k) => k.kind === 'confirm');
  return menuTap(view, { kind: 'key', row: r, col: c });
}

function keyboard(text = ''): MenuView {
  return { screen: 'keyboard', keyboard: { ...newKeyboard(), text } };
}

describe('the video menu', () => {
  it('opens the keyboard from the menu; B goes back to the face, △ talks', () => {
    const { view } = press(newMenu(), 'a');
    expect(view.screen).toBe('keyboard');
    expect(press(newMenu(), 'b').effects).toEqual([{ kind: 'leave' }]);
    expect(press(newMenu(), 'select').effects).toEqual([{ kind: 'talk' }]);
    expect(menuTap(newMenu(), { kind: 'item', index: 0 }).view.screen).toBe('keyboard');
  });

  it('types with the buttons, △ deletes, and OK searches the tidied text', () => {
    // From "1" (row 1 col 0 is "q"): A types q, ▶ moves to w, A types w.
    let { view } = press(keyboard(), 'a', 'right', 'a', 'select', 'a');
    expect(view.screen === 'keyboard' && view.keyboard.text).toBe('qw');
    view = typeByTaps(keyboard(), '  queen   live ');
    const step = confirmByTap(view);
    expect(step.view.screen).toBe('searching');
    expect(step.effect).toMatchObject({ kind: 'search', query: 'queen live' });
  });

  it('OK with nothing typed does nothing; the text has a limit', () => {
    const step = confirmByTap(keyboard('   '));
    expect(step.view.screen).toBe('keyboard');
    expect(step.effect.kind).toBe('none');
    const full = keyboard('x'.repeat(QUERY_MAX));
    const after = menuTap(full, { kind: 'key', row: 1, col: 0 }).view;
    expect(after.screen === 'keyboard' && after.keyboard.text.length).toBe(QUERY_MAX);
  });

  it('B on the keyboard goes back to the menu and keeps the text', () => {
    const { view } = press(keyboard('queen'), 'b');
    expect(view).toMatchObject({ screen: 'menu', keyboard: { text: 'queen' } });
    expect(press(view, 'a').view).toMatchObject({
      screen: 'keyboard',
      keyboard: { text: 'queen' },
    });
  });

  it('shows the results; ▲ ▼ choose, A or a tap plays, B goes back to the text', () => {
    const searching = confirmByTap(keyboard('queen'));
    const id = (searching.effect as { id: number }).id;
    let view = searchAnswered(searching.view, id, { items: ITEMS });
    expect(view).toMatchObject({ screen: 'results', query: 'queen', index: 0 });
    let out = press(view, 'down', 'a');
    expect(out.effects).toEqual([{ kind: 'play', index: 1 }]);
    out = press(view, 'up'); // wraps to the last one
    expect(out.view).toMatchObject({ index: 1 });
    const tapped = menuTap(view, { kind: 'result', index: 1 });
    expect(tapped.effect).toEqual({ kind: 'play', index: 1 });
    expect(press(view, 'select').effects).toEqual([{ kind: 'talk' }]);
    view = press(view, 'b').view;
    expect(view).toMatchObject({ screen: 'keyboard', keyboard: { text: 'queen' } });
  });

  it('an answer to a search given up, or an older one, is ignored', () => {
    const first = confirmByTap(keyboard('queen'));
    const firstId = (first.effect as { id: number }).id;
    const gaveUp = press(first.view, 'b').view;
    expect(gaveUp.screen).toBe('keyboard');
    expect(searchAnswered(gaveUp, firstId, { items: ITEMS })).toBe(gaveUp);
    const second = confirmByTap(gaveUp);
    expect(searchAnswered(second.view, firstId, { items: ITEMS })).toBe(second.view);
  });

  it('says why a search failed; A tries again, B goes back to the text', () => {
    const s = confirmByTap(keyboard('queen'));
    const id = (s.effect as { id: number }).id;
    expect(searchAnswered(s.view, id, { items: [] })).toMatchObject({ code: 'not_found' });
    const failed = searchAnswered(s.view, id, { code: 'quota_exceeded' });
    expect(failed).toMatchObject({ screen: 'error', code: 'quota_exceeded' });
    expect(searchError('quota_exceeded')).toBe(SEARCH_ERRORS.quota_exceeded);
    expect(searchError('weird')).toBe('Não deu para buscar agora.');
    const retry = menuButton(failed, 'a');
    expect(retry.effect).toMatchObject({ kind: 'search', query: 'queen' });
    expect((retry.effect as { id: number }).id).not.toBe(id);
    expect(press(failed, 'b').view).toMatchObject({ screen: 'keyboard' });
  });

  it('a video the backend could not open says so', () => {
    const s = confirmByTap(keyboard('queen'));
    const view = searchAnswered(s.view, (s.effect as { id: number }).id, { items: ITEMS });
    expect(playFailed(view, 'not_available')).toMatchObject({ screen: 'error' });
    expect(playFailed(newMenu(), 'not_available')).toEqual(newMenu());
  });

  it('a tap on a key presses that key', () => {
    const state = tapKey(newKeyboard(), 1, 2, { secret: false, maxLength: 10 });
    expect(state.state).toMatchObject({ text: 'e', row: 1, col: 2 });
  });
});

describe('the video menu, drawn', () => {
  const render = (view: MenuView, blocked = false) =>
    renderToStaticMarkup(
      createElement(VideoMenu, {
        view,
        setView: () => undefined,
        blocked,
        onLeave: () => undefined,
        onTalk: () => undefined,
        api: { search: () => Promise.resolve([]), play: () => Promise.resolve() },
      }),
    );

  it('draws each screen, with keys and results that can be tapped', () => {
    expect(render(newMenu())).toContain('Buscar vídeo');
    const kb = render(keyboard('queen'));
    expect(kb).toContain('queen');
    expect(kb).toContain('role="button"');
    const s = confirmByTap(keyboard('queen'));
    const results = searchAnswered(s.view, (s.effect as { id: number }).id, { items: ITEMS });
    const html = render(results);
    expect(html).toContain('Queen – Bohemian Rhapsody');
    expect(html).toContain('Queen Official');
    const failed = searchAnswered(s.view, (s.effect as { id: number }).id, { code: 'no_network' });
    expect(render(failed)).toContain(SEARCH_ERRORS.no_network);
  });

  it("hides while BMO's face is needed, like the video", () => {
    expect(render(newMenu(), true)).toContain('video-menu video-hidden');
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
        }),
      );
    expect(screen(null)).toContain('video-menu');
    expect(screen({ seq: 1, items: ITEMS, index: 0 })).toContain('video-strip');
  });
});
