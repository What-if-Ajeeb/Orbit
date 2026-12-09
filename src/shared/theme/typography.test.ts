import { describe, expect, it, vi } from 'vitest';

import { fonts, typography } from './theme';

vi.mock('react-native', () => ({
  Platform: {
    OS: 'ios',
    select: (options: Record<string, unknown>) => options.ios,
  },
}));

describe('typography tokens', () => {
  it.each(Object.entries(typography))('%s declares a font family', (_name, token) => {
    expect(token.fontFamily).toBeTruthy();
  });

  it('keeps headings on the serif token and body copy on Inter', () => {
    expect(typography.display.fontFamily).toBe(fonts.serif);
    expect(typography.title.fontFamily).toBe(fonts.serif);
    expect(typography.section.fontFamily).toBe(fonts.serif);
    expect(typography.body.fontFamily).toBe(fonts.sans);
    expect(typography.caption.fontFamily).toBe(fonts.sans);
    expect(typography.code.fontFamily).toBe(fonts.mono);
  });
});
