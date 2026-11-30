/**
 * Tiny, escape-first Markdown model for chat replies.
 *
 * The input is never interpreted as HTML. Only a small set of visual constructs
 * (headings, lists, quotes, fenced code, safe http(s)/mailto links, simple
 * tables, bold, italic and inline code) become styled text; everything else
 * stays literal.
 */

export type ChatMarkdownSpan = {
  text: string;
  style?: 'bold' | 'italic' | 'code' | 'link';
  url?: string;
};

export type ChatMarkdownBlock =
  | { type: 'paragraph'; spans: ChatMarkdownSpan[] }
  | { type: 'heading'; level: 1 | 2 | 3; spans: ChatMarkdownSpan[] }
  | { type: 'list'; ordered: boolean; items: ChatMarkdownSpan[][] }
  | { type: 'quote'; spans: ChatMarkdownSpan[] }
  | { type: 'code'; language: string | null; text: string }
  | { type: 'table'; header: ChatMarkdownSpan[][]; rows: ChatMarkdownSpan[][][] };

const SAFE_LINK = /^\[([^\]\n]+)\]\(((?:https?:\/\/|mailto:)[^)\s]+)\)$/;
const INLINE_TOKEN =
  /(\[[^\]\n]+\]\((?:https?:\/\/|mailto:)[^)\s]+\)|\*\*[^*\n]+\*\*|\*[^*\n]+\*|_[^_\n]+_|`[^`\n]+`)/g;

function parseInline(value: string): ChatMarkdownSpan[] {
  const spans: ChatMarkdownSpan[] = [];

  for (const token of value.split(INLINE_TOKEN)) {
    if (!token) {
      continue;
    }

    const link = SAFE_LINK.exec(token);

    if (link) {
      spans.push({ text: link[1], style: 'link', url: link[2] });
    } else if (token.startsWith('`') && token.endsWith('`') && token.length > 2) {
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

const TABLE_ROW = /^\s*\|(.+)\|\s*$/;
const TABLE_SEPARATOR = /^\s*\|(?:\s*:?-{3,}:?\s*\|)+\s*$/;

function splitTableRow(line: string): string[] {
  return line
    .trim()
    .replace(/^\|/, '')
    .replace(/\|$/, '')
    .split('|')
    .map((cell) => cell.trim());
}

export function hasChatMarkdown(input: string): boolean {
  return /(^|\n)\s*(#{1,3}\s|[-*•]\s|\d+[.)]\s|>|```)|(\*\*[^*\n]+\*\*|\*[^*\n]+\*|_[^_\n]+_|`[^`\n]+`)|\[[^\]\n]+\]\((?:https?:\/\/|mailto:)|(^|\n)\s*\|.*\|\s*\n\s*\|/.test(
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

    if (
      TABLE_ROW.test(line) &&
      index + 1 < lines.length &&
      TABLE_SEPARATOR.test(lines[index + 1])
    ) {
      flushParagraph(paragraph, blocks);
      flushList();

      const header = splitTableRow(line).map((cell) => parseInline(cell));
      const rows: ChatMarkdownSpan[][][] = [];
      index += 2;

      while (index < lines.length && TABLE_ROW.test(lines[index])) {
        rows.push(splitTableRow(lines[index]).map((cell) => parseInline(cell)));
        index += 1;
      }

      index -= 1;
      blocks.push({ type: 'table', header, rows });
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
