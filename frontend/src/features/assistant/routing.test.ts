import { describe, expect, it } from 'vitest';
import { framesPerSecond } from '../../hooks/useFpsReport';
import { clientEventSchema, serverEventSchema, type ServerEvent } from '../../protocol/events';
import { bmoReducer, initialState } from '../../state';
import { MAX_MODEL_CALLS } from './assistantState';
import { describeSends, providerLabel } from './CloudBadge';

const rid = 'abc123';
const run = (events: ServerEvent[]) => events.reduce(bmoReducer, initialState);

const route = (over: Partial<Extract<ServerEvent, { type: 'assistant_route' }>> = {}) =>
  ({
    type: 'assistant_route',
    requestId: rid,
    provider: 'groq',
    model: 'openai/gpt-oss-20b',
    reason: 'conversa normal',
    cloud: true,
    sends: ['text'],
    fallbackFrom: null,
    ...over,
  }) as ServerEvent;

describe('hybrid routing on the screen', () => {
  it('remembers which provider answers and forgets it when BMO is idle again', () => {
    const s = run([
      { type: 'assistant_state', state: 'thinking', requestId: rid },
      route(),
      route({ provider: 'gemini', fallbackFrom: 'groq', reason: 'reserva' }),
    ]);
    expect(s.assistant.route).toMatchObject({ provider: 'gemini', fallbackFrom: 'groq' });
    const idle = bmoReducer(s, { type: 'assistant_state', state: 'idle', requestId: null });
    expect(idle.assistant.route).toBeNull();
  });

  it('keeps a bounded list of model calls for the dashboard', () => {
    const call: ServerEvent = {
      type: 'assistant_model_call',
      requestId: rid,
      provider: 'ollama',
      model: 'qwen2.5:1.5b',
      ok: true,
      error: null,
      ttftMs: 800,
      totalMs: 2400,
      inputTokens: 500,
      outputTokens: 30,
      tokensPerSecond: 14.2,
    };
    const s = run(Array.from({ length: MAX_MODEL_CALLS + 5 }, () => call));
    expect(s.assistant.calls).toHaveLength(MAX_MODEL_CALLS);
    expect(s.assistant.calls[0]).toMatchObject({ provider: 'ollama', tokensPerSecond: 14.2 });
  });

  it('says what goes to the cloud in plain Portuguese', () => {
    expect(describeSends(['text'])).toBe('texto');
    expect(describeSends(['text', 'image'])).toBe('texto e imagem');
    expect(describeSends(['audio', 'text', 'image'])).toBe('áudio, texto e imagem');
    expect(providerLabel('groq_reasoning')).toBe('Groq');
    expect(providerLabel('whatever')).toBe('whatever');
  });

  it('validates route events and screen metrics', () => {
    expect(serverEventSchema.safeParse(route()).success).toBe(true);
    expect(serverEventSchema.safeParse(route({ sends: ['video'] as never })).success).toBe(false);
    expect(clientEventSchema.safeParse({ type: 'screen_metrics', fps: 30 }).success).toBe(true);
    expect(clientEventSchema.safeParse({ type: 'screen_metrics', fps: -1 }).success).toBe(false);
  });

  it('computes the frame rate over a window', () => {
    expect(framesPerSecond(150, 5000)).toBe(30);
    expect(framesPerSecond(149, 5003)).toBe(29.8);
    expect(framesPerSecond(0, 5000)).toBeNull();
    expect(framesPerSecond(10, 0)).toBeNull();
  });
});
