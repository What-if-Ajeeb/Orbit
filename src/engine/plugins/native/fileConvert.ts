import { extractText } from './textExtract';

export type FileFormat = 'json' | 'csv' | 'text' | 'markdown' | 'html';

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

export function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let quoted = false;

  for (let index = 0; index < text.length; index += 1) {
    const char = text[index];

    if (quoted) {
      if (char === '"' && text[index + 1] === '"') {
        cell += '"';
        index += 1;
      } else if (char === '"') {
        quoted = false;
      } else {
        cell += char;
      }
      continue;
    }

    if (char === '"') {
      quoted = true;
    } else if (char === ',') {
      row.push(cell);
      cell = '';
    } else if (char === '\n') {
      row.push(cell);
      rows.push(row);
      row = [];
      cell = '';
    } else if (char !== '\r') {
      cell += char;
    }
  }

  if (cell.length > 0 || row.length > 0) {
    row.push(cell);
    rows.push(row);
  }

  return rows.filter((entry) => entry.some((value) => value.length > 0));
}

function csvCell(value: unknown): string {
  const text = value === null || value === undefined ? '' : String(value);
  return /[",\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

export function jsonToCsv(value: unknown): string {
  const rows = Array.isArray(value) ? value : [value];

  if (
    rows.length === 0 ||
    !rows.every((row) => row && typeof row === 'object' && !Array.isArray(row))
  ) {
    throw new Error('JSON to CSV needs an object or an array of objects.');
  }

  const objects = rows as Record<string, unknown>[];
  const keys = [...new Set(objects.flatMap((row) => Object.keys(row)))];
  return [keys, ...objects.map((row) => keys.map((key) => row[key]))]
    .map((row) => row.map(csvCell).join(','))
    .join('\n');
}

export function csvToJson(csv: string): Record<string, string>[] {
  const [header, ...rows] = parseCsv(csv);

  if (!header || header.length === 0) {
    throw new Error('CSV is empty.');
  }

  return rows.map((row) =>
    Object.fromEntries(header.map((key, index) => [key, row[index] ?? '']))
  );
}

/** Text-only conversion. Binary office formats are intentionally rejected. */
export function convertFileContent(
  content: string,
  from: FileFormat,
  to: FileFormat
): string {
  if (content.length > 100_000) {
    throw new Error('content is too large.');
  }
  if (from === to) return content;

  if (from === 'json') {
    const value = JSON.parse(content) as unknown;

    if (to === 'csv') return jsonToCsv(value);

    const pretty = JSON.stringify(value, null, 2);
    if (to === 'html') return `<pre>${escapeHtml(pretty)}</pre>`;
    if (to === 'markdown') return `\`\`\`json\n${pretty}\n\`\`\``;
    return pretty;
  }

  if (from === 'csv') {
    const rows = parseCsv(content);

    if (to === 'json') return JSON.stringify(csvToJson(content), null, 2);
    if (to === 'markdown') {
      return rows.map((row) => `| ${row.join(' | ')} |`).join('\n');
    }
    if (to === 'html') {
      return `<table>${rows
        .map((row) => `<tr>${row.map((cell) => `<td>${escapeHtml(cell)}</td>`).join('')}</tr>`)
        .join('')}</table>`;
    }
    return rows.map((row) => row.join('\t')).join('\n');
  }

  const plain = extractText(
    content,
    from === 'html' ? 'html' : from === 'markdown' ? 'markdown' : 'auto'
  ).text;

  if (to === 'json') return JSON.stringify({ text: plain }, null, 2);
  if (to === 'html') return `<pre>${escapeHtml(plain)}</pre>`;
  return plain;
}
