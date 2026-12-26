import { describe, expect, it } from 'vitest';
import { assistantStates, expressions, type ServerEvent } from '../../protocol/events';
import { bmoReducer, initialState, type BmoState } from '../../state';
import { faceLook } from '../face/look';
import { MAX_TRANSCRIPT } from './assistantState';
import { readingTimeMs } from './speech';

const rid = 'abc123';
const run = (events: ServerEvent[], from: BmoState = initialState) =>
  events.reduce(bmoReducer, from);

describe('assistant reducer', () => {
  it('builds the transcript and the on-screen speech from streamed events', () => {
    const s = run([
      { type: 'assistant_user_message', requestId: rid, text: 'Oi BMO', source: 'text' },
      { type: 'assistant_state', state: 'thinking', requestId: rid },
      { type: 'assistant_state', state: 'speaking', requestId: rid },
      { type: 'assistant_response_started', requestId: rid },
      { type: 'assistant_response_chunk', requestId: rid, text: 'Oi, ' },
      { type: 'assistant_response_chunk', requestId: rid, text: 'amigo!' },
    ]);
    expect(s.assistant.state).toBe('speaking');
    expect(s.assistant.speech).toEqual({
      requestId: rid,
      text: 'Oi, amigo!',
      done: false,
      fallback: false,
    });
    expect(s.assistant.transcript.map((e) => [e.role, e.text, e.status])).toEqual([
      ['user', 'Oi BMO', 'done'],
      ['bmo', 'Oi, amigo!', 'streaming'],
    ]);

    const done = run(
      [
        {
          type: 'assistant_response_completed',
          requestId: rid,
          text: 'Oi, amigo!',
          fallback: false,
        },
      ],
      s,
    );
    expect(done.assistant.speech?.done).toBe(true);
    expect(done.assistant.transcript[1]?.status).toBe('done');

    // Back at rest: nothing on screen anymore.
    const idle = run([{ type: 'assistant_state', state: 'idle', requestId: null }], done);
    expect(idle.assistant.speech).toBeNull();
    expect(idle.assistant.transcript).toHaveLength(2);
  });

  it('a cancelled answer leaves the screen and is marked in the transcript', () => {
    const s = run([
      { type: 'assistant_user_message', requestId: rid, text: 'conta', source: 'text' },
      { type: 'assistant_response_chunk', requestId: rid, text: 'Era uma vez' },
      { type: 'assistant_response_cancelled', requestId: rid },
    ]);
    expect(s.assistant.speech).toBeNull();
    expect(s.assistant.transcript[1]?.status).toBe('cancelled');
  });

  it('fallback lines (errors) are shown and flagged; details stay out of the speech', () => {
    const s = run([
      {
        type: 'assistant_error',
        requestId: rid,
        kind: 'rate_limit',
        message: 'BMO precisa recuperar o fôlego.',
        detail: '429 Resource exhausted',
      },
      {
        type: 'assistant_response_completed',
        requestId: rid,
        text: 'BMO precisa recuperar o fôlego.',
        fallback: true,
      },
    ]);
    expect(s.assistant.lastError?.detail).toBe('429 Resource exhausted');
    expect(s.assistant.speech).toMatchObject({ fallback: true });
    expect(s.assistant.speech?.text).not.toContain('429');
  });

  it('tracks tool calls from request to result', () => {
    const s = run([
      {
        type: 'assistant_tool_requested',
        requestId: rid,
        callId: 'c1',
        name: 'set_expression',
        arguments: { expression: 'angry' },
      },
      {
        type: 'assistant_tool_failed',
        requestId: rid,
        callId: 'c1',
        name: 'set_expression',
        arguments: { expression: 'angry' },
        durationMs: 0,
        status: 'invalid_arguments',
        result: { error: 'invalid_arguments' },
      },
      {
        type: 'assistant_tool_requested',
        requestId: rid,
        callId: 'c2',
        name: 'get_current_time',
        arguments: {},
      },
      {
        type: 'assistant_tool_completed',
        requestId: rid,
        callId: 'c2',
        name: 'get_current_time',
        arguments: {},
        durationMs: 1,
        result: { time: '15:30' },
      },
    ]);
    expect(s.assistant.tools.map((t) => [t.name, t.status, t.failure])).toEqual([
      ['set_expression', 'failed', 'invalid_arguments'],
      ['get_current_time', 'completed', undefined],
    ]);
  });

  it('keeps the transcript bounded', () => {
    const events: ServerEvent[] = [];
    for (let i = 0; i < MAX_TRANSCRIPT + 10; i++) {
      events.push({
        type: 'assistant_user_message',
        requestId: `r${i}`,
        text: `m${i}`,
        source: 'text',
      });
    }
    expect(run(events).assistant.transcript).toHaveLength(MAX_TRANSCRIPT);
  });

  it('leaves device state alone', () => {
    const s = run([{ type: 'assistant_state', state: 'thinking', requestId: rid }]);
    expect(s.expression).toBe(initialState.expression);
    expect(s.gameId).toBeNull();
  });
});

