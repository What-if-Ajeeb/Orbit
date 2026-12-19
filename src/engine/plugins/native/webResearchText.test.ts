import { describe, expect, it } from 'vitest';

import { boundText, diffLines, htmlToText, parseFeed } from './webResearchText';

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

describe('parseFeed', () => {
  it('reads RSS items with a filter and limit', () => {
    const xml = `<rss><channel><title>News</title>
      <item><title>Orbit ships</title><link>https://a/1</link><pubDate>Today</pubDate><description>Hello</description></item>
      <item><title>Other</title><link>https://a/2</link></item>
    </channel></rss>`;

    expect(parseFeed(xml, { limit: 5, filter: 'orbit' })).toEqual({
      title: 'News',
      items: [
        {
          title: 'Orbit ships',
          link: 'https://a/1',
          publishedAt: 'Today',
          summary: 'Hello',
        },
      ],
    });
  });

  it('reads Atom links', () => {
    const xml = `<feed><title>Atom</title><entry><title>One</title><link href="https://a/1"/><updated>Now</updated></entry></feed>`;

    expect(parseFeed(xml, { limit: 1 }).items[0]).toMatchObject({
      title: 'One',
      link: 'https://a/1',
      publishedAt: 'Now',
    });
  });
});

describe('diffLines', () => {
  it('reports added and removed lines', () => {
    expect(diffLines('a\nb', 'b\nc')).toEqual({ added: ['c'], removed: ['a'] });
  });
});
