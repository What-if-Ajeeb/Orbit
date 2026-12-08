import React from 'react';
import { render, waitFor } from '@testing-library/react-native';

import { OrientationController } from '@/features/navigation/ui/OrientationController';

const mockLockAsync = jest.fn(async () => undefined);
const mockUnlockAsync = jest.fn(async () => undefined);

jest.mock('expo-screen-orientation', () => ({
  __esModule: true,
  lockAsync: (...args: unknown[]) => mockLockAsync(...args),
  unlockAsync: (...args: unknown[]) => mockUnlockAsync(...args),
  OrientationLock: { PORTRAIT_UP: 'PORTRAIT_UP' },
}));

describe('OrientationController', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('lets phones rotate freely instead of keeping a portrait lock', async () => {
    await render(<OrientationController />);

    await waitFor(() => expect(mockUnlockAsync).toHaveBeenCalledTimes(1));
    expect(mockLockAsync).not.toHaveBeenCalled();
  });

  it('never applies a device orientation lock', async () => {
    await render(<OrientationController />);

    await waitFor(() => expect(mockUnlockAsync).toHaveBeenCalledTimes(1));
    expect(mockLockAsync).not.toHaveBeenCalled();
  });
});
