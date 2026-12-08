import { beforeEach, describe, expect, it, vi } from 'vitest';

import { callTurnModel } from '@/engine/hybrid-agent/turn-api-call';

const mocks = vi.hoisted(() => ({
  request: vi.fn(),
}));

vi.mock('@/engine/hermes/provider-fallback', () => ({
  requestCompletionWithSystemFallback: mocks.request,
}));

const settings = {
  provider: 'openai',
  model: 'test',
  apiKey: 'secret',
} as never;

beforeEach(() => {
  mocks.request.mockReset();
  mocks.request.mockResolvedValue({
    turn: { text: 'ok', toolCalls: [] },
    diagnostics: [],
    usedFallback: false,
  });
});

describe('turn API call', () => {
  it('forwards settings, tools, snapshot, and streaming options', async () => {
    const onTextDelta = vi.fn();

    const result = await callTurnModel({
      settings,
      messages: [{ role: 'user', content: 'hi' }],
      tools: [],
      snapshotId: 'snap-1',
      onTextDelta,
    });

    expect(result.turn.text).toBe('ok');
    expect(mocks.request).toHaveBeenCalledWith(
      expect.objectContaining({
        settings,
        snapshotId: 'snap-1',
        options: { onTextDelta },
      })
    );
  });

  it('does not call the provider when the signal is already aborted', async () => {
    const controller = new AbortController();
    controller.abort();

    await expect(
      callTurnModel({
        settings,
        messages: [],
        tools: [],
        snapshotId: 'snap-1',
        signal: controller.signal,
      })
    ).rejects.toThrow('AI request cancelled.');

    expect(mocks.request).not.toHaveBeenCalled();
  });
});
