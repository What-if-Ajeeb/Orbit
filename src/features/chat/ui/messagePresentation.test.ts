import { describe, expect, it } from 'vitest';

import type { ChatMessage } from '@/engine/chat/chat-store';

import { presentationFor } from './messagePresentation';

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

describe('presentationFor', () => {
  it('keeps short assistant replies as bubbles', () => {
    expect(presentationFor(message({ content: 'Here is the plan.' }))).toBe('bubble');
  });

  it('switches to a document at the length threshold', () => {
    expect(presentationFor(message({ content: 'x'.repeat(600) }))).toBe('bubble');
    expect(presentationFor(message({ content: 'x'.repeat(601) }))).toBe('document');
  });

  it('treats code blocks as documents', () => {
    expect(presentationFor(message({ content: 'Try this:\n```ts\nconst a = 1;\n```' }))).toBe(
      'document'
    );
  });

  it('treats markdown tables as documents', () => {
    expect(presentationFor(message({ content: '| a | b |\n| --- | --- |\n| 1 | 2 |' }))).toBe(
      'document'
    );
  });

  it('treats long lists as documents', () => {
    const five = Array.from({ length: 5 }, (_, index) => `- item ${index}`).join('\n');
    const six = Array.from({ length: 6 }, (_, index) => `- item ${index}`).join('\n');

    expect(presentationFor(message({ content: five }))).toBe('bubble');
    expect(presentationFor(message({ content: six }))).toBe('document');
  });

  it('never turns a user message into a document', () => {
    expect(presentationFor(message({ role: 'user', content: '```code```' }))).toBe('bubble');
  });

  it('is monotonic while streaming', () => {
    const previousDocument = { streaming: true, previous: 'document' as const };

    // Even short content stays a document until the stream ends.
    expect(presentationFor(message({ content: 'ok' }), previousDocument)).toBe('document');

    // Once the stream ends it may settle back.
    expect(
      presentationFor(message({ content: 'ok' }), { streaming: false, previous: 'document' })
    ).toBe('bubble');

    // A bubble that becomes a document stays one for the rest of the stream.
    expect(
      presentationFor(message({ content: '```x```' }), { streaming: true, previous: 'bubble' })
    ).toBe('document');
  });
});
