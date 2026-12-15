import { describe, expect, it } from 'vitest';

import {
  planSpeech,
  speakableText,
  splitSentences,
  StreamingSpeechSplitter,
  stripMarkdown,
  takeSentences,
} from './speechText';

function normalize(value: string): string {
  return value.replace(/\s+/g, ' ').trim();
}

describe('stripMarkdown', () => {
  it.each([
    ['# Title\n\n**Bold** and _quiet_', 'Title Bold and quiet'],
    ['[Docs](https://example.com) and `code`', 'Docs and code'],
    ['> quote\n\n- one\n- two', 'quote one two'],
  ])('cleans %s', (input, expected) => {
    expect(stripMarkdown(input)).toBe(expected);
  });
});

describe('speakableText', () => {
  it('expands dates, money and symbols', () => {
    expect(speakableText('Due 2026-12-05 for $3.50 (50%)')).toBe(
      'Due December 5, 2026 for 3.50 dollars (50 percent)'
    );
    expect(speakableText('A & B + C = D')).toBe('A and B plus C equals D');
  });
});

describe('takeSentences', () => {
  it('keeps a partial sentence as the tail', () => {
    expect(takeSentences('Hello wor')).toEqual({ sentences: [], rest: 'Hello wor' });
    expect(takeSentences('First. Second')).toEqual({
      sentences: ['First.'],
      rest: 'Second',
    });
  });

  it('does not split abbreviations, decimals or times', () => {
    expect(splitSentences('Dr. Smith stayed. Then he left.')).toEqual([
      'Dr. Smith stayed.',
      'Then he left.',
    ]);
    expect(splitSentences('It costs 3.5 dollars. Done.')).toEqual([
      'It costs 3.5 dollars.',
      'Done.',
    ]);
    expect(splitSentences('Meet at 5:48. Bring notes.')).toEqual([
      'Meet at 5:48.',
      'Bring notes.',
    ]);
  });

  it('does not split inside a URL', () => {
    expect(splitSentences('Open https://example.com/a.b. Then close.')).toEqual([
      'Open https://example.com/a.b.',
      'Then close.',
    ]);
  });

  it('never loses or duplicates text (seeded property cases)', () => {
    const fragments = [
      'Hello world. ',
      'Dr. Smith stayed. ',
      'Cost 3.5 dollars. ',
      'Meet at 5:48. ',
      'Visit https://example.com/a.b. ',
      'Really? ',
      'Yes! ',
      'A partial thought without an end',
    ];
    let seed = 42;

    function next(): number {
      seed = (seed * 1_103_515_245 + 12_345) % 2_147_483_648;
      return seed / 2_147_483_648;
    }

    for (let run = 0; run < 100; run += 1) {
      const input = Array.from({ length: 5 }, () => fragments[Math.floor(next() * fragments.length)]).join('');
      const { sentences, rest } = takeSentences(input);

      expect(normalize(`${sentences.join(' ')} ${rest}`)).toBe(normalize(input));
      expect(sentences.every((sentence) => sentence.length > 0)).toBe(true);

      let cursor = 0;
      for (const sentence of sentences) {
        const found = input.indexOf(sentence, cursor);
        expect(found).toBeGreaterThanOrEqual(cursor);
        cursor = found + sentence.length;
      }
    }
  });
});

describe('StreamingSpeechSplitter', () => {
  function stream(chunks: string[]): string[] {
    const splitter = new StreamingSpeechSplitter();
    const out = chunks.flatMap((chunk) => splitter.push(chunk));
    return [...out, ...splitter.flush()];
  }

  it('never speaks half a code fence', () => {
    const out = stream([
      'Before.\n``',
      '`\nconst secret = 1;\n``',
      '`\nAfter.',
    ]).join(' ');

    expect(out).toContain('Before.');
    expect(out).toContain('After.');
    expect(out).not.toContain('secret');
    expect(out).toContain('I put the details on screen.');
  });

  it('drops a table row split across chunks', () => {
    const out = stream(['Intro.\n| A |', ' B |\nOutro.']).join(' ');

    expect(out).toContain('Intro.');
    expect(out).toContain('Outro.');
    expect(out).not.toContain('A');
    expect(out).toContain('I put the details on screen.');
  });

  it('redacts a secret split across chunks', () => {
    const out = stream(['Key sk-abc', 'defghijklmnop done.']).join(' ');

    expect(out).not.toContain('sk-abcdefghijklmnop');
    expect(out).toContain('[key redacted]');
  });

  it('drops an unclosed fence and says the details are on screen', () => {
    const out = stream(['Before.\n```\nsecret code']).join(' ');

    expect(out).toContain('Before.');
    expect(out).not.toContain('secret code');
    expect(out).toContain('I put the details on screen.');
  });

  it('drops an unclosed inline-code run', () => {
    const out = stream(['Before `half an inline code']).join(' ');

    expect(out).toContain('Before');
    expect(out).not.toContain('half an inline code');
    expect(out).toContain('I put the details on screen.');
  });

  it('keeps every plain sentence once across random chunk sizes', () => {
    const fragments = [
      'Hello world. ',
      'Dr. Smith stayed. ',
      'Cost 3.5 dollars. ',
      'Meet at 5:48. ',
      'Really? ',
      'Yes! ',
      'A partial thought without an end',
    ];
    let seed = 7;

    function next(): number {
      seed = (seed * 1_103_515_245 + 12_345) % 2_147_483_648;
      return seed / 2_147_483_648;
    }

    for (let run = 0; run < 80; run += 1) {
      const text = Array.from(
        { length: 4 },
        () => fragments[Math.floor(next() * fragments.length)]
      ).join('');
      const expected = splitSentences(speakableText(stripMarkdown(text)));
      const chunks: string[] = [];

      for (let index = 0; index < text.length; ) {
        const size = 1 + Math.floor(next() * 7);
        chunks.push(text.slice(index, index + size));
        index += size;
      }

      expect(stream(chunks)).toEqual(expected);
    }
  });
});

describe('planSpeech', () => {
  it('keeps code, tables, URLs and long lists on screen', () => {
    const markdown = [
      'Here is the summary.',
      '```ts',
      'const x = 1;',
      '```',
      '| A | B |',
      '| --- | --- |',
      '| 1 | 2 |',
      'See https://example.com.',
      '- one',
      '- two',
      '- three',
      '- four',
      '- five',
      '- six',
    ].join('\n');

    const plan = planSpeech(markdown);

    expect(plan.skipped).toEqual(
      expect.arrayContaining(['code', 'table', 'url', 'long-list'])
    );
    expect(plan.sentences).toContain('I put the details on screen.');
    expect(plan.sentences.join(' ')).not.toContain('const x');
    expect(plan.sentences.join(' ')).not.toContain('https://');
  });

  it('redacts secrets before they can be spoken', () => {
    const plan = planSpeech('Your key is sk-abcdefghijklmnop.');

    expect(plan.sentences.join(' ')).not.toContain('sk-abcdefghijklmnop');
    expect(plan.sentences.join(' ')).toContain('[key redacted]');
  });
});
