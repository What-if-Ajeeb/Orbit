import { describe, expect, it } from 'vitest';

import { hasChatMarkdown, parseChatMarkdown } from './chat-markdown';

describe('chat markdown', () => {
  it('keeps raw HTML and links literal instead of interpreting them', () => {
    const content = '<script>alert(1)</script> [site](javascript:alert(1))';
    const blocks = parseChatMarkdown(content);

    expect(blocks).toHaveLength(1);
    expect(blocks[0]).toEqual({
      type: 'paragraph',
      spans: [{ text: content }],
    });
    expect(hasChatMarkdown(content)).toBe(false);
  });

  it('parses only the supported visual constructs', () => {
    const blocks = parseChatMarkdown(
      '# Heading\nUse **bold**, *italic* and `code`.\n\n- one\n- two\n\n> quote\n\n```ts\nconst x = 1 < 2;\n```'
    );

    expect(blocks.map((block) => block.type)).toEqual([
      'heading',
      'paragraph',
      'list',
      'quote',
      'code',
    ]);
    expect(blocks[0]).toMatchObject({ level: 1, spans: [{ text: 'Heading' }] });
    expect(blocks[1]).toMatchObject({
      spans: [
        { text: 'Use ' },
        { text: 'bold', style: 'bold' },
        { text: ', ' },
        { text: 'italic', style: 'italic' },
        { text: ' and ' },
        { text: 'code', style: 'code' },
        { text: '.' },
      ],
    });
    expect(blocks[2]).toMatchObject({ ordered: false, items: [[{ text: 'one' }], [{ text: 'two' }]] });
    expect(blocks[4]).toMatchObject({ language: 'ts', text: 'const x = 1 < 2;' });
  });

  it('detects markdown without treating every URL as markup', () => {
    expect(hasChatMarkdown('Read https://example.com')).toBe(false);
    expect(hasChatMarkdown('Use **bold** here')).toBe(true);
  });
});
