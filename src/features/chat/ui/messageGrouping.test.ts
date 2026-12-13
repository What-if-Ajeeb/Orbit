import { describe, expect, it } from 'vitest';

import type { ChatMessage } from '@/engine/chat/chat-store';

import { groupMessages, runPosition, RUN_GAP_MS } from './messageGrouping';

function message(overrides: Partial<ChatMessage> = {}): ChatMessage {
  return {
    id: 1,
    role: 'assistant',
    content: '',
    traces: [],
    artifacts: [],
    createdAt: 1_700_000_000_000,
    ...overrides,
  };
}

describe('groupMessages', () => {
  it('groups one sender inside the two minute window', () => {
    const runs = groupMessages([
      message({ id: 1, createdAt: 1_000 }),
      message({ id: 2, createdAt: 1_000 + RUN_GAP_MS }),
    ]);

    expect(runs).toHaveLength(1);
    expect(runs[0].messages.map((item) => item.id)).toEqual([1, 2]);
  });

  it('splits one millisecond after the window', () => {
    const runs = groupMessages([
      message({ id: 1, createdAt: 1_000 }),
      message({ id: 2, createdAt: 1_000 + RUN_GAP_MS + 1 }),
    ]);

    expect(runs).toHaveLength(2);
  });

  it('splits when the sender changes', () => {
    const runs = groupMessages([
      message({ id: 1, role: 'user', createdAt: 1_000 }),
      message({ id: 2, role: 'assistant', createdAt: 1_100 }),
    ]);

    expect(runs.map((run) => run.sender)).toEqual(['user', 'assistant']);
  });

  it('treats a missing or non-positive time as unknown: no time split, no 1970 date', () => {
    for (const createdAt of [0, -1, Number.NaN]) {
      const runs = groupMessages([
        message({ id: 1, createdAt }),
        message({ id: 2, createdAt: 1_700_000_000_000 }),
        message({ id: 3, createdAt }),
      ]);

      expect(runs).toHaveLength(1);
      // No split, and the unknown values are preserved (never rewritten to 1970).
      expect(runs[0].messages.map((item) => item.createdAt)).toEqual([
        createdAt,
        1_700_000_000_000,
        createdAt,
      ]);
    }
  });

  it('uses a stable key per run', () => {
    const runs = groupMessages([
      message({ id: 7, role: 'user' }),
      message({ id: 8, role: 'user' }),
    ]);

    expect(runs[0].key).toBe('user-7');
  });
});

describe('runPosition', () => {
  it('keeps the full radius only on outer corners', () => {
    expect(runPosition(0, 1)).toBe('single');
    expect(runPosition(0, 3)).toBe('first');
    expect(runPosition(1, 3)).toBe('middle');
    expect(runPosition(2, 3)).toBe('last');
  });
});
