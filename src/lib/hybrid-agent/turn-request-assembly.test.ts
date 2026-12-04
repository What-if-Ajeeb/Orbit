import { describe, expect, it } from 'vitest';

import type { LlmToolDefinition } from '../ai/types';
import type { RuntimeHistoryItem } from '../agent-runtime/types';

import { assembleTurnMessages, assembleTurnTools } from './turn-request-assembly';

const tool = (name: string): LlmToolDefinition => ({
  name,
  description: name,
  parameters: { type: 'object', properties: {} },
});

describe('turn request assembly', () => {
  it('builds a valid provider transcript with empty toolCalls on assistant history', () => {
    const history: RuntimeHistoryItem[] = [
      { role: 'user', content: 'hi' },
      { role: 'assistant', content: 'hello' },
    ];

    expect(assembleTurnMessages({ system: 'system', history })).toEqual([
      { role: 'system', content: 'system' },
      { role: 'user', content: 'hi' },
      { role: 'assistant', content: 'hello', toolCalls: [] },
    ]);
  });

  it('keeps attachment-only user turns non-empty', () => {
    const history: RuntimeHistoryItem[] = [
      {
        role: 'user',
        content: '',
        attachments: [{ name: 'photo.png', kind: 'image', mimeType: 'image/png', data: 'abc' }],
      },
    ];

    const messages = assembleTurnMessages({ system: 's', history });
    expect(messages[1]).toMatchObject({
      role: 'user',
      content: '[Attached image: photo.png]',
    });
  });

  it('limits history to the newest messages', () => {
    const history: RuntimeHistoryItem[] = Array.from({ length: 25 }, (_, index) => ({
      role: index % 2 === 0 ? ('user' as const) : ('assistant' as const),
      content: `m${index}`,
    }));

    const messages = assembleTurnMessages({ system: 's', history, maxMessages: 3 });
    expect(messages).toHaveLength(4);
    expect(messages[1]).toMatchObject({ content: 'm22' });
    expect(messages[3]).toMatchObject({ content: 'm24' });
  });

  it('applies allowed-tool and web-search filters', () => {
    const tools = [tool('a'), tool('b'), tool('web_search')];

    expect(
      assembleTurnTools({
        tools,
        allowedTool: (name) => name !== 'b',
        webSearchDisabled: true,
        webSearchToolName: 'web_search',
      }).map((item) => item.name)
    ).toEqual(['a']);
  });
});