describe('face look', () => {
  it('has a look for every expression × assistant state', () => {
    for (const e of expressions) {
      for (const a of assistantStates) {
        const look = faceLook(e, a);
        expect(look.label.length).toBeGreaterThan(0);
      }
    }
  });

  it('follows the state machine', () => {
    expect(faceLook('neutral', 'idle').blink).toBe(true);
    // Listening: big shiny eyes (Rosto-13), no blush.
    expect(faceLook('neutral', 'listening')).toMatchObject({ eyes: 'sparkle', extras: [] });
    // Thinking (Rosto-09), whatever the expression was.
    expect(faceLook('happy', 'thinking')).toMatchObject({ eyes: 'ponder', brows: 'ponder' });
    expect(faceLook('happy', 'speaking')).toMatchObject({ mouth: 'talk', eyes: 'content' });
    // Something went wrong: dizzy (Rosto-24).
    expect(faceLook('neutral', 'error')).toMatchObject({ eyes: 'spiral', mouth: 'squiggle' });
    expect(faceLook('neutral', 'offline').offline).toBe(true);
    // Offline can last: BMO keeps his calm face, not a worried one.
    expect(faceLook('neutral', 'offline').eyes).toBe('dot');
    expect(faceLook('crying', 'sleeping')).toMatchObject({ eyes: 'closed', extras: [] });
    expect(faceLook('confused', 'idle').eyes).toBe('confused');
  });

  it('draws the sheet of faces', () => {
    expect(faceLook('shy')).toMatchObject({ mouth: 'cat', extras: ['blushGreen'] });
    expect(faceLook('crying')).toMatchObject({ eyes: 'squeeze', extras: ['streams'] });
    expect(faceLook('angry')).toMatchObject({ brows: 'angry', mouth: 'shout' });
    expect(faceLook('starry').eyes).toBe('star');
    // Only eyes that are open blink; stars, hearts and closed eyes do not.
    expect(faceLook('starry').blink).toBe(false);
    expect(faceLook('happy').blink).toBe(false);
    expect(faceLook('calm').blink).toBe(true);
    // Every face has its own label for screen readers.
    const labels = expressions.map((e) => faceLook(e).label);
    expect(new Set(labels).size).toBe(expressions.length);
  });

  it('the old `speaking` event still animates the mouth', () => {
    expect(faceLook('neutral', 'idle', true).mouth).toBe('talk');
  });
});

describe('reading time', () => {
  it('grows with the text and is capped', () => {
    expect(readingTimeMs('')).toBe(1500);
    expect(readingTimeMs('x'.repeat(100))).toBe(7500);
    expect(readingTimeMs('x'.repeat(10_000))).toBe(12_000);
  });
});
