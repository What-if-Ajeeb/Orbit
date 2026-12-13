import { describe, expect, it } from 'vitest';

import { artifactPreview } from './artifactPreview';

describe('artifactPreview', () => {
  it('shows the first clean lines of a document', () => {
    expect(artifactPreview('markdown', '# Plan\n\n- First step\n- Second step\n- Third step')).toEqual(
      {
        kind: 'text',
        lines: ['Plan', 'First step', 'Second step'],
      }
    );
  });

  it('keeps code as code and caps it at three lines', () => {
    expect(artifactPreview('code', 'const a = 1;\nconst b = 2;\n\nconst c = 3;\nconst d = 4;')).toEqual(
      {
        kind: 'code',
        lines: ['const a = 1;', 'const b = 2;', 'const c = 3;'],
      }
    );
  });

  it('strips html tags for a readable preview', () => {
    expect(artifactPreview('html', '<h1>Hello</h1><p>World &amp; friends</p>')).toEqual({
      kind: 'text',
      lines: ['Hello World & friends'],
    });
  });

  it('draws bars from declarative table numbers', () => {
    expect(
      artifactPreview('markdown', '| Month | Value |\n| --- | --- |\n| Jan | 10 |\n| Feb | 20 |\n| Mar | 30 |')
    ).toEqual({ kind: 'bars', values: [10, 20, 30] });
  });

  it('falls back to text when there are too few numbers', () => {
    expect(artifactPreview('markdown', '| Month | Value |\n| Jan | 10 |\n| Feb | 20 |')).toEqual({
      kind: 'text',
      lines: ['Month Value', 'Jan 10', 'Feb 20'],
    });
  });

  it('uses a graphic placeholder for svg', () => {
    expect(artifactPreview('svg', '<svg><circle /></svg>')).toEqual({ kind: 'graphic' });
  });
});
