import { describe, expect, it } from 'vitest';
import { ButtonInput } from './input';

function fakeWindow() {
  const handlers = new Map<string, Set<(e: unknown) => void>>();
  return {
    addEventListener: (type: string, fn: (e: unknown) => void) => {
      if (!handlers.has(type)) handlers.set(type, new Set());
      handlers.get(type)!.add(fn);
    },
    removeEventListener: (type: string, fn: (e: unknown) => void) => handlers.get(type)?.delete(fn),
    fire: (type: string, e: Partial<KeyboardEvent> = {}) =>
      handlers.get(type)?.forEach((fn) => fn({ type, preventDefault() {}, ...e })),
  };
}

describe('ButtonInput', () => {
  it('maps keys to buttons and tracks held state', () => {
    const input = new ButtonInput();
    const win = fakeWindow();
    const seen: string[] = [];
    input.subscribe((b, a, s) => seen.push(`${b}:${a}:${s}`));
    input.attachKeyboard(win as unknown as Window);

    win.fire('keydown', { code: 'ArrowLeft' });
    expect(input.isDown('left')).toBe(true);
    win.fire('keydown', { code: 'ArrowLeft', repeat: true }); // ignored
    win.fire('keyup', { code: 'ArrowLeft' });
    win.fire('keydown', { code: 'KeyP' }); // unmapped
    expect(input.isDown('left')).toBe(false);
    expect(seen).toEqual(['left:press:keyboard', 'left:release:keyboard']);
  });

  it('releases held buttons on blur and supports detaching', () => {
    const input = new ButtonInput();
    const win = fakeWindow();
    const detach = input.attachKeyboard(win as unknown as Window);
    win.fire('keydown', { code: 'KeyZ' });
    win.fire('blur');
    expect(input.isDown('a')).toBe(false);

    detach();
    win.fire('keydown', { code: 'KeyZ' });
    expect(input.isDown('a')).toBe(false);
  });

  it('treats hardware presses the same as keyboard presses', () => {
    const input = new ButtonInput();
    input.emit('start', 'press', 'hardware');
    expect(input.isDown('start')).toBe(true);
  });
});
