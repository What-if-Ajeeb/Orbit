/* eslint-disable @typescript-eslint/no-require-imports */
import React from 'react';
import { render } from '@testing-library/react-native';

let mockReducedMotion = false;

jest.mock('@/shared/hooks/useReducedMotion', () => ({
  useReducedMotion: () => mockReducedMotion,
}));

jest.mock('@/shared/theme/context', () => {
  const { darkColors } = require('@/shared/theme/theme');
  const theme = { colors: darkColors, isLight: false };
  return {
    useAppTheme: () => theme,
    useOptionalAppTheme: () => theme,
    useStyles: (factory: (value: typeof theme) => unknown) => factory(theme),
  };
});

const { BuddyHearts } = require('@/features/buddy/ui/BuddyHearts') as typeof import('@/features/buddy/ui/BuddyHearts');

jest.setTimeout(30000);

describe('BuddyHearts', () => {
  beforeEach(() => {
    mockReducedMotion = false;
  });

  it('stays hidden until a local pet pulse is passed', async () => {
    const view = await render(<BuddyHearts trigger={0} size={80} />);
    expect(JSON.stringify(view.toJSON())).not.toContain('♥');
  });

  it('renders decorative hearts for a pet pulse', async () => {
    const view = await render(<BuddyHearts trigger={1} size={80} />);
    expect(JSON.stringify(view.toJSON())).toContain('♥');
  });

  it('stays hidden when Reduce Motion is enabled', async () => {
    mockReducedMotion = true;
    const view = await render(<BuddyHearts trigger={1} size={80} />);
    expect(JSON.stringify(view.toJSON())).not.toContain('♥');
  });
});
