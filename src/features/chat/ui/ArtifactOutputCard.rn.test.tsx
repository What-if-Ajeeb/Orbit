/* eslint-disable @typescript-eslint/no-require-imports */
import React from 'react';
import { fireEvent, render, waitFor } from '@testing-library/react-native';

import type { ArtifactRef } from '@/engine/artifacts/types';

import { ArtifactOutputCard } from './ArtifactOutputCard';

const mockGet = jest.fn();
const mockPush = jest.fn();

jest.mock('@/engine/artifacts/store', () => ({
  ArtifactStore: jest.fn(() => ({ get: mockGet })),
}));

jest.mock('expo-sqlite', () => {
  const db = {};
  return { useSQLiteContext: () => db };
});

jest.mock('expo-router', () => ({
  useRouter: () => ({ push: mockPush }),
}));

jest.mock('@/platform/auth/context', () => {
  const user = { id: 1 };
  return { useSession: () => ({ user }) };
});

jest.mock('@/shared/theme/context', () => {
  const colors = {
    background: '#fff',
    surface: '#fff',
    surfaceAlt: '#f5f0ea',
    border: '#e6ded4',
    text: '#241f1b',
    textMuted: '#6f675f',
    textFaint: '#a49a90',
    accent: '#c65f2e',
    accentSoft: '#f8ece5',
    success: '#2f7a4f',
    successSoft: '#e9f4ed',
    warning: '#a86a16',
    warningSoft: '#fbf1dd',
    danger: '#b23c3c',
    blue: '#3567a8',
    inverse: '#241f1b',
    onInverse: '#fff',
  };

  return {
    useAppTheme: () => ({ colors, isLight: true }),
    useStyles: (factory: (theme: { colors: typeof colors }) => unknown) => factory({ colors }),
  };
});

jest.mock('@expo/vector-icons/Ionicons', () => {
  const ReactModule = require('react');
  const { View } = require('react-native');

  return {
    __esModule: true,
    default: () => ReactModule.createElement(View, null, null),
    glyphMap: {},
  };
});

const NOW = new Date(2026, 11, 12, 9, 0).getTime();
const ref: ArtifactRef = { id: 'art_1', title: 'Q3 report', type: 'markdown', version: 2 };

function detail(overrides: Record<string, unknown> = {}) {
  return {
    id: ref.id,
    userId: 1,
    conversationId: null,
    title: ref.title,
    type: ref.type,
    language: null,
    currentVersion: 2,
    content: '# Q3\nRevenue is up',
    createdAt: NOW - 86_400_000,
    updatedAt: NOW - 5 * 60_000,
    versions: [],
    ...overrides,
  };
}

describe('ArtifactOutputCard', () => {
  beforeEach(() => {
    jest.spyOn(Date, 'now').mockReturnValue(NOW);
    mockGet.mockReset();
    mockPush.mockReset();
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('shows a skeleton while the artifact loads', async () => {
    mockGet.mockReturnValue(new Promise(() => undefined));

    const view = await render(<ArtifactOutputCard artifact={ref} />);

    expect(view.getByTestId('artifact-preview-loading')).toBeTruthy();
    expect(view.getByLabelText('Loading artifact Q3 report')).toBeTruthy();
  });

  it('shows a preview, the updated line and opens the artifact', async () => {
    mockGet.mockResolvedValue(
      detail({ content: '| Jan | 10 |\n| Feb | 20 |\n| Mar | 30 |' })
    );

    const view = await render(<ArtifactOutputCard artifact={ref} />);

    await waitFor(() => expect(view.getByTestId('artifact-preview-bars')).toBeTruthy());
    expect(view.getByText('Updated 5 min ago')).toBeTruthy();
    expect(view.queryByLabelText(/pin/i)).toBeNull();

    fireEvent.press(view.getByLabelText(/Open artifact Q3 report/));
    expect(mockPush).toHaveBeenCalledWith({ pathname: '/artifact', params: { id: 'art_1' } });
  });

  it('shows a deleted card that cannot be opened', async () => {
    mockGet.mockResolvedValue(null);

    const view = await render(<ArtifactOutputCard artifact={ref} />);

    await waitFor(() => expect(view.getByTestId('artifact-preview-deleted')).toBeTruthy());
    expect(view.getByLabelText('Artifact Q3 report was deleted')).toBeDisabled();
  });

  it('keeps the card openable when the preview fails', async () => {
    mockGet.mockRejectedValue(new Error('database unavailable'));

    const view = await render(<ArtifactOutputCard artifact={ref} />);

    await waitFor(() => expect(view.getByTestId('artifact-preview-error')).toBeTruthy());
    fireEvent.press(view.getByLabelText('Open artifact Q3 report, preview unavailable'));
    expect(mockPush).toHaveBeenCalledTimes(1);
  });

  it('renders the first lines for a document', async () => {
    mockGet.mockResolvedValue(detail());

    const view = await render(<ArtifactOutputCard artifact={ref} />);

    await waitFor(() => expect(view.getByTestId('artifact-preview-text')).toBeTruthy());
    expect(view.getByText('Q3')).toBeTruthy();
    expect(view.getByText('Revenue is up')).toBeTruthy();
  });
});
