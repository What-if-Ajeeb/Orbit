import { describe, expect, it } from 'vitest';

import { ALL_CHARACTER_IDS, getBuddyCharacterProfile } from './characters/profiles';
import { BUDDY_IDENTITY_STAT_LABELS, getBuddyIdentityStats } from './identity-stats';

describe('getBuddyIdentityStats', () => {
  it('returns the five fixed labels in order for every character', () => {
    expect(ALL_CHARACTER_IDS).toHaveLength(16);

    for (const speciesId of ALL_CHARACTER_IDS) {
      const stats = getBuddyIdentityStats(speciesId);
      expect(stats.map((stat) => stat.label)).toEqual([...BUDDY_IDENTITY_STAT_LABELS]);
    }
  });

  it('keeps every value within 0–100', () => {
    for (const speciesId of ALL_CHARACTER_IDS) {
      for (const stat of getBuddyIdentityStats(speciesId)) {
        expect(Number.isInteger(stat.value)).toBe(true);
        expect(stat.value).toBeGreaterThanOrEqual(0);
        expect(stat.value).toBeLessThanOrEqual(100);
      }
    }
  });

  it('is deterministic and does not mutate the character profile', () => {
    const speciesId = ALL_CHARACTER_IDS[0]!;
    const before = { ...getBuddyCharacterProfile(speciesId).attributes };

    expect(getBuddyIdentityStats(speciesId)).toEqual(getBuddyIdentityStats(speciesId));
    expect(getBuddyCharacterProfile(speciesId).attributes).toEqual(before);
  });

  it('falls back for an unknown species', () => {
    expect(getBuddyIdentityStats('not-a-species')).toEqual(getBuddyIdentityStats('fox'));
  });
});
