import { describe, expect, it } from 'vitest';

import { extractText } from './textExtract';

describe('extractText', () => {
  it('extracts HTML text, links and tables', () => {
    const result = extractText(
      '<html><body><h1>Title</h1><script>bad()</script><p>Hello &amp; bye</p><a href="https://a.example">A</a><table><tr><td>one</td><td>two</td></tr></table></body></html>',
      'auto'
    );

    expect(result.format).toBe('html');
    expect(result.text).toContain('Title');
    expect(result.text).toContain('Hello & bye');
    expect(result.text).not.toContain('bad()');
    expect(result.links).toContain('https://a.example');
    expect(result.tables[0]).toEqual([['one', 'two']]);
  });

  it('extracts Markdown links and tables', () => {
    const result = extractText(
      '# Head\n\n[Doc](https://docs.example/x)\n\n| a | b |\n| --- | --- |\n| 1 | 2 |',
      'markdown'
    );

    expect(result.text).toContain('Head');
    expect(result.text).toContain('Doc');
    expect(result.links).toContain('https://docs.example/x');
    expect(result.tables[0]).toEqual([
      ['a', 'b'],
      ['1', '2'],
    ]);
  });

  it('handles XML and truncation', () => {
    const result = extractText('<root><item>Hello</item></root>', 'xml', 5);
    expect(result.format).toBe('xml');
    expect(result.text).toBe('Hello');
    expect(result.truncated).toBe(false);
  });
});
