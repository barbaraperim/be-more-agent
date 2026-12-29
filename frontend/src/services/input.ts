import type { ButtonAction, ButtonName } from '../protocol/events';

/** `virtual`: the on-screen buttons of the development preview (same semantics). */
export type ButtonSource = 'keyboard' | 'virtual' | 'hardware';
export type ButtonListener = (
  button: ButtonName,
  action: ButtonAction,
  source: ButtonSource,
) => void;

/** Read-only view handed to games: they never care where a press came from. */
export interface ButtonReader {
  isDown(button: ButtonName): boolean;
  subscribe(listener: ButtonListener): () => void;
}

/**
 * BMO's physical buttons (the 3D-printed body): the yellow D-pad, the big red button, the
 * green circle and the blue triangle. Games keep their semantic buttons (A, B, START,
 * SELECT); this is the only place that knows the physical layout:
 *
 * - red = A (confirm, interact; hold on the face to talk to BMO)
 * - green = B (back, cancel)
 * - triangle tap = SELECT (BMO's menu in the game; on the face, open the adventure)
 * - triangle held for TRIANGLE_HOLD_MS = START (the pause menu; on the face, BMO's sleepy
 *   face on / off, not rest mode; ignored while music, video or another overlay is open)
 */
export type PhysicalButton = 'up' | 'down' | 'left' | 'right' | 'red' | 'green' | 'triangle';

export const PHYSICAL_BUTTONS: readonly PhysicalButton[] = [
  'up',
  'down',
  'left',
  'right',
  'red',
  'green',
  'triangle',
];

/** Holding the triangle this long is START instead of SELECT. */
export const TRIANGLE_HOLD_MS = 600;

const DIRECT: Readonly<Record<Exclude<PhysicalButton, 'triangle'>, ButtonName>> = {
  up: 'up',
  down: 'down',
  left: 'left',
  right: 'right',
  red: 'a',
  green: 'b',
};

/** Keyboard simulation of BMO's physical buttons (uses `KeyboardEvent.code`). */
export const KEYMAP: Readonly<Record<string, PhysicalButton>> = {
  ArrowUp: 'up',
  ArrowDown: 'down',
  ArrowLeft: 'left',
  ArrowRight: 'right',
  KeyW: 'up',
  KeyS: 'down',
  KeyA: 'left',
  KeyD: 'right',
  KeyZ: 'red',
  Space: 'red',
  KeyX: 'green',
  Escape: 'green',
  Enter: 'triangle',
  KeyQ: 'triangle',
  KeyM: 'triangle',
};

export interface Timers {
  set(fn: () => void, ms: number): unknown;
  clear(handle: unknown): void;
}

const realTimers: Timers = {
  set: (fn, ms) => setTimeout(fn, ms),
  clear: (handle) => clearTimeout(handle as ReturnType<typeof setTimeout>),
};

/** Keys typed into a text field (the dev dashboard) are text, not BMO buttons. */
export function isEditableTarget(target: EventTarget | null): boolean {
  if (typeof HTMLElement === 'undefined' || !(target instanceof HTMLElement)) return false;
  return (
    target.isContentEditable ||
    target instanceof HTMLInputElement ||
    target instanceof HTMLTextAreaElement ||
    target instanceof HTMLSelectElement
  );
}

/**
 * Single source of truth for button state on the screen side. Merges keyboard
 * presses (development) and hardware presses forwarded by the backend (GPIO).
 */
export class ButtonInput implements ButtonReader {
  private readonly down = new Set<ButtonName>();
  /** Held through the backend (GPIO): their release travels on the same WebSocket. */
  private readonly hardwareDown = new Set<ButtonName>();
  private readonly listeners = new Set<ButtonListener>();
  /** The triangle is down: its hold timer, or `held` once it became START. */
  private triangle: { timer: unknown; held: boolean; source: ButtonSource } | null = null;

  constructor(private readonly timers: Timers = realTimers) {}

  isDown(button: ButtonName): boolean {
    return this.down.has(button);
  }

  subscribe(listener: ButtonListener): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  emit(button: ButtonName, action: ButtonAction, source: ButtonSource): void {
    if (action === 'press') this.down.add(button);
    else this.down.delete(button);
    if (source === 'hardware') {
      if (action === 'press') this.hardwareDown.add(button);
      else this.hardwareDown.delete(button);
    }
    for (const listener of this.listeners) listener(button, action, source);
  }

  /**
   * The connection to the backend dropped: a GPIO button held at that moment would never get
   * its release, and a game would keep walking. Let go of them here.
   */
  releaseHardware(): void {
    for (const button of [...this.hardwareDown]) this.emit(button, 'release', 'hardware');
  }

  /** Forget a triangle press without treating it as a tap (focus lost). */
  cancelTriangle(): void {
    const state = this.triangle;
    if (!state) return;
    this.triangle = null;
    if (state.held) this.emit('start', 'release', state.source);
    else this.timers.clear(state.timer);
  }

  /** A physical button (keyboard, on-screen preview, GPIO): translated to game buttons. */
  physical(button: PhysicalButton, action: ButtonAction, source: ButtonSource): void {
    if (button !== 'triangle') {
      this.emit(DIRECT[button], action, source);
      return;
    }
    if (action === 'press') {
      if (this.triangle) return; // already down
      const state = { timer: null as unknown, held: false, source };
      state.timer = this.timers.set(() => {
        state.held = true;
        this.emit('start', 'press', source);
      }, TRIANGLE_HOLD_MS);
      this.triangle = state;
      return;
    }
    const state = this.triangle;
    if (!state) return;
    this.triangle = null;
    if (state.held) {
      this.emit('start', 'release', source);
    } else {
      this.timers.clear(state.timer);
      this.emit('select', 'press', source);
      this.emit('select', 'release', source);
    }
  }

  /** Translate key events into button events. Returns a cleanup function. */
  attachKeyboard(target: Pick<Window, 'addEventListener' | 'removeEventListener'>): () => void {
    const handle = (e: KeyboardEvent) => {
      const button = KEYMAP[e.code];
      if (!button || e.repeat || isEditableTarget(e.target)) return;
      e.preventDefault();
      this.physical(button, e.type === 'keydown' ? 'press' : 'release', 'keyboard');
    };
    const releaseAll = () => {
      this.cancelTriangle(); // focus lost mid-press: not a tap
      for (const button of [...this.down]) this.emit(button, 'release', 'keyboard');
    };
    target.addEventListener('keydown', handle);
    target.addEventListener('keyup', handle);
    target.addEventListener('blur', releaseAll); // avoid stuck keys when focus leaves
    return () => {
      target.removeEventListener('keydown', handle);
      target.removeEventListener('keyup', handle);
      target.removeEventListener('blur', releaseAll);
    };
  }
}

export const buttons = new ButtonInput();
