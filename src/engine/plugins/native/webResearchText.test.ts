import { describe, expect, it } from 'vitest';

import { boundText, htmlToText } from './webResearchText';

describe('htmlToText', () => {
  it('keeps readable text and drops scripts, styles and tags', () => {
    const text = htmlToText(
      '<h1>Title</h1><script>alert(1)</script><style>.x{}</style><p>Hello &amp; welcome.</p>'
    );

    expect(text).toContain('Title');
    expect(text).toContain('Hello & welcome.');
    expect(text).not.toContain('<');
    expect(text).not.toContain('alert(1)');
    expect(text).not.toContain('.x{}');
  });
});

describe('boundText', () => {
  it('caps long text', () => {
    expect(boundText('12345', 3)).toEqual({ text: '123', truncated: true });
    expect(boundText('123', 3)).toEqual({ text: '123', truncated: false });
  });
});
