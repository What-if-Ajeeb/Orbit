const ENTITIES: Record<string, string> = {
  amp: '&',
  apos: "'",
  gt: '>',
  lt: '<',
  nbsp: ' ',
  quot: '"',
};

/** Small, bounded HTML-to-text pass. No scripts, styles or tags survive. */
export function htmlToText(html: string): string {
  return html
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(?:p|div|li|tr|h[1-6])>/gi, '\n')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&([a-z]+);/gi, (match, name: string) => ENTITIES[name.toLowerCase()] ?? match)
    .replace(/&#(\d+);/g, (_match, code: string) => String.fromCharCode(Number(code)))
    .replace(/[ \t]+/g, ' ')
    .replace(/\n[ \t]+/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

/** Caps a response so one page cannot flood the turn context. */
export function boundText(text: string, maxChars: number): { text: string; truncated: boolean } {
  if (text.length <= maxChars) {
    return { text, truncated: false };
  }

  return { text: text.slice(0, maxChars), truncated: true };
}

export type FeedItem = {
  title: string;
  link: string;
  publishedAt: string;
  summary: string;
};

function tag(block: string, name: string): string {
  const match = new RegExp(`<${name}[^>]*>([\\s\\S]*?)</${name}>`, 'i').exec(block);
  return match ? htmlToText(match[1]) : '';
}

function atomLink(block: string): string {
  const match = /<link\b[^>]*href=["']([^"']+)["'][^>]*>/i.exec(block);
  return match ? match[1].trim() : '';
}

/** Minimal RSS 2.0 / Atom reader. No XML entities beyond the text helper. */
export function parseFeed(
  xml: string,
  options: { limit: number; filter?: string }
): { title: string; items: FeedItem[] } {
  const channelTitle =
    tag(xml, 'title') || (/<feed\b/i.test(xml) ? 'Atom feed' : 'RSS feed');
  const blocks = [...xml.matchAll(/<(item|entry)\b[\s\S]*?<\/\1>/gi)].map(
    (match) => match[0]
  );
  const filter = options.filter?.trim().toLowerCase();
  const items: FeedItem[] = [];

  for (const block of blocks) {
    const item: FeedItem = {
      title: tag(block, 'title') || 'Untitled',
      link: tag(block, 'link') || atomLink(block),
      publishedAt: tag(block, 'pubDate') || tag(block, 'published') || tag(block, 'updated'),
      summary: tag(block, 'description') || tag(block, 'summary') || tag(block, 'content'),
    };

    if (
      filter &&
      !`${item.title} ${item.summary}`.toLowerCase().includes(filter)
    ) {
      continue;
    }

    items.push(item);

    if (items.length >= options.limit) {
      break;
    }
  }

  return { title: channelTitle, items };
}

/** Small line diff for page monitoring. */
export function diffLines(
  previous: string,
  next: string,
  limit = 8
): { added: string[]; removed: string[] } {
  const before = new Set(previous.split('\n').map((line) => line.trim()).filter(Boolean));
  const after = new Set(next.split('\n').map((line) => line.trim()).filter(Boolean));

  return {
    added: [...after].filter((line) => !before.has(line)).slice(0, limit),
    removed: [...before].filter((line) => !after.has(line)).slice(0, limit),
  };
}
