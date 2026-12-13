import { describe, expect, it } from 'vitest';

import type { ChatMessage } from '@/engine/chat/chat-store';

import { RUN_GAP_MS } from './messageGrouping';
import { SEPARATOR_GAP_MS } from './messageTime';
import { buildThreadMeta } from './threadRunMeta';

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

describe('buildThreadMeta', () => {
  it('anchors the first message and groups the rest of a run', () => {
    const meta = buildThreadMeta([
      message({ id: 1, createdAt: 1_000 }),
      message({ id: 2, createdAt: 2_000 }),
    ]);

    expect(meta[0]).toEqual({ runPosition: 'first', showTimeSeparator: true });
    expect(meta[1]).toEqual({ runPosition: 'last', showTimeSeparator: false });
  });

  it('adds a separator after a long gap or a sender change', () => {
    const meta = buildThreadMeta([
      message({ id: 1, createdAt: 1_000 }),
      message({ id: 2, createdAt: 1_000 + SEPARATOR_GAP_MS + 1 }),
      message({ id: 3, role: 'user', createdAt: 1_000 + SEPARATOR_GAP_MS + 2 }),
    ]);

    expect(meta[1]?.showTimeSeparator).toBe(true);
    expect(meta[2]?.showTimeSeparator).toBe(false);
    expect(meta[1]?.runPosition).toBe('single');
    expect(meta[2]?.runPosition).toBe('single');
  });

  it('never anchors an unknown time', () => {
    const meta = buildThreadMeta([message({ id: 1, createdAt: 0 })]);

    expect(meta[0]?.showTimeSeparator).toBe(false);
  });

  it('splits runs after the two minute window', () => {
    const meta = buildThreadMeta([
      message({ id: 1, createdAt: 1_000 }),
      message({ id: 2, createdAt: 1_000 + RUN_GAP_MS + 1 }),
    ]);

    expect(meta[0]?.runPosition).toBe('single');
    expect(meta[1]?.runPosition).toBe('single');
  });
});
