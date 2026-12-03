import { useSyncExternalStore } from 'react';
import type { AssistantStateName } from '../protocol/events';

/**
 * Development only: force the face into an assistant state to check how it looks
 * (dashboard → Expressões). Purely visual; the backend state machine is not touched.
 */
let preview: AssistantStateName | null = null;
const listeners = new Set<() => void>();

export const facePreview = {
  get: () => preview,
  set(value: AssistantStateName | null) {
    preview = value;
    for (const l of listeners) l();
  },
  subscribe(listener: () => void) {
    listeners.add(listener);
    return () => listeners.delete(listener);
  },
};

export function useFacePreview(): AssistantStateName | null {
  return useSyncExternalStore(facePreview.subscribe, facePreview.get);
}
