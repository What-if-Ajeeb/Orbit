import { describe, expect, it } from 'vitest';

import type { RuntimeHistoryItem } from '@/engine/agent-runtime/types';

import {
  buildCompactionSummary,
  compactHistory,
} from '@/engine/hermes/context-compression';

function user(content: string): RuntimeHistoryItem {
  return { role: 'user', content };
}

function assistant(content: string): RuntimeHistoryItem {
  return { role: 'assistant', content };
}

describe('deterministic context compaction', () => {
  it('leaves a short conversation untouched', () => {
    const history = [user('Plan my week'), assistant('Sure, what is due?')];
    const result = compactHistory(history);

    expect(result.compacted).toBe(false);
    expect(result.summary).toBeNull();
    expect(result.messages).toEqual(history);
    expect(result.charsBefore).toBe(result.charsAfter);
  });

  it('keeps the newest messages verbatim and summarizes the older goal', () => {
    const history: RuntimeHistoryItem[] = [];
    for (let index = 0; index < 40; index += 1) {
      history.push(user(`Request ${index}: ${'x'.repeat(400)}`));
      history.push(assistant(`Answer ${index}: ${'y'.repeat(400)}`));
    }

    const result = compactHistory(history, { maxChars: 4_000, keepRecent: 6 });

    expect(result.compacted).toBe(true);
    expect(result.droppedMessages).toBe(74);
    expect(result.messages).toHaveLength(7);
    expect(result.messages[0].role).toBe('user');
    expect(result.messages[0].content).toContain('[Compacted context');
    expect(result.messages[0].content).toContain('Request 0');
    expect(result.messages.at(-1)?.content).toContain('Answer 39');
    expect(result.charsAfter).toBeLessThan(result.charsBefore);
  });

  it('preserves attachments on retained messages', () => {
    const attachment = {
      name: 'pulse.png',
      kind: 'image' as const,
      mimeType: 'image/png',
      data: 'base64',
    };
    const history: RuntimeHistoryItem[] = [
      user('old '.repeat(1_000)),
      { role: 'user', content: 'recent question', attachments: [attachment] },
    ];

    const result = compactHistory(history, { maxChars: 1_000, keepRecent: 2 });

    expect(result.compacted).toBe(true);
    expect(result.messages.at(-1)?.attachments).toEqual([attachment]);
  });

  it('is deterministic for the same input', () => {
    const history = [
      user('Build a morning brief'),
      assistant('I checked tasks and monitoring.'),
      user('Now add weather'),
      assistant('Weather is unavailable offline.'),
      user('Summarize what is left'),
    ];

    const first = compactHistory(history, { maxChars: 100, keepRecent: 2 });
    const second = compactHistory(history, { maxChars: 100, keepRecent: 2 });

    expect(first.summary).toBe(second.summary);
    expect(first.messages).toEqual(second.messages);
  });

  it('bounds the generated summary', () => {
    const older = Array.from({ length: 50 }, (_, index) =>
      user(`Very long request ${index} ${'z'.repeat(500)}`)
    );
    const summary = buildCompactionSummary(older, 500);

    expect(summary.length).toBeLessThanOrEqual(520);
    expect(summary).toContain('Very long request 0');
  });
});
