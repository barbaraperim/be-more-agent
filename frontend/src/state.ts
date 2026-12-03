import {
  assistantReducer,
  initialAssistant,
  isAssistantEvent,
  type AssistantView,
} from './features/assistant/assistantState';
import type { Expression, ServerEvent } from './protocol/events';

export interface BmoState {
  expression: Expression;
  speaking: boolean;
  gameId: string | null;
  /** `id` changes on every new message/animation so the UI can re-trigger effects. */
  message: { text: string; id: number } | null;
  animation: { name: string; id: number } | null;
  assistant: AssistantView;
}

export type BmoAction =
  | ServerEvent
  | { type: 'message_expired'; id: number }
  /** The screen closed a game on its own (B button, game finished, or offline). */
  | { type: 'game_closed_locally' };

export const initialState: BmoState = {
  expression: 'neutral',
  speaking: false,
  gameId: null,
  message: null,
  animation: null,
  assistant: initialAssistant,
};

let seq = 0;

export function bmoReducer(state: BmoState, action: BmoAction): BmoState {
  if (isAssistantEvent(action)) {
    return { ...state, assistant: assistantReducer(state.assistant, action) };
  }
  switch (action.type) {
    case 'state':
      return { ...state, expression: action.expression, gameId: action.gameId };
    case 'expression':
      return { ...state, expression: action.value };
    case 'speaking':
      return { ...state, speaking: action.active };
    case 'open_game':
      return { ...state, gameId: action.gameId };
    case 'close_game':
    case 'game_closed_locally':
      return { ...state, gameId: null };
    case 'show_message':
      return { ...state, message: { text: action.text, id: ++seq } };
    case 'message_expired':
      return state.message?.id === action.id ? { ...state, message: null } : state;
    case 'animation':
      return { ...state, animation: { name: action.name, id: ++seq } };
    case 'button': // routed to the input service, not UI state
    case 'error':
      return state;
  }
}
