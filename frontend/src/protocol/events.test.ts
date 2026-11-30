/** Contract tests: the frontend schemas must agree with contracts/examples.json. */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { clientEventSchema, parseServerEvent, serverEventSchema } from './events';

interface Examples {
  serverToClient: { valid: unknown[]; invalid: unknown[] };
  clientToServer: { valid: unknown[]; invalid: unknown[] };
}

const examples = JSON.parse(
  readFileSync(new URL('../../../contracts/examples.json', import.meta.url), 'utf8'),
) as Examples;

describe('server -> client events', () => {
  it.each(examples.serverToClient.valid)('accepts %j', (raw) => {
    expect(serverEventSchema.parse(raw)).toEqual(raw);
  });
  it.each(examples.serverToClient.invalid)('rejects %j', (raw) => {
    expect(serverEventSchema.safeParse(raw).success).toBe(false);
  });
});

describe('client -> server events', () => {
  it.each(examples.clientToServer.valid)('accepts %j', (raw) => {
    expect(clientEventSchema.parse(raw)).toEqual(raw);
  });
  it.each(examples.clientToServer.invalid)('rejects %j', (raw) => {
    expect(clientEventSchema.safeParse(raw).success).toBe(false);
  });
});

describe('parseServerEvent', () => {
  it('returns null for malformed JSON instead of throwing', () => {
    expect(parseServerEvent('{not json')).toBeNull();
  });
  it('parses a valid message', () => {
    expect(parseServerEvent('{"type":"expression","value":"happy"}')).toEqual({
      type: 'expression',
      value: 'happy',
    });
  });
});
