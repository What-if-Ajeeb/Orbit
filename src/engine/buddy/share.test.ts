import { beforeEach, describe, expect, it, vi } from 'vitest';

import { shareArtifactFile } from '@/engine/artifacts/export';
import type { UserBuddy } from '@/engine/buddy/types';
import { buddyCardFileName, shareBuddyCard } from '@/engine/buddy/share';

vi.mock('@/engine/artifacts/export', () => ({
  shareArtifactFile: vi.fn(async () => undefined),
}));

const buddy: UserBuddy = {
  id: 'buddy 1',
  userId: 1,
  speciesId: 'fox',
  nickname: 'Kiko',
  currentFormId: 'fox_base',
  level: 2,
  xp: 0,
  bond: 10,
  isActive: true,
  mood: 'happy',
  unlockedForms: ['fox_base'],
  createdAt: 1,
  updatedAt: 1,
  lastInteractedAt: null,
};

const share = vi.mocked(shareArtifactFile);

describe('Buddy card sharing', () => {
  beforeEach(() => {
    share.mockClear();
  });

  it('builds a safe image filename from identity fields only', () => {
    expect(buddyCardFileName(buddy)).toBe('orbit-buddy-fox-buddy_1.png');
  });

  it('uses the existing artifact share path with a PNG mime type', async () => {
    await shareBuddyCard('file://buddy-card.png', buddy);

    expect(share).toHaveBeenCalledWith({
      uri: 'file://buddy-card.png',
      fileName: 'orbit-buddy-fox-buddy_1.png',
      mimeType: 'image/png',
    });
  });
});
