export type ExtractFormat = 'auto' | 'html' | 'xml' | 'markdown';

export type ExtractedText = {
  format: Exclude<ExtractFormat, 'auto'>;
  text: string;
  truncated: boolean;
  links: string[];
  tables: string[][][];
};

const ENTITIES: Record<string, string> = {
  amp: '&',
  apos: "'",
  gt: '>',
  lt: '<',
  nbsp: ' ',
  quot: '"',
};

function decodeEntities(value: string): string {
  return value
    .replace(/&([a-z]+);/gi, (match, name: string) => ENTITIES[name.toLowerCase()] ?? match)
    .replace(/&#(\d+);/g, (_match, code: string) => String.fromCharCode(Number(code)));
}

function stripMarkup(value: string): string {
  return decodeEntities(
    value
      .replace(/<script[\s\S]*?<\/script>/gi, ' ')
      .replace(/<style[\s\S]*?<\/style>/gi, ' ')
      .replace(/<br\s*\/?>/gi, '\n')
      .replace(/<\/(?:p|div|li|tr|h[1-6]|section|article)>/gi, '\n')
      .replace(/<[^>]+>/g, ' ')
  )
    .replace(/[ \t]+/g, ' ')
    .replace(/\n[ \t]+/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function markdownToText(value: string): string {
  return value
    .replace(/!\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/^#{1,6}\s+/gm, '')
    .replace(/^\s*>\s?/gm, '')
    .replace(/[*_~`]/g, '')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function detectFormat(value: string): Exclude<ExtractFormat, 'auto'> {
  if (/<html\b|<body\b|<div\b|<p\b/i.test(value)) return 'html';
  if (/<\?xml\b|<rss\b|<feed\b|<root\b/i.test(value)) return 'xml';
  return 'markdown';
}

function uniqueLinks(value: string): string[] {
  const found = [
    ...value.matchAll(/https?:\/\/[^\s)"'<>]+/g),
    ...[...value.matchAll(/\]\((https?:\/\/[^)]+)\)/g)].map((match) => [match[1]]),
  ].map((match) => match[0].replace(/[).,]+$/, ''));

  return [...new Set(found)].slice(0, 100);
}

function markdownTables(value: string): string[][][] {
  const tables: string[][][] = [];
  let current: string[][] = [];

  const flush = () => {
    if (current.length > 0) tables.push(current);
    current = [];
  };

  for (const line of value.split('\n')) {
    const trimmed = line.trim();
    if (!trimmed.startsWith('|')) {
      flush();
      continue;
    }
    if (/^\|[\s:|-]+\|$/.test(trimmed)) continue;
    const cells = trimmed.replace(/^\|/, '').replace(/\|$/, '').split('|').map((cell) => cell.trim());
    current.push(cells);
  }
  flush();
  return tables;
}

function markupTables(value: string): string[][][] {
  return [...value.matchAll(/<table\b[\s\S]*?<\/table>/gi)].map((table) =>
    [...table[0].matchAll(/<tr\b[\s\S]*?<\/tr>/gi)].map((row) =>
      [...row[0].matchAll(/<t[dh]\b[^>]*>([\s\S]*?)<\/t[dh]>/gi)].map((cell) =>
        stripMarkup(cell[1])
      )
    )
  );
}

export function extractText(
  raw: string,
  format: ExtractFormat = 'auto',
  maxChars = 10_000
): ExtractedText {
  const content = raw.slice(0, 50_000);
  const chosen = format === 'auto' ? detectFormat(content) : format;
  const text = chosen === 'markdown' ? markdownToText(content) : stripMarkup(content);
  const tables = chosen === 'markdown' ? markdownTables(content) : markupTables(content);

  return {
    format: chosen,
    text: text.slice(0, maxChars),
    truncated: text.length > maxChars,
    links: uniqueLinks(content),
    tables: tables.slice(0, 20),
  };
}
