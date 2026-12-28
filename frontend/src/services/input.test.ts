import { afterEach, describe, expect, it, vi } from 'vitest';
import { ButtonInput, TRIANGLE_HOLD_MS, type Timers } from './input';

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

  it('lets go of GPIO buttons when the backend connection drops (never stuck down)', () => {
    const input = new ButtonInput();
    const win = fakeWindow();
    input.attachKeyboard(win as unknown as Window);
    const seen: string[] = [];
    input.subscribe((b, a, s) => seen.push(`${b}:${a}:${s}`));
    input.emit('right', 'press', 'hardware'); // held on the D-pad when the socket closed
    input.emit('start', 'press', 'hardware'); // the triangle held as START
    input.emit('a', 'press', 'hardware');
    input.emit('a', 'release', 'hardware'); // already released: nothing to undo
    win.fire('keydown', { code: 'KeyX' }); // a keyboard press is not the backend's
    input.releaseHardware();
    expect(input.isDown('right')).toBe(false);
    expect(input.isDown('start')).toBe(false);
    expect(input.isDown('b')).toBe(true);
    expect(seen.slice(-2)).toEqual(['right:release:hardware', 'start:release:hardware']);
    input.releaseHardware(); // twice: nothing more
    expect(seen.slice(-2)).toEqual(['right:release:hardware', 'start:release:hardware']);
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

function fakeTimers() {
  const pending = new Map<number, { fn: () => void; ms: number }>();
  let next = 1;
  const timers: Timers = {
    set: (fn, ms) => {
      pending.set(next, { fn, ms });
      return next++;
    },
    clear: (handle) => pending.delete(handle as number),
  };
  return {
    timers,
    pending,
    fire: () => {
      for (const [id, t] of [...pending]) {
        pending.delete(id);
        t.fn();
      }
    },
  };
}

describe('the physical BMO buttons', () => {
  const setup = () => {
    const t = fakeTimers();
    const input = new ButtonInput(t.timers);
    const seen: string[] = [];
    input.subscribe((b, a) => seen.push(`${b}:${a}`));
    return { input, seen, ...t };
  };

  it('red is A, green is B, the D-pad is the directions', () => {
    const { input, seen } = setup();
    input.physical('red', 'press', 'virtual');
    expect(input.isDown('a')).toBe(true);
    input.physical('red', 'release', 'virtual');
    input.physical('green', 'press', 'virtual');
    input.physical('up', 'press', 'virtual');
    expect(seen).toEqual(['a:press', 'a:release', 'b:press', 'up:press']);
  });

  it('a tap on the triangle is SELECT (BMO menu / open the adventure)', () => {
    const { input, seen, pending } = setup();
    input.physical('triangle', 'press', 'virtual');
    expect(seen).toEqual([]);
    expect([...pending.values()][0]?.ms).toBe(TRIANGLE_HOLD_MS);
    input.physical('triangle', 'release', 'virtual');
    expect(seen).toEqual(['select:press', 'select:release']);
    expect(pending.size).toBe(0);
  });

  it('holding the triangle is START (pause / sleep)', () => {
    const { input, seen, fire } = setup();
    input.physical('triangle', 'press', 'virtual');
    input.physical('triangle', 'press', 'virtual'); // a second press while down: ignored
    fire();
    expect(seen).toEqual(['start:press']);
    expect(input.isDown('start')).toBe(true);
    input.physical('triangle', 'release', 'virtual');
    expect(seen).toEqual(['start:press', 'start:release']);
    input.physical('triangle', 'release', 'virtual'); // stray release: ignored
    expect(seen).toHaveLength(2);
  });

  it('keyboard: Z/Space red, X/Esc green, Enter/Q the triangle; blur is not a tap', () => {
    const { input, seen, fire } = setup();
    const win = fakeWindow();
    input.attachKeyboard(win as unknown as Window);
    win.fire('keydown', { code: 'Space' });
    win.fire('keyup', { code: 'Space' });
    win.fire('keydown', { code: 'Escape' });
    win.fire('keyup', { code: 'Escape' });
    win.fire('keydown', { code: 'KeyQ' });
    win.fire('keyup', { code: 'KeyQ' });
    win.fire('keydown', { code: 'Enter' });
    fire();
    win.fire('keyup', { code: 'Enter' });
    expect(seen).toEqual([
      'a:press',
      'a:release',
      'b:press',
      'b:release',
      'select:press',
      'select:release',
      'start:press',
      'start:release',
    ]);
    seen.length = 0;
    win.fire('keydown', { code: 'Enter' });
    win.fire('blur'); // focus lost mid-press
    expect(seen).toEqual([]);
  });
});

afterEach(() => {
  vi.unstubAllGlobals();
});
