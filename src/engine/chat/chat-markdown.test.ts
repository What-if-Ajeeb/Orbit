import { describe, expect, it } from 'vitest';

import { hasChatMarkdown, parseChatMarkdown } from '@/engine/chat/chat-markdown';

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

  it('parses safe links without opening raw HTML or unsafe schemes', () => {
    const blocks = parseChatMarkdown('Read [the docs](https://example.com/docs) now.');

    expect(blocks[0]).toMatchObject({
      type: 'paragraph',
      spans: [
        { text: 'Read ' },
        { text: 'the docs', style: 'link', url: 'https://example.com/docs' },
        { text: ' now.' },
      ],
    });
    expect(hasChatMarkdown('[docs](https://example.com)')).toBe(true);
  });

  it('does not turn links inside inline code into actions', () => {
    const blocks = parseChatMarkdown('Use `[docs](https://example.com)` here.');

    expect(blocks[0]).toEqual({
      type: 'paragraph',
      spans: [
        { text: 'Use ' },
        { text: '[docs](https://example.com)', style: 'code' },
        { text: ' here.' },
      ],
    });
  });

  it('parses simple pipe tables', () => {
    const blocks = parseChatMarkdown(
      '| Step | Status |\n| --- | --- |\n| Draft | Done |\n| Review | Pending |'
    );

    expect(blocks).toEqual([
      {
        type: 'table',
        header: [[{ text: 'Step' }], [{ text: 'Status' }]],
        rows: [
          [[{ text: 'Draft' }], [{ text: 'Done' }]],
          [[{ text: 'Review' }], [{ text: 'Pending' }]],
        ],
      },
    ]);
    expect(hasChatMarkdown('| A | B |\n| --- | --- |')).toBe(true);
  });

  it('detects markdown without treating every URL as markup', () => {
    expect(hasChatMarkdown('Read https://example.com')).toBe(false);
    expect(hasChatMarkdown('Use **bold** here')).toBe(true);
  });
});
