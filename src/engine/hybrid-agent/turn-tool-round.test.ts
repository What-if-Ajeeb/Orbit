import { describe, expect, it, vi } from 'vitest';

import type { LlmToolDefinition } from '@/engine/ai/types';

import { runTurnToolRound } from '@/engine/hybrid-agent/turn-tool-round';

const definitions: LlmToolDefinition[] = [
  {
    name: 'write_file',
    description: 'write',
    parameters: {
      type: 'object',
      properties: { path: { type: 'string' } },
      required: ['path'],
    },
  },
  {
    name: 'list_tasks',
    description: 'list',
    parameters: { type: 'object', properties: {} },
  },
];

const toolCall = (id: string, name: string, args: unknown) => ({
  id,
  name,
  arguments: JSON.stringify(args),
});

describe('turn tool round', () => {
  it('executes a valid call and pairs the result', async () => {
    const execute = vi.fn(async () => ({ content: '{"ok":true}' }));

    const result = await runTurnToolRound({
      toolCalls: [toolCall('c1', 'write_file', { path: 'a.txt' })],
      toolDefinitions: definitions,
      parseArguments: (raw) => JSON.parse(raw) as Record<string, unknown>,
      execute,
      isBlocked: () => false,
    });

    expect(execute).toHaveBeenCalledWith({ toolName: 'write_file', args: { path: 'a.txt' } });
    expect(result.executed).toHaveLength(1);
    expect(result.messages).toEqual([
      { role: 'tool', toolCallId: 'c1', name: 'write_file', content: '{"ok":true}' },
    ]);
    expect(result.blocked).toBe(false);
  });

  it('skips invalid arguments and duplicates while keeping paired results', async () => {
    const execute = vi.fn(async () => ({ content: 'ok' }));

    const result = await runTurnToolRound({
      toolCalls: [
        toolCall('c1', 'write_file', {}),
        toolCall('c2', 'write_file', { path: 'a.txt' }),
        toolCall('c3', 'write_file', { path: 'a.txt' }),
        toolCall('c4', 'unknown_tool', {}),
      ],
      toolDefinitions: definitions,
      parseArguments: (raw) => JSON.parse(raw) as Record<string, unknown>,
      execute,
      isBlocked: () => false,
    });

    expect(execute).toHaveBeenCalledTimes(1);
    expect(result.messages).toHaveLength(4);
    expect(result.messages[0]).toMatchObject({ role: 'tool', toolCallId: 'c1' });
    expect(JSON.parse(String((result.messages[0] as { content: string }).content))).toMatchObject({
      errorCode: 'TOOL_VALIDATION_FAILED',
    });
    expect(JSON.parse(String((result.messages[2] as { content: string }).content))).toMatchObject({
      errorCode: 'DUPLICATE_TOOL_CALL',
    });
  });

  it('skips malformed JSON without executing or crashing the round', async () => {
    const execute = vi.fn(async () => ({ content: 'ok' }));

    const result = await runTurnToolRound({
      toolCalls: [
        { id: 'c1', name: 'list_tasks', arguments: '{not json' },
        toolCall('c2', 'list_tasks', {}),
      ],
      toolDefinitions: definitions,
      parseArguments: (raw) => JSON.parse(raw) as Record<string, unknown>,
      execute,
      isBlocked: () => false,
    });

    expect(execute).toHaveBeenCalledTimes(1);
    expect(result.executed).toEqual([{ toolName: 'list_tasks', args: {} }]);
    expect(result.messages).toHaveLength(2);
    expect(JSON.parse(String((result.messages[0] as { content: string }).content))).toMatchObject({
      ok: false,
      errorCode: 'TOOL_VALIDATION_FAILED',
    });
  });

  it('keeps the result when execution blocks the turn', async () => {
    let blocked = false;
    const execute = vi.fn(async () => {
      blocked = true;
      return { content: '{"ok":false,"error":"approval required"}' };
    });

    const result = await runTurnToolRound({
      toolCalls: [toolCall('c1', 'write_file', { path: 'a.txt' })],
      toolDefinitions: definitions,
      parseArguments: (raw) => JSON.parse(raw) as Record<string, unknown>,
      execute,
      isBlocked: () => blocked,
    });

    expect(result.blocked).toBe(true);
    expect(result.messages).toHaveLength(1);
  });

  it('repairs a spelling variant instead of failing the round', async () => {
    const execute = vi.fn(async () => ({ content: '{"ok":true}' }));

    const result = await runTurnToolRound({
      toolCalls: [toolCall('c1', 'Write_File', { path: 'a.txt' })],
      toolDefinitions: definitions,
      parseArguments: (raw) => JSON.parse(raw) as Record<string, unknown>,
      execute,
      isBlocked: () => false,
    });

    expect(execute).toHaveBeenCalledTimes(1);
    expect(result.executed).toEqual([{ toolName: 'write_file', args: { path: 'a.txt' } }]);
    expect(result.repairs).toEqual([{ from: 'Write_File', to: 'write_file' }]);
    expect(result.degenerate).toBe(false);
  });

  it('flags a round where every call failed validation', async () => {
    const execute = vi.fn(async () => ({ content: '{"ok":true}' }));

    const result = await runTurnToolRound({
      toolCalls: [
        toolCall('c1', 'unknown_tool', {}),
        toolCall('c2', 'write_file', { path: 42 }),
        toolCall('c3', 'write_file', '{not json'),
      ],
      toolDefinitions: definitions,
      parseArguments: (raw) => JSON.parse(raw) as Record<string, unknown>,
      execute,
      isBlocked: () => false,
    });

    expect(execute).not.toHaveBeenCalled();
    expect(result.executed).toHaveLength(0);
    expect(result.degenerate).toBe(true);
    expect(result.messages).toHaveLength(3);
  });

  it('does not flag a round that ran at least one call', async () => {
    const execute = vi.fn(async () => ({ content: '{"ok":true}' }));

    const result = await runTurnToolRound({
      toolCalls: [toolCall('c1', 'unknown_tool', {}), toolCall('c2', 'list_tasks', {})],
      toolDefinitions: definitions,
      parseArguments: (raw) => JSON.parse(raw) as Record<string, unknown>,
      execute,
      isBlocked: () => false,
    });

    expect(result.executed).toHaveLength(1);
    expect(result.degenerate).toBe(false);
  });

  it('reports no repairs for an already correct round', async () => {
    const execute = vi.fn(async () => ({ content: '{"ok":true}' }));

    const result = await runTurnToolRound({
      toolCalls: [toolCall('c1', 'list_tasks', {})],
      toolDefinitions: definitions,
      parseArguments: (raw) => JSON.parse(raw) as Record<string, unknown>,
      execute,
      isBlocked: () => false,
    });

    expect(result.repairs).toEqual([]);
    expect(result.degenerate).toBe(false);
  });
});
