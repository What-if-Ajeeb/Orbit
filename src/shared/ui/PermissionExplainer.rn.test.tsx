/* eslint-disable @typescript-eslint/no-require-imports */
import { render } from '@testing-library/react-native';
import React from 'react';

import {
  PERMISSION_EXPLANATIONS,
  PermissionExplainer,
  type PermissionScope,
} from '@/shared/ui/PermissionExplainer';

jest.mock('@expo/vector-icons/Ionicons', () => {
  const ReactModule = require('react');
  const Icon = () => ReactModule.createElement(require('react-native').View, null, null);

  return {
    __esModule: true,
    default: Object.assign(Icon, { glyphMap: new Proxy({}, { get: () => true }) }),
  };
});

jest.mock('@/shared/theme/context', () => {
  const colors = { textMuted: '#aaa' };

  return {
    useAppTheme: () => ({ colors }),
    useStyles: (factory: (theme: { colors: typeof colors }) => unknown) => factory({ colors }),
  };
});

describe('PermissionExplainer', () => {
  it('explains every scope in plain words, without tool names or jargon', () => {
    const scopes = Object.keys(PERMISSION_EXPLANATIONS) as PermissionScope[];

    expect(scopes).toContain('other');

    for (const scope of scopes) {
      const text = PERMISSION_EXPLANATIONS[scope];

      expect(text.length).toBeGreaterThan(12);
      expect(text).not.toMatch(/[a-z]+_[a-z]+/);
      expect(text).not.toMatch(/\b(API|token|sandbox|MCP|JSON|SQL)\b/);
    }
  });

  it('renders the one-liner for a scope', async () => {
    const view = await render(<PermissionExplainer scope="send-messages" />);

    expect(view.getByText(PERMISSION_EXPLANATIONS['send-messages'])).toBeTruthy();
  });

  it('falls back to a promise to explain for an unknown scope', async () => {
    const view = await render(<PermissionExplainer scope="other" />);

    expect(view.getByText(/describe exactly what it needs/)).toBeTruthy();
  });
});
