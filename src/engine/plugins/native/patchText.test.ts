import { describe, expect, it } from 'vitest';

import { applyPatch, patchPreview } from './patchText';

describe('applyPatch', () => {
  it('applies unique edits and returns a diff', () => {
    const result = applyPatch('one\ntwo\nthree', [{ old: 'two', new: 'TWO' }]);

    expect(result.next).toBe('one\nTWO\nthree');
    expect(result.diff).toContain('-two');
    expect(result.diff).toContain('+TWO');
    expect(result.editsApplied).toBe(1);
  });

  it('refuses missing or duplicated targets', () => {
    expect(() => applyPatch('a', [{ old: 'b', new: 'c' }])).toThrow(/0 times/);
    expect(() => applyPatch('a a', [{ old: 'a', new: 'b' }])).toThrow(/2 times/);
  });

  it('rejects empty and oversized edit lists', () => {
    expect(() => applyPatch('a', [])).toThrow(/1-20/);
    expect(() => applyPatch('a', Array.from({ length: 21 }, () => ({ old: 'a', new: 'b' })))).toThrow(
      /1-20/
    );
  });

  it('previews no-op and changed blocks', () => {
    expect(patchPreview('same', 'same')).toBe('No changes.');
    expect(patchPreview('a\nb\nc', 'a\nB\nc')).toContain('@@ -2,1 +2,1 @@');
  });
});
