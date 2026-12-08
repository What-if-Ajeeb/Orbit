import { beforeEach, describe, expect, it, vi } from 'vitest';

import { requestBuddyCompletion } from '@/engine/ai/buddy-chat';
import type { UserBuddy } from '@/engine/buddy/types';
import {
  BUDDY_SOUL_MAX_LENGTH,
  localBuddySoul,
  normalizeBuddySoulText,
  requestBuddySoul,
} from '@/engine/buddy/soul';

vi.mock('@/engine/ai/buddy-chat', () => ({
  requestBuddyCompletion: vi.fn(),
}));

const buddy: UserBuddy = {
  id: 'buddy-1',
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

const completion = vi.mocked(requestBuddyCompletion);

describe('Buddy soul', () => {
  beforeEach(() => {
    completion.mockReset();
  });

  it('uses the bounded local template quirk by default', () => {
    const soul = localBuddySoul(buddy);

    expect(soul.source).toBe('local');
    expect(soul.offline).toBe(true);
    expect(soul.text.length).toBeLessThanOrEqual(BUDDY_SOUL_MAX_LENGTH);
    expect(soul.text.length).toBeGreaterThan(0);
  });

  it('normalizes AI copy to one short line', () => {
    expect(normalizeBuddySoulText('  "Keeps  tiny\nnotes"  ')).toBe('Keeps tiny notes');
    const bounded = normalizeBuddySoulText('x'.repeat(200));
    expect(bounded.length).toBe(BUDDY_SOUL_MAX_LENGTH);
    expect(bounded.endsWith('…')).toBe(true);
    expect(normalizeBuddySoulText('   ')).toBe('');
  });

  it('keeps a bounded AI quirk and disables chat context', async () => {
    completion.mockResolvedValue({
      text: `"${'Helps with quiet courage'.padEnd(120, '.')}"`,
      source: 'ai',
      offline: false,
    });

    const soul = await requestBuddySoul(buddy);

    expect(soul.source).toBe('ai');
    expect(soul.offline).toBe(false);
    expect(soul.text.length).toBeLessThanOrEqual(BUDDY_SOUL_MAX_LENGTH);
    expect(soul.text.startsWith('Helps with quiet courage')).toBe(true);
    expect(completion).toHaveBeenCalledTimes(1);
    expect(completion).toHaveBeenCalledWith(
      expect.objectContaining({
        buddy,
        contextEvents: [],
        lastAssistantReply: null,
        includeChatContext: false,
      })
    );
  });

  it('falls back to the local quirk when AI is unavailable or fails', async () => {
    const local = localBuddySoul(buddy);
    completion.mockResolvedValueOnce({
      text: 'Service offline',
      source: 'local',
      offline: true,
    });
    expect(await requestBuddySoul(buddy)).toEqual(local);

    completion.mockRejectedValueOnce(new Error('offline'));
    expect(await requestBuddySoul(buddy)).toEqual(local);
  });
});
