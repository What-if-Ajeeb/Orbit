import type { ArtifactType } from '@/engine/artifacts/types';

export type ArtifactPreview =
  | { kind: 'text'; lines: string[] }
  | { kind: 'code'; lines: string[] }
  | { kind: 'bars'; values: number[] }
  | { kind: 'graphic' };

const MAX_LINES = 3;
const MAX_BARS = 6;
const MIN_BARS = 3;
const NUMBER = /^-?\d+(?:\.\d+)?$/;

function normalizedLines(content: string): string[] {
  return content.replace(/\r\n/g, '\n').split('\n');
}

function textLine(line: string): string {
  const table = line.includes('|')
    ? line
        .replace(/^\s*\|/, '')
        .replace(/\|\s*$/, '')
        .split('|')
        .map((cell) => cell.trim())
        .filter(Boolean)
        .join(' ')
    : line;

  return table
    .replace(/^#{1,6}\s+/, '')
    .replace(/^[-*+]\s+/, '')
    .replace(/[*_`>]/g, '')
    .trim();
}

function previewLines(content: string, clean: (line: string) => string): string[] {
  return normalizedLines(content)
    .map(clean)
    .filter((line) => line.length > 0 && !/^[\s:|-]+$/.test(line))
    .slice(0, MAX_LINES);
}

function stripHtml(content: string): string {
  return content
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/\s+/g, ' ');
}

/** Numeric cells from simple tables or `label: 12` lines, capped for a tiny chart. */
function barValues(content: string): number[] {
  const values: number[] = [];

  for (const raw of normalizedLines(content)) {
    const line = raw.trim();
    if (!line) continue;

    const cells = line
      .split('|')
      .map((cell) => cell.trim())
      .filter(Boolean);

    if (cells.length > 1) {
      for (const cell of cells) {
        if (NUMBER.test(cell)) values.push(Number(cell));
      }
      continue;
    }

    const match = /^(?:[-*]\s*)?(?:[^:]+:\s*)?(-?\d+(?:\.\d+)?)$/.exec(line);
    if (match) values.push(Number(match[1]));
  }

  const usable = values.filter((value) => Number.isFinite(value) && value >= 0).slice(0, MAX_BARS);
  return usable.length === Math.min(values.length, MAX_BARS) ? usable : [];
}

/** One small, static preview derived only from the artifact type and content. */
export function artifactPreview(type: ArtifactType, content: string): ArtifactPreview {
  if (type === 'svg') {
    return { kind: 'graphic' };
  }

  if (type === 'code') {
    return { kind: 'code', lines: previewLines(content, (line) => line.trimEnd()) };
  }

  const text = type === 'html' ? stripHtml(content) : content;
  const values = barValues(text);

  if (values.length >= MIN_BARS && Math.max(...values) > 0) {
    return { kind: 'bars', values };
  }

  return { kind: 'text', lines: previewLines(text, textLine) };
}
