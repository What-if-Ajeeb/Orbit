/* eslint-disable @typescript-eslint/no-require-imports */
import React from 'react';
import { fireEvent, render, waitFor, within } from '@testing-library/react-native';

import {
  BUDDY_IDENTITY_STAT_KEYS,
  getBuddyBones,
  getBuddyQuirkLine,
} from '@/engine/buddy/bones';
import type { UserBuddy } from '@/engine/buddy/types';

const mockCaptureRef = jest.fn(async (_ref?: unknown, _options?: unknown) => 'file://buddy-card.png');
const mockShareBuddyCard = jest.fn(async (_uri: string, _buddy?: unknown) => undefined);

jest.mock('react-native-view-shot', () => ({
  captureRef: (ref: unknown, options: unknown) => mockCaptureRef(ref, options),
}));

jest.mock('@/engine/buddy/share', () => ({
  shareBuddyCard: (uri: string, buddy: unknown) => mockShareBuddyCard(uri, buddy),
}));

jest.mock('@/features/buddy/ui/BuddyAvatar', () => {
  const ReactModule = require('react');
  const { View } = require('react-native');
  return {
    BuddyAvatar: ({ heartPulse }: { heartPulse?: number }) =>
      ReactModule.createElement(View, {
        accessibilityLabel: `heart-pulse-${heartPulse ?? 0}`,
        testID: 'profile-buddy-avatar',
      }),
  };
});

jest.mock('@expo/vector-icons/Ionicons', () => {
  const ReactModule = require('react');
  const { View } = require('react-native');
  return {
    __esModule: true,
    default: () => ReactModule.createElement(View, { testID: 'profile-close-icon' }),
  };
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
    accentStrong: '#c65f2e',
    success: '#2f7a4f',
    warning: '#9A6200',
    warningSoft: 'rgba(154, 98, 0, 0.12)',
    onInverse: '#fff',
  };
  return {
    useAppTheme: () => ({ colors, isLight: true }),
    useStyles: (factory: (theme: { colors: typeof colors }) => unknown) => factory({ colors }),
  };
});

const { BuddyProfileCard } = require('@/features/buddy/ui/BuddyProfileCard') as typeof import('@/features/buddy/ui/BuddyProfileCard');

jest.setTimeout(30000);

function makeBuddy(overrides: Partial<UserBuddy> = {}): UserBuddy {
  return {
    id: 'buddy-1',
    userId: 1,
    speciesId: 'fox',
    nickname: null,
    currentFormId: 'fox_base',
    level: 3,
    xp: 0,
    bond: 10,
    isActive: true,
    mood: 'calm',
    unlockedForms: ['fox_base'],
    createdAt: 0,
    updatedAt: 0,
    lastInteractedAt: null,
    ...overrides,
  };
}

describe('BuddyProfileCard', () => {
  beforeEach(() => {
    mockCaptureRef.mockClear();
    mockShareBuddyCard.mockClear();
  });

  it('shows five stats with the peak marked and a local quirk line', async () => {
    const buddy = makeBuddy();
    const bones = getBuddyBones(buddy.id, buddy.speciesId, 'common');

    const view = await render(<BuddyProfileCard visible buddy={buddy} onClose={jest.fn()} />);

    for (const key of BUDDY_IDENTITY_STAT_KEYS) {
      expect(view.getByTestId(`buddy-stat-${key}`)).toBeTruthy();
    }
    expect(view.getByTestId(`buddy-stat-peak-${bones.peakStat}`)).toBeTruthy();
    expect(
      view.getByTestId(`buddy-stat-${bones.peakStat}`).props.accessibilityLabel
    ).toContain('peak stat');
    expect(view.getByText(getBuddyQuirkLine(bones))).toBeTruthy();
    expect(view.queryByTestId('buddy-shiny-mark')).toBeNull();
  });

  it('forwards a pet pulse to the avatar without changing identity stats', async () => {
    const buddy = makeBuddy();

    const view = await render(
      <BuddyProfileCard buddy={buddy} onClose={jest.fn()} petPulse={3} visible />
    );

    expect(view.getByTestId('profile-buddy-avatar').props.accessibilityLabel).toBe('heart-pulse-3');
    for (const key of BUDDY_IDENTITY_STAT_KEYS) {
      expect(view.getByTestId(`buddy-stat-${key}`)).toBeTruthy();
    }
  });

  it('marks a shiny starter form without changing the stat source', async () => {
    const buddy = makeBuddy({ currentFormId: 'fox_base_shiny', unlockedForms: ['fox_base_shiny'] });

    const view = await render(<BuddyProfileCard visible buddy={buddy} onClose={jest.fn()} />);

    expect(view.getByTestId('buddy-shiny-mark')).toBeTruthy();
    for (const key of BUDDY_IDENTITY_STAT_KEYS) {
      expect(view.getByTestId(`buddy-stat-${key}`)).toBeTruthy();
    }
  });

  it('shows an AI badge and text only for an explicit AI soul', async () => {
    const buddy = makeBuddy();
    const bones = getBuddyBones(buddy.id, buddy.speciesId, 'common');

    const view = await render(
      <BuddyProfileCard
        buddy={buddy}
        onClose={jest.fn()}
        soul={{ text: 'Keeps tiny star maps in its pockets', source: 'ai', offline: false }}
        visible
      />
    );

    expect(view.getByTestId('buddy-soul-ai-badge')).toBeTruthy();
    expect(view.getByText('Keeps tiny star maps in its pockets')).toBeTruthy();
    expect(view.queryByText(getBuddyQuirkLine(bones))).toBeNull();
    expect(view.queryByTestId('buddy-generate-soul')).toBeNull();
  });

  it('calls the explicit soul callback when the invitation button is pressed', async () => {
    const generateSoul = jest.fn();
    const view = await render(
      <BuddyProfileCard
        buddy={makeBuddy()}
        onClose={jest.fn()}
        onGenerateSoul={generateSoul}
        visible
      />
    );

    fireEvent.press(view.getByTestId('buddy-generate-soul'));
    expect(generateSoul).toHaveBeenCalledTimes(1);
  });

  it('shares only the identity card preview', async () => {
    const buddy = makeBuddy();
    const notice = jest.fn();
    const view = await render(
      <BuddyProfileCard buddy={buddy} onClose={jest.fn()} onNotice={notice} visible />
    );

    const preview = within(view.getByTestId('buddy-share-card-preview'));
    expect(preview.queryByText(/Level/i)).toBeNull();
    expect(preview.queryByText(/Bond\s+\d/i)).toBeNull();
    expect(preview.getByText('Identity only · no XP, bond or chat data')).toBeTruthy();

    fireEvent.press(view.getByTestId('buddy-share-card'));
    await waitFor(() => expect(mockCaptureRef).toHaveBeenCalledTimes(1));
    expect(mockShareBuddyCard).toHaveBeenCalledWith('file://buddy-card.png', buddy);
    expect(notice).toHaveBeenCalledWith('Buddy card shared.');
  });
});
