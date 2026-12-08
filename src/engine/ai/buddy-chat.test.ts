import { beforeEach, describe, expect, it, vi } from 'vitest';

import type { UserBuddy } from '@/engine/buddy/types';
import type { AiSettings } from '@/engine/ai/settings';
import type { LlmMessage, LlmToolDefinition } from '@/engine/ai/types';

import { buddyLocalReply, requestBuddyCompletion, resetBuddyChatLimits } from '@/engine/ai/buddy-chat';

type FallbackInput = {
  settings: AiSettings;
  messages: LlmMessage[];
  tools: LlmToolDefinition[];
  options?: { signal?: AbortSignal; maxTokens?: number };
};

type FallbackResult = {
  turn: { text: string; toolCalls: { id: string; name: string; arguments: string }[] };
  diagnostics: unknown[];
  usedFallback: boolean;
};

const mocks = vi.hoisted(() => ({
  configured: true,
  fallback: vi.fn(
    async (_input: FallbackInput): Promise<FallbackResult> => ({
      turn: { text: 'Hello from Buddy AI.', toolCalls: [] },
      diagnostics: [],
      usedFallback: false,
    })
  ),
  loadAiSettings: vi.fn(async () => ({}) as AiSettings),
  isAiConfigured: vi.fn(() => true),
}));

vi.mock('@/engine/hermes/provider-fallback', () => ({
  requestCompletionWithSystemFallback: mocks.fallback,
}));

vi.mock('@/engine/ai/settings', () => ({
  loadAiSettings: mocks.loadAiSettings,
  isAiConfigured: mocks.isAiConfigured,
}));

const buddy: UserBuddy = {
  id: 'buddy-1',
  userId: 1,
  speciesId: 'fox',
  nickname: 'Kiko',
  currentFormId: 'fox_base',
  level: 2,
  xp: 100,
  bond: 30,
  isActive: true,
  mood: 'happy',
  unlockedForms: ['fox_base'],
  createdAt: 1,
  updatedAt: 1,
  lastInteractedAt: null,
};

