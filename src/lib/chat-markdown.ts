/**
 * Tiny, escape-first Markdown model for chat replies.
 *
 * The input is never interpreted as HTML and no external URI is opened. Only a
 * small set of visual constructs (headings, lists, quotes, fenced code, bold,
 * italic and inline code) become styled text; everything else stays literal.
 */

export type ChatMarkdownSpan = {
  text: string;
  style?: 'bold' | 'italic' | 'code';
};

export type ChatMarkdownBlock =
  | { type: 'paragraph'; spans: ChatMarkdownSpan[] }
  | { type: 'heading'; level: 1 | 2 | 3; spans: ChatMarkdownSpan[] }
  | { type: 'list'; ordered: boolean; items: ChatMarkdownSpan[][] }
  | { type: 'quote'; spans: ChatMarkdownSpan[] }
  | { type: 'code'; language: string | null; text: string };

const INLINE_TOKEN = /(\*\*[^*\n]+\*\*|\*[^*\n]+\*|_[^_\n]+_|`[^`\n]+`)/g;

function parseInline(value: string): ChatMarkdownSpan[] {
  const spans: ChatMarkdownSpan[] = [];

  for (const token of value.split(INLINE_TOKEN)) {
    if (!token) {
      continue;
    }

    if (token.startsWith('`') && token.endsWith('`') && token.length > 2) {
      spans.push({ text: token.slice(1, -1), style: 'code' });
    } else if (token.startsWith('**') && token.endsWith('**') && token.length > 4) {
      spans.push({ text: token.slice(2, -2), style: 'bold' });
    } else if (
      ((token.startsWith('*') && token.endsWith('*')) ||
        (token.startsWith('_') && token.endsWith('_'))) &&
      token.length > 2
    ) {
      spans.push({ text: token.slice(1, -1), style: 'italic' });
    } else {
      spans.push({ text: token });
    }
  }

  return spans.length > 0 ? spans : [{ text: '' }];
}

function flushParagraph(lines: string[], blocks: ChatMarkdownBlock[]): void {
  if (lines.length === 0) {
    return;
  }

  blocks.push({ type: 'paragraph', spans: parseInline(lines.join(' ')) });
  lines.length = 0;
}

export function hasChatMarkdown(input: string): boolean {
  return /(^|\n)\s*(#{1,3}\s|[-*•]\s|\d+[.)]\s|>|```)|(\*\*[^*\n]+\*\*|\*[^*\n]+\*|_[^_\n]+_|`[^`\n]+`)/.test(
    input
  );
}

export function parseChatMarkdown(input: string): ChatMarkdownBlock[] {
  const lines = input.replace(/\r\n/g, '\n').split('\n');
  const blocks: ChatMarkdownBlock[] = [];
  const paragraph: string[] = [];
  const listItems: ChatMarkdownSpan[][] = [];
  let listOrdered = false;

  const flushList = () => {
    if (listItems.length === 0) {
      return;
    }

    blocks.push({ type: 'list', ordered: listOrdered, items: listItems.splice(0) });
  };

  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index];

    const fence = /^\s*```\s*([\w+-]*)\s*$/.exec(line);

    if (fence) {
      flushParagraph(paragraph, blocks);
      flushList();

      const code: string[] = [];
      index += 1;

      while (index < lines.length && !/^\s*```\s*$/.test(lines[index])) {
        code.push(lines[index]);
        index += 1;
      }

      blocks.push({ type: 'code', language: fence[1] || null, text: code.join('\n') });
      continue;
    }

    if (!line.trim()) {
      flushParagraph(paragraph, blocks);
      flushList();
      continue;
    }

    const heading = /^(#{1,3})\s+(.*)$/.exec(line);

    if (heading) {
      flushParagraph(paragraph, blocks);
      flushList();
      blocks.push({
        type: 'heading',
        level: heading[1].length as 1 | 2 | 3,
        spans: parseInline(heading[2]),
      });
      continue;
    }

    const unordered = /^\s*[-*•]\s+(.*)$/.exec(line);
    const ordered = /^\s*\d+[.)]\s+(.*)$/.exec(line);

    const marker = unordered ?? ordered;

    if (marker) {
      flushParagraph(paragraph, blocks);
      const isOrdered = Boolean(ordered);

      if (listItems.length > 0 && listOrdered !== isOrdered) {
        flushList();
      }

      listOrdered = isOrdered;
      listItems.push(parseInline(marker[1]));
      continue;
    }

    flushList();

    const quote = /^>\s?(.*)$/.exec(line);

    if (quote) {
      flushParagraph(paragraph, blocks);
      blocks.push({ type: 'quote', spans: parseInline(quote[1]) });
      continue;
    }

    paragraph.push(line.trim());
  }

  flushParagraph(paragraph, blocks);
  flushList();

  return blocks;
}
