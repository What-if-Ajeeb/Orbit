import { describe, expect, it } from 'vitest';

import type { JsonSchema } from '@/engine/ai/types';

import { validateToolArguments } from './tool-arguments';

const schema: JsonSchema = {
  type: 'object',
  properties: {
    path: { type: 'string', minLength: 1, maxLength: 5 },
    limit: { type: 'integer', minimum: 1, maximum: 10 },
    mode: { type: 'string', enum: ['read', 'write'] },
    nested: {
      type: 'object',
      properties: { ok: { type: 'boolean' } },
      required: ['ok'],
      additionalProperties: false,
    },
    items: {
      type: 'array',
      items: {
        type: 'object',
        properties: { id: { type: 'string' } },
        required: ['id'],
        additionalProperties: false,
      },
    },
  },
  required: ['path'],
  additionalProperties: false,
};

describe('validateToolArguments', () => {
  it('accepts a valid call', () => {
    expect(
      validateToolArguments(
        { path: 'a', limit: 2, mode: 'read', nested: { ok: true }, items: [{ id: 'x' }] },
        schema
      )
    ).toBeNull();
  });

  it.each([
    [{}, /Missing required/],
    [{ path: 1 }, /must be a string/],
    [{ path: 'abcdef' }, /too long/],
    [{ path: 'a', limit: 1.5 }, /integer/],
    [{ path: 'a', limit: 20 }, /at most/],
    [{ path: 'a', mode: 'delete' }, /one of/],
    [{ path: 'a', extra: 1 }, /Unexpected argument/],
    [{ path: 'a', nested: {} }, /nested: Missing required/],
    [{ path: 'a', items: [{ nope: 1 }] }, /items\[0\]: Missing required/],
  ])('rejects %j', (args, message) => {
    expect(validateToolArguments(args as Record<string, unknown>, schema)).toMatch(message);
  });
});
