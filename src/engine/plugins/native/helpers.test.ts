import { describe, expect, it } from 'vitest';

import { readString } from './helpers';

describe('readString', () => {
  it('rejects empty required values by default', () => {
    expect(() => readString({ value: '   ' }, 'value', { required: true })).toThrow(
      /must not be empty/
    );
  });

  it('allows empty content when allowEmpty is set with trim disabled', () => {
    expect(
      readString({ content: '' }, 'content', {
        required: true,
        trim: false,
        allowEmpty: true,
      })
    ).toBe('');
    expect(
      readString({ content: '   ' }, 'content', {
        required: true,
        trim: false,
        allowEmpty: true,
      })
    ).toBe('   ');
  });

  it('still enforces maxLength on empty-allowed content', () => {
    expect(() =>
      readString({ content: 'abcd' }, 'content', {
        required: true,
        trim: false,
        allowEmpty: true,
        maxLength: 3,
      })
    ).toThrow(/at most 3/);
  });
});
