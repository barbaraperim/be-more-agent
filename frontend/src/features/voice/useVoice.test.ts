import type { EffectCallback } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { AppMode } from '../../protocol/events';
import { buttons } from '../../services/input';
import { initialState } from '../../state';
import { assistantApi } from '../assistant/api';
import { useVoice, voiceController } from './useVoice';

// No DOM in these tests (vitest runs in node): useVoice is called as a plain function and its
// effects are run by hand, in order, as React runs them after a render.
const effects = vi.hoisted(() => [] as EffectCallback[]);
vi.mock('react', async (importOriginal) => ({
  ...(await importOriginal<typeof import('react')>()),
  useEffect: (effect: EffectCallback) => {
    effects.push(effect);
  },
  useSyncExternalStore: <T>(_subscribe: unknown, snapshot: () => T) => snapshot(),
}));

/** The screen in `mode`, the voice wired as App.tsx does; only the button handling is real. */
function mount(mode: AppMode) {
  const controller = voiceController();
  vi.spyOn(assistantApi, 'speechConfig').mockReturnValue(new Promise(() => undefined));
  for (const name of ['speech', 'thinking', 'wakeWord', 'refresh', 'dispose'] as const) {
    vi.spyOn(controller, name).mockImplementation(() => undefined);
  }
  const cancel = vi.spyOn(controller, 'cancel').mockImplementation(() => undefined);
  const listening = vi.spyOn(controller, 'listening', 'get').mockReturnValue(false);
  effects.length = 0;
  // eslint-disable-next-line react-hooks/rules-of-hooks -- outside React on purpose (see above)
  useVoice(
    { ...initialState, mode },
    () => true,
    () => undefined,
    true,
  );
  const cleanups = effects.map((effect) => effect());
  cancel.mockClear(); // opening a screen over the face discards a recording (as always)
  const unmount = () => {
    for (const cleanup of cleanups) if (typeof cleanup === 'function') cleanup();
  };
  return { cancel, listening, unmount };
}

function pressB() {
  buttons.emit('b', 'press', 'hardware');
  buttons.emit('b', 'release', 'hardware');
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe('B and a recording (docs/assistant.md §4a, docs/video-mode.md)', () => {
  it.each(['music', 'video'] as const)('B discards a recording made in the %s mode', (mode) => {
    const { cancel, listening, unmount } = mount(mode);
    listening.mockReturnValue(true); // the triangle or "Hey BMO" there: "Fale… (B cancela)"
    pressB();
    expect(cancel).toHaveBeenCalledWith(false); // the backend saw B too
    unmount();
  });

  it.each(['music', 'video'] as const)('B leaves the voice alone in the %s mode', (mode) => {
    const { cancel, unmount } = mount(mode);
    pressB(); // nothing recorded: B is only the mode's
    expect(cancel).not.toHaveBeenCalled();
    unmount();
  });

  it('B discards a recording on the face, once', () => {
    const { cancel, listening, unmount } = mount('companion');
    listening.mockReturnValue(true);
    pressB();
    expect(cancel).toHaveBeenCalledTimes(1);
    expect(cancel).toHaveBeenCalledWith(false);
    unmount();
  });
});
