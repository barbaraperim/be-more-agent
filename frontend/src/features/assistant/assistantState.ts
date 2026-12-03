import type { AssistantErrorKind, AssistantStateName, ServerEvent } from '../../protocol/events';

/**
 * The assistant as the screen sees it: built only from validated server events
 * (docs/assistant.md). The backend owns the state machine; this mirrors it.
 */

export interface TranscriptEntry {
  requestId: string;
  role: 'user' | 'bmo';
  text: string;
  status: 'streaming' | 'done' | 'cancelled';
  fallback: boolean;
}

export interface ToolCallView {
  requestId: string;
  callId: string;
  name: string;
  arguments: Record<string, unknown>;
  status: 'requested' | 'completed' | 'failed';
  failure?: string;
  durationMs?: number;
  result?: Record<string, unknown>;
}

/** Who is answering (or transcribing) right now, and whether data leaves the device. */
export interface RouteView {
  requestId: string | null;
  provider: string;
  model: string | null;
  reason: string;
  cloud: boolean;
  sends: ('text' | 'image' | 'audio')[];
  fallbackFrom: string | null;
}

export interface ModelCallView {
  requestId: string | null;
  provider: string;
  model: string | null;
  ok: boolean;
  error: AssistantErrorKind | null;
  ttftMs: number | null;
  totalMs: number;
  inputTokens: number | null;
  outputTokens: number | null;
  tokensPerSecond: number | null;
}

export const MAX_MODEL_CALLS = 30;

export interface AssistantView {
  state: AssistantStateName;
  requestId: string | null;
  transcript: TranscriptEntry[];
  tools: ToolCallView[];
  lastError: {
    requestId: string | null;
    kind: AssistantErrorKind;
    message: string;
    detail: string | null;
  } | null;
  /** What BMO is saying on screen right now. */
  speech: { requestId: string; text: string; done: boolean; fallback: boolean } | null;
  /** The last provider chosen (cleared when the assistant is back at rest). */
  route: RouteView | null;
  calls: ModelCallView[];
}

export const MAX_TRANSCRIPT = 60;
export const MAX_TOOL_LOG = 30;

export const initialAssistant: AssistantView = {
  state: 'idle',
  requestId: null,
  transcript: [],
  tools: [],
  lastError: null,
  speech: null,
  route: null,
  calls: [],
};

type AssistantEvent = Extract<ServerEvent, { type: `assistant_${string}` }>;

export function isAssistantEvent(event: { type: string }): event is AssistantEvent {
  return event.type.startsWith('assistant_');
}

function upsertBmo(
  transcript: TranscriptEntry[],
  requestId: string,
  update: (e: TranscriptEntry) => TranscriptEntry,
): TranscriptEntry[] {
  const i = transcript.findIndex((e) => e.requestId === requestId && e.role === 'bmo');
  if (i >= 0) return transcript.map((e, j) => (j === i ? update(e) : e));
  const fresh: TranscriptEntry = {
    requestId,
    role: 'bmo',
    text: '',
    status: 'streaming',
    fallback: false,
  };
  return [...transcript, update(fresh)].slice(-MAX_TRANSCRIPT);
}

export function assistantReducer(view: AssistantView, event: AssistantEvent): AssistantView {
  switch (event.type) {
    case 'assistant_state': {
      // Back at rest (no request): nothing is being said anymore.
      const speech = event.requestId === null ? null : view.speech;
      const rest = event.state === 'idle' || event.state === 'sleeping';
      return {
        ...view,
        state: event.state,
        requestId: event.requestId,
        speech,
        route: rest ? null : view.route,
      };
    }
    case 'assistant_user_message':
      return {
        ...view,
        transcript: [
          ...view.transcript,
          {
            requestId: event.requestId,
            role: 'user' as const,
            text: event.text,
            status: 'done' as const,
            fallback: false,
          },
        ].slice(-MAX_TRANSCRIPT),
        speech: null,
      };
    case 'assistant_response_started':
      return {
        ...view,
        speech: { requestId: event.requestId, text: '', done: false, fallback: false },
      };
    case 'assistant_response_chunk':
      return {
        ...view,
        transcript: upsertBmo(view.transcript, event.requestId, (e) => ({
          ...e,
          text: e.text + event.text,
        })),
        speech:
          view.speech?.requestId === event.requestId
            ? { ...view.speech, text: view.speech.text + event.text }
            : { requestId: event.requestId, text: event.text, done: false, fallback: false },
      };
    case 'assistant_response_completed':
      return {
        ...view,
        transcript: upsertBmo(view.transcript, event.requestId, (e) => ({
          ...e,
          text: event.text,
          status: 'done',
          fallback: event.fallback,
        })),
        speech: event.text
          ? { requestId: event.requestId, text: event.text, done: true, fallback: event.fallback }
          : null,
      };
    case 'assistant_response_cancelled':
      return {
        ...view,
        transcript: view.transcript.map((e) =>
          e.requestId === event.requestId && e.role === 'bmo' && e.status === 'streaming'
            ? { ...e, status: 'cancelled' }
            : e,
        ),
        speech: view.speech?.requestId === event.requestId ? null : view.speech,
      };
    case 'assistant_tool_requested':
      return {
        ...view,
        tools: [
          ...view.tools,
          {
            requestId: event.requestId,
            callId: event.callId,
            name: event.name,
            arguments: event.arguments,
            status: 'requested' as const,
          },
        ].slice(-MAX_TOOL_LOG),
      };
    case 'assistant_tool_completed':
    case 'assistant_tool_failed': {
      const done: Partial<ToolCallView> = {
        status: event.type === 'assistant_tool_completed' ? 'completed' : 'failed',
        arguments: event.arguments,
        durationMs: event.durationMs,
        result: event.result,
        ...(event.type === 'assistant_tool_failed' && { failure: event.status }),
      };
      return {
        ...view,
        tools: view.tools.map((t) =>
          t.requestId === event.requestId && t.callId === event.callId && t.status === 'requested'
            ? { ...t, ...done }
            : t,
        ),
      };
    }
    case 'assistant_route':
      return {
        ...view,
        route: {
          requestId: event.requestId ?? null,
          provider: event.provider,
          model: event.model ?? null,
          reason: event.reason,
          cloud: event.cloud,
          sends: event.sends,
          fallbackFrom: event.fallbackFrom ?? null,
        },
      };
    case 'assistant_model_call':
      return {
        ...view,
        calls: [
          ...view.calls,
          {
            requestId: event.requestId ?? null,
            provider: event.provider,
            model: event.model ?? null,
            ok: event.ok,
            error: event.error ?? null,
            ttftMs: event.ttftMs ?? null,
            totalMs: event.totalMs,
            inputTokens: event.inputTokens ?? null,
            outputTokens: event.outputTokens ?? null,
            tokensPerSecond: event.tokensPerSecond ?? null,
          },
        ].slice(-MAX_MODEL_CALLS),
      };
    case 'assistant_error':
      return {
        ...view,
        lastError: {
          requestId: event.requestId,
          kind: event.kind,
          message: event.message,
          detail: event.detail,
        },
      };
  }
}
