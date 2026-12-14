import { redactSecrets } from '@/engine/permissions/redact';

export type SpeechSkipKind = 'code' | 'table' | 'url' | 'long-list';

export type SpeechPlan = {
  /** Redacted, speakable sentences in order. */
  sentences: string[];
  /** Parts that were kept as text on screen instead of being read. */
  skipped: SpeechSkipKind[];
};

const LONG_LIST_MIN = 6;
const ABBREVIATIONS = new Set([
  'mr',
  'mrs',
  'ms',
  'dr',
  'prof',
  'sr',
  'jr',
  'st',
  'vs',
  'etc',
  'e.g',
  'i.e',
]);

const LIST_LINE = /^\s*(?:[-*+]|\d+[.)])\s+/;

function formatIsoDate(year: string, month: string, day: string): string {
  const date = new Date(Date.UTC(Number(year), Number(month) - 1, Number(day)));

  if (Number.isNaN(date.getTime())) {
    return `${year}-${month}-${day}`;
  }

  return new Intl.DateTimeFormat('en-US', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC',
  }).format(date);
}

/** Light Markdown cleanup for text that will be spoken. */
export function stripMarkdown(markdown: string): string {
  return markdown
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/!\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/^#{1,6}\s+/gm, '')
    .replace(/^>\s?/gm, '')
    .replace(/[*_~`]/g, '')
    .replace(/^\s*[-*+]\s+/gm, '')
    .replace(/^\s*\d+[.)]\s+/gm, '')
    .replace(/<[^>]+>/g, ' ')
    .replace(/\|/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/** Expands the few symbols TTS reads badly. Dates and money stay recognizable. */
export function speakableText(text: string): string {
  return text
    .replace(/\b(\d{4})-(\d{2})-(\d{2})\b/g, (_match, year, month, day) =>
      formatIsoDate(year, month, day)
    )
    .replace(/\$(\d+(?:\.\d{1,2})?)/g, '$1 dollars')
    .replace(/%/g, ' percent')
    .replace(/&/g, ' and ')
    .replace(/\+/g, ' plus ')
    .replace(/=/g, ' equals ')
    .replace(/\s+/g, ' ')
    .trim();
}

function isFalseBoundary(candidate: string, buffer: string, period: number): boolean {
  const before = buffer[period - 1] ?? '';
  const after = buffer[period + 1] ?? '';

  // Decimals and version numbers: 3.5, v1.2.
  if (/\d/.test(before) && /\d/.test(after)) {
    return true;
  }

  const words = candidate.trim().split(/\s+/);
  const last = (words[words.length - 1] ?? '').replace(/[.!?]+$/, '').toLowerCase();

  // Dr. Smith, e.g. this, A. Smith.
  if (ABBREVIATIONS.has(last) || /^[a-z]$/i.test(last)) {
    return true;
  }

  return false;
}

/**
 * Streaming splitter: returns complete sentences and the partial tail.
 * Nothing is dropped: sentences plus the tail cover the input.
 */
export function takeSentences(buffer: string): { sentences: string[]; rest: string } {
  const sentences: string[] = [];
  let start = 0;

  for (let index = 0; index < buffer.length; index += 1) {
    const char = buffer[index];

    if (char !== '.' && char !== '!' && char !== '?') {
      continue;
    }

    let end = index + 1;

    while (end < buffer.length && /[.!?"')\]]/.test(buffer[end])) {
      end += 1;
    }

    if (end < buffer.length && !/\s/.test(buffer[end])) {
      index = end - 1;
      continue;
    }

    const candidate = buffer.slice(start, end);

    if (char === '.' && isFalseBoundary(candidate, buffer, index)) {
      index = end - 1;
      continue;
    }

    const sentence = candidate.trim();

    if (sentence) {
      sentences.push(sentence);
    }

    start = end;
    index = end - 1;
  }

  return { sentences, rest: buffer.slice(start).trimStart() };
}

/** Convenience splitter for a complete string. */
export function splitSentences(text: string, flush = true): string[] {
  const { sentences, rest } = takeSentences(text);

  return flush && rest ? [...sentences, rest] : sentences;
}

/**
 * Turns one assistant reply into the spoken plan. Code, tables, URLs and long
 * lists stay on screen; one short note says so.
 */
export function planSpeech(markdown: string): SpeechPlan {
  const skipped = new Set<SpeechSkipKind>();
  let text = markdown;

  if (/```/.test(text)) {
    skipped.add('code');
    text = text.replace(/```[\s\S]*?```/g, ' ');
  }

  if (/^\s*\|.*\|\s*$/m.test(text)) {
    skipped.add('table');
    text = text.replace(/^\s*\|.*\|\s*$/gm, ' ');
  }

  if (/https?:\/\/\S+|www\.\S+/i.test(text)) {
    skipped.add('url');
    text = text.replace(/https?:\/\/\S+/gi, ' ').replace(/www\.\S+/gi, ' ');
  }

  const listCount = text.split('\n').filter((line) => LIST_LINE.test(line)).length;

  if (listCount >= LONG_LIST_MIN) {
    skipped.add('long-list');
    text = text
      .split('\n')
      .filter((line) => !LIST_LINE.test(line))
      .join('\n');
  }

  const cleaned = speakableText(stripMarkdown(text));
  const sentences = splitSentences(cleaned)
    .map((sentence) => redactSecrets(sentence))
    .filter(Boolean);

  if (skipped.size > 0) {
    sentences.push('I put the details on screen.');
  }

  return { sentences, skipped: [...skipped] };
}
