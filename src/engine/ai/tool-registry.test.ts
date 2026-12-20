import { describe, expect, it, vi } from 'vitest';

import { AgentToolRegistry } from './tool-registry';

const context = { db: {} as never, userId: 1 };

function registryWith(execute: (...args: unknown[]) => unknown) {
  const registry = new AgentToolRegistry();
  registry.register({
    definition: {
      name: 'demo',
      description: 'Demo',
      parameters: {
        type: 'object',
        properties: { count: { type: 'integer' } },
        required: ['count'],
        additionalProperties: false,
      },
    },
    execute: (ctx, args) => execute(ctx, args) as Promise<{ content: string; trace: string }>,
  });
  return registry;
}

describe('AgentToolRegistry.execute', () => {
  it('rejects invalid arguments before calling the tool', async () => {
    const execute = vi.fn(async () => ({ content: '{"ok":true}', trace: '' }));
    const registry = registryWith(execute);
    const result = await registry.execute(context, 'demo', '{"count":1.5}');

    expect(execute).not.toHaveBeenCalled();
    expect(JSON.parse(result.content)).toMatchObject({
      ok: false,
      error: expect.stringContaining('integer'),
    });
  });

  it('rejects unknown fields and missing fields', async () => {
    const execute = vi.fn(async () => ({ content: '{"ok":true}', trace: '' }));
    const registry = registryWith(execute);

    expect(JSON.parse((await registry.execute(context, 'demo', '{}')).content).error).toContain(
      'Missing required'
    );
    expect(
      JSON.parse((await registry.execute(context, 'demo', '{"count":1,"x":2}')).content).error
    ).toContain('Unexpected argument');
    expect(execute).not.toHaveBeenCalled();
  });

  it('runs a valid call and handles unknown tools or bad JSON', async () => {
    const execute = vi.fn(async () => ({ content: '{"ok":true}', trace: 'done' }));
    const registry = registryWith(execute);

    expect(await registry.execute(context, 'demo', '{"count":2}')).toEqual({
      content: '{"ok":true}',
      trace: 'done',
    });
    expect(execute).toHaveBeenCalledOnce();
    expect(JSON.parse((await registry.execute(context, 'missing', '{}')).content).error).toContain(
      'Unknown tool'
    );
    expect(JSON.parse((await registry.execute(context, 'demo', 'nope')).content).error).toContain(
      'JSON object'
    );
  });
});
