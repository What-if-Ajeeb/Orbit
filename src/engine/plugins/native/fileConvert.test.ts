import { describe, expect, it } from 'vitest';

import { convertFileContent, csvToJson, jsonToCsv, parseCsv } from './fileConvert';

describe('file conversion', () => {
  it('round-trips CSV and JSON', () => {
    const csv = 'name,note\nMaya,"hello, world"\n';
    expect(csvToJson(csv)).toEqual([{ name: 'Maya', note: 'hello, world' }]);
    expect(parseCsv(csv)).toEqual([
      ['name', 'note'],
      ['Maya', 'hello, world'],
    ]);
    expect(jsonToCsv(csvToJson(csv))).toBe('name,note\nMaya,"hello, world"');
  });

  it('converts JSON to Markdown and HTML', () => {
    expect(convertFileContent('{"a":1}', 'json', 'markdown')).toContain('```json');
    expect(convertFileContent('{"a":1}', 'json', 'html')).toContain('<pre>');
  });

  it('extracts HTML and Markdown text', () => {
    expect(convertFileContent('<p>Hello</p>', 'html', 'text')).toBe('Hello');
    expect(convertFileContent('# Hello', 'markdown', 'text')).toBe('Hello');
  });

  it('rejects invalid JSON and oversized input', () => {
    expect(() => convertFileContent('{nope', 'json', 'csv')).toThrow();
    expect(() => convertFileContent('x'.repeat(100_001), 'text', 'json')).toThrow(/too large/);
  });
});