describe('narrow Buddy chat', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    resetBuddyChatLimits();
    mocks.configured = true;
    mocks.isAiConfigured.mockImplementation(() => mocks.configured);
    mocks.fallback.mockImplementation(async () => ({
      turn: { text: 'Hello from Buddy AI.', toolCalls: [] },
      diagnostics: [],
      usedFallback: false,
    }));
  });

  it('sends bounded personality facts and one message with no tools or streaming', async () => {
    const result = await requestBuddyCompletion({ buddy, message: 'How are you today?', now: 1_000 });

    expect(result).toEqual({ text: 'Hello from Buddy AI.', source: 'ai', offline: false });
    expect(mocks.fallback).toHaveBeenCalledTimes(1);
    const input = mocks.fallback.mock.calls[0]![0]!;
    expect(input.settings).toBeDefined();
    expect(input.tools).toEqual([]);
    expect(input.options?.maxTokens).toBe(150);
    expect(input.messages).toHaveLength(2);
    expect(input.messages[0]?.role).toBe('system');
    expect(input.messages[1]).toEqual({ role: 'user', content: 'How are you today?' });

    const system = input.messages[0]!.content;
    expect(system).toContain('Kiko');
    expect(system).toContain('fox');
    expect(system).not.toContain('project');
    expect(system).not.toContain('memory');
    expect(system).not.toContain('session');
    expect(system).not.toContain('approval ID');
    expect(system).not.toContain('Recent observations');
  });

  it('adds bounded context only when the user opted in', async () => {
    await requestBuddyCompletion({
      buddy,
      message: 'What do you think?',
      includeChatContext: true,
      lastAssistantReply: 'Bearer sk-secret123 is needed.',
      contextEvents: [
        {
          eventKey: 'evt_1',
          userId: 1,
          occurredAt: 10,
          source: 'runtime',
          type: 'tool_completed',
          toolName: 'shell.exec --token=SECRET',
          outcome: 'success',
          durationBucket: 'fast',
        },
      ],
      now: 2_000,
    });

    const system = mocks.fallback.mock.calls[0]![0]!.messages[0]!.content;
    expect(system).toContain('Recent observations');
    expect(system).toContain('shell check success (fast)');
    for (const secret of ['sk-secret123', 'SECRET', 'shell.exec']) {
      expect(system).not.toContain(secret);
    }
  });

  it('uses a deterministic local reply when no AI provider is configured', async () => {
    mocks.configured = false;

    const first = await requestBuddyCompletion({ buddy, message: 'Hello there', now: 3_000 });
    const second = await requestBuddyCompletion({ buddy, message: 'Hello there', now: 3_001 });

    expect(first.source).toBe('local');
    expect(first.offline).toBe(true);
    expect(second.text).toBe(first.text);
    expect(buddyLocalReply(buddy, 'Hello there')).toBe(first.text);
    expect(mocks.fallback).not.toHaveBeenCalled();
  });

  it('ignores the deterministic system fallback and tool calls', async () => {
    mocks.fallback.mockResolvedValueOnce({
      turn: { text: 'On-device AI is unavailable right now. I can still handle system tasks.', toolCalls: [] },
      diagnostics: [],
      usedFallback: true,
    });
    const fallback = await requestBuddyCompletion({ buddy, message: 'Hello?', now: 4_000 });
    expect(fallback.source).toBe('local');
    expect(fallback.text).toBe(buddyLocalReply(buddy, 'Hello?'));

    mocks.fallback.mockResolvedValueOnce({
      turn: { text: '', toolCalls: [{ id: '1', name: 'read', arguments: '{}' }] },
      diagnostics: [],
      usedFallback: false,
    });
    const toolReply = await requestBuddyCompletion({ buddy, message: 'Edit a file', now: 4_001 });
    expect(toolReply.source).toBe('local');
  });

  it('degrades locally on provider errors', async () => {
    mocks.fallback.mockRejectedValueOnce(new Error('offline'));
    const failed = await requestBuddyCompletion({ buddy, message: 'Are you there?', now: 5_000 });
    expect(failed.source).toBe('local');
    expect(failed.offline).toBe(true);
  });

  it('allows six asks per minute locally and holds a seventh', async () => {
    for (let index = 0; index < 6; index += 1) {
      const result = await requestBuddyCompletion({ buddy, message: `Ask ${index}`, now: 10_000 + index });
      expect(result.limited).toBeUndefined();
    }

    const limited = await requestBuddyCompletion({ buddy, message: 'Too many', now: 10_006 });
    expect(limited.source).toBe('local');
    expect(limited.limited).toBe('rate_limit');
    expect(mocks.fallback).toHaveBeenCalledTimes(6);
  });

  it('never runs two Buddy completions at once', async () => {
    const pendingResolve: { resolve?: (value: FallbackResult) => void } = {};
    mocks.fallback.mockImplementationOnce(
      () =>
        new Promise<FallbackResult>((resolve) => {
          pendingResolve.resolve = resolve;
        })
    );

    const first = requestBuddyCompletion({ buddy, message: 'First', now: 20_000 });
    await vi.waitFor(() => expect(mocks.fallback).toHaveBeenCalledTimes(1));

    const second = await requestBuddyCompletion({ buddy, message: 'Second', now: 20_001 });
    expect(second.limited).toBe('in_flight');

    pendingResolve.resolve?.({
      turn: { text: 'First reply', toolCalls: [] },
      diagnostics: [],
      usedFallback: false,
    });
    await expect(first).resolves.toMatchObject({ text: 'First reply', source: 'ai' });
  });

  it('aborts a Buddy completion after twenty seconds', async () => {
    vi.useFakeTimers();
    try {
      mocks.fallback.mockImplementationOnce(
        (input: FallbackInput) =>
          new Promise<FallbackResult>((_resolve, reject) => {
            input.options?.signal?.addEventListener('abort', () => reject(new Error('aborted')));
          })
      );

      const pending = requestBuddyCompletion({ buddy, message: 'Still there?', now: 30_000 });
      await vi.waitFor(() => expect(mocks.fallback).toHaveBeenCalledTimes(1));
      await vi.advanceTimersByTimeAsync(20_000);

      await expect(pending).resolves.toMatchObject({ source: 'local', offline: true });
    } finally {
      vi.useRealTimers();
    }
  });
});
