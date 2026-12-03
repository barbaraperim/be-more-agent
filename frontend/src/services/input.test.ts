import { afterEach, describe, expect, it, vi } from 'vitest';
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

  it('ignores keys typed into text fields (the dev dashboard)', () => {
    // Minimal DOM classes for the node test environment.
    class FakeElement {
      isContentEditable = false;
    }
    class FakeInput extends FakeElement {}
    vi.stubGlobal('HTMLElement', FakeElement);
    vi.stubGlobal('HTMLInputElement', FakeInput);
    vi.stubGlobal('HTMLTextAreaElement', class extends FakeElement {});
    vi.stubGlobal('HTMLSelectElement', class extends FakeElement {});

    const input = new ButtonInput();
    const win = fakeWindow();
    input.attachKeyboard(win as unknown as Window);
    win.fire('keydown', { code: 'KeyZ', target: new FakeInput() as unknown as EventTarget });
    expect(input.isDown('a')).toBe(false);
    win.fire('keydown', { code: 'KeyZ', target: new FakeElement() as unknown as EventTarget });
    expect(input.isDown('a')).toBe(true);
  });

  it('virtual buttons use the same events', () => {
    const input = new ButtonInput();
    const seen: string[] = [];
    input.subscribe((b, a, s) => seen.push(`${b}:${a}:${s}`));
    input.emit('b', 'press', 'virtual');
    expect(seen).toEqual(['b:press:virtual']);
  });
});

afterEach(() => {
  vi.unstubAllGlobals();
});
