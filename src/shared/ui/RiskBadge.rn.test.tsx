/* eslint-disable @typescript-eslint/no-require-imports */
import { render } from '@testing-library/react-native';
import React from 'react';

import { RiskBadge } from '@/shared/ui/RiskBadge';

jest.mock('@expo/vector-icons/Ionicons', () => {
  const ReactModule = require('react');
  const Icon = () => ReactModule.createElement(require('react-native').View, null, null);

  return {
    __esModule: true,
    default: Object.assign(Icon, { glyphMap: new Proxy({}, { get: () => true }) }),
  };
});

jest.mock('@/shared/theme/context', () => {
  const colors = {
    surfaceAlt: '#222',
    border: '#333',
    textMuted: '#aaa',
    warning: '#fa0',
    warningSoft: '#440',
  };

  return {
    useAppTheme: () => ({ colors }),
    useStyles: (factory: (theme: { colors: typeof colors }) => unknown) => factory({ colors }),
  };
});

describe('RiskBadge', () => {
  it('labels a local read as read-only with text and a spoken label', async () => {
    const view = await render(<RiskBadge level="read-only" />);

    expect(view.getByText('Read-only')).toBeTruthy();
    expect(view.getByLabelText(/^Read-only\./)).toBeTruthy();
  });

  it('labels anything with an effect as asks first', async () => {
    const view = await render(<RiskBadge level="asks-first" />);

    expect(view.getByText('Asks first')).toBeTruthy();
    expect(view.getByLabelText(/^Asks first\./)).toBeTruthy();
  });
});
