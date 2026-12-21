import { describe, expect, it } from 'vitest';

import type { ChatMessage } from '@/engine/chat/chat';

import { mergeMessagePages } from './chatMessagePages';

const message = (id: number, content = `m${id}`): ChatMessage => ({
  id,
  role: id % 2 ? 'user' : 'assistant',
  content,
  traces: [],
  artifacts: [],
  createdAt: id,
});

describe('mergeMessagePages', () => {
  it('prepends older pages without duplicates', () => {
    expect(mergeMessagePages([message(4), message(5)], [message(1), message(2), message(3)])).toEqual(
      [1, 2, 3, 4, 5].map((id) => message(id))
    );
  });

  it('updates an existing id with the newer value', () => {
    const merged = mergeMessagePages([message(1, 'old')], [message(1, 'new')]);
    expect(merged).toHaveLength(1);
    expect(merged[0].content).toBe('new');
  });

  it('keeps both sides when a page is empty', () => {
    expect(mergeMessagePages([message(2)], [])).toEqual([message(2)]);
  });
});
