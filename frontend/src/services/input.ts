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

/** Keyboard simulation of BMO's physical buttons (uses `KeyboardEvent.code`). */
export const KEYMAP: Readonly<Record<string, ButtonName>> = {
  ArrowUp: 'up',
  ArrowDown: 'down',
  ArrowLeft: 'left',
  ArrowRight: 'right',
  KeyW: 'up',
  KeyS: 'down',
  KeyA: 'left',
  KeyD: 'right',
  KeyZ: 'a',
  Space: 'a',
  KeyX: 'b',
  Escape: 'b',
  Enter: 'start',
  KeyQ: 'select',
  KeyM: 'select',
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
  private readonly listeners = new Set<ButtonListener>();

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
    for (const listener of this.listeners) listener(button, action, source);
  }

  /** Translate key events into button events. Returns a cleanup function. */
  attachKeyboard(target: Pick<Window, 'addEventListener' | 'removeEventListener'>): () => void {
    const handle = (e: KeyboardEvent) => {
      const button = KEYMAP[e.code];
      if (!button || e.repeat || isEditableTarget(e.target)) return;
      e.preventDefault();
      this.emit(button, e.type === 'keydown' ? 'press' : 'release', 'keyboard');
    };
    const releaseAll = () => {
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
