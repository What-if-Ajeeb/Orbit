import { describe, expect, it } from 'vitest';

import {
  capDelegateTaskCalls,
  dedupeToolCalls,
  prepareToolRound,
  splitMixedInvalidBatch,
  validateToolArguments,
  validateToolCall,
} from './turn-tool-validation';

const VALID = new Set(['list_tasks', 'calendar_search', 'delegate_task']);

describe('turn tool validation', () => {
  it('accepts known tool with object args', () => {
    const r = validateToolCall({ toolName: 'list_tasks', args: { status: 'open' } }, VALID);
    expect(r.ok).toBe(true);
  });

  it('rejects unknown tool', () => {
    const r = validateToolCall({ toolName: 'nope', args: {} }, VALID);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.errorCode).toBe('TOOL_VALIDATION_FAILED');
  });

  it('rejects invalid name and non-object args', () => {
    expect(validateToolCall({ toolName: '', args: {} }, VALID).ok).toBe(false);
    expect(validateToolCall({ toolName: 'list_tasks', args: [] as never }, VALID).ok).toBe(false);
  });

  it('dedupes identical calls and caps delegate_task', () => {
    const calls = [
      { toolName: 'list_tasks', args: { status: 'open' } },
      { toolName: 'list_tasks', args: { status: 'open' } },
      { toolName: 'list_tasks', args: { status: 'done' } },
    ];
    expect(dedupeToolCalls(calls)).toHaveLength(2);

    const many = Array.from({ length: 20 }, () => ({ toolName: 'delegate_task', args: {} }));
    expect(capDelegateTaskCalls(many)).toHaveLength(8);
  });

  it('prepares a round with paired skipped results', () => {
    const calls = [
      { toolName: 'list_tasks', args: { status: 'open' } },
      { toolName: 'list_tasks', args: { status: 'open' } },
      { toolName: 'nope', args: {} },
      ...Array.from({ length: 10 }, (_, index) => ({ toolName: 'delegate_task', args: { goal: `x${index}` } })),
    ];

    const prepared = prepareToolRound(calls, VALID);

    expect(prepared).toHaveLength(calls.length);
    expect(prepared[0].skipped).toBeUndefined();
    expect(prepared[1].skipped?.errorCode).toBe('DUPLICATE_TOOL_CALL');
    expect(prepared[2].skipped?.errorCode).toBe('TOOL_VALIDATION_FAILED');
    expect(prepared.filter((entry) => entry.skipped?.errorCode === 'TOOL_CALL_CAP')).toHaveLength(2);
  });

  it('checks required arguments and simple primitive types', () => {
    const schema = {
      type: 'object' as const,
      properties: {
        path: { type: 'string' },
        limit: { type: 'integer' },
        overwrite: { type: 'boolean' },
      },
      required: ['path'],
    };

    expect(validateToolArguments({ path: 'a.txt', limit: 2 }, schema)).toBeNull();
    expect(validateToolArguments({}, schema)).toContain('path');
    expect(validateToolArguments({ path: 1 }, schema)).toContain('path');
    expect(validateToolArguments({ path: 'a', limit: 1.5 }, schema)).toContain('limit');
    expect(validateToolArguments({ path: 'a', overwrite: 'yes' }, schema)).toContain('overwrite');
  });

  it('skips a call whose arguments fail the tool schema', () => {
    const schemas = new Map([
      [
        'write_file',
        {
          type: 'object' as const,
          properties: { path: { type: 'string' } },
          required: ['path'],
        },
      ],
    ]);

    const prepared = prepareToolRound(
      [{ toolName: 'write_file', args: { path: 1 } }],
      new Set(['write_file']),
      schemas
    );

    expect(prepared[0].skipped?.errorCode).toBe('TOOL_VALIDATION_FAILED');
    expect(prepared[0].skipped?.error).toContain('path');
  });

  it('splits mixed invalid batch while preserving valid', () => {
    const { valid, invalid } = splitMixedInvalidBatch(
      [
        { toolName: 'list_tasks', args: {} },
        { toolName: 'nope', args: {} },
      ],
      VALID
    );
    expect(valid).toHaveLength(1);
    expect(invalid).toHaveLength(1);
  });
});
