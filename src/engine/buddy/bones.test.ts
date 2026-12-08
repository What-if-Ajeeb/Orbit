import { describe, expect, it } from 'vitest';

import {
  BUDDY_IDENTITY_STAT_KEYS,
  BUDDY_RARITY_STAT_FLOOR,
  getBuddyBones,
  getBuddyQuirkLine,
  rollBones,
  rollStarterShiny,
} from '@/engine/buddy/bones';
import { ALL_SPECIES_IDS } from '@/engine/buddy/species';
import type { BuddyRarity } from '@/engine/buddy/types';

const RARITIES: BuddyRarity[] = ['common', 'advanced', 'shiny', 'mythical'];

describe('rollBones', () => {
  it('matches fixed vectors', () => {
    expect(rollBones('buddy-1', 'fox', 'common')).toEqual({
      stats: { debugging: 100, patience: 46, chaos: 86, wisdom: 66, snark: 15 },
      peakStat: 'debugging',
      dumpStat: 'snark',
      eyeStyle: 'sly',
      quirkId: 'sends-postcards',
    });
    expect(rollBones('buddy-2', 'owl', 'mythical')).toEqual({
      stats: { debugging: 100, patience: 45, chaos: 40, wisdom: 78, snark: 40 },
      peakStat: 'debugging',
      dumpStat: 'snark',
      eyeStyle: 'sleepy',
      quirkId: 'maps-constellations',
    });
    expect(rollBones('fixed-buddy', 'raven', 'shiny')).toEqual({
      stats: { debugging: 96, patience: 66, chaos: 46, wisdom: 76, snark: 30 },
      peakStat: 'debugging',
      dumpStat: 'snark',
      eyeStyle: 'wide',
      quirkId: 'maps-constellations',
    });
  });

  it('is deterministic for the same buddy, species and rarity', () => {
    const first = rollBones('stable-id', 'fox', 'advanced');
    const second = rollBones('stable-id', 'fox', 'advanced');
    expect(second).toEqual(first);
  });

  it('maps every species', () => {
    expect(ALL_SPECIES_IDS).toHaveLength(16);
    for (const speciesId of ALL_SPECIES_IDS) {
      const bones = rollBones('species-check', speciesId, 'common');
      expect(Object.keys(bones.stats).sort()).toEqual([...BUDDY_IDENTITY_STAT_KEYS].sort());
      expect(getBuddyQuirkLine(bones).length).toBeLessThanOrEqual(80);
    }
  });

  it('keeps bounds, floors, one peak and one dump over 1,000 seeds', () => {
    for (let index = 0; index < 1_000; index += 1) {
      const speciesId = ALL_SPECIES_IDS[index % ALL_SPECIES_IDS.length]!;
      const rarity = RARITIES[index % RARITIES.length]!;
      const bones = rollBones(`seed-${index}`, speciesId, rarity);
      const floor = BUDDY_RARITY_STAT_FLOOR[rarity];

      for (const key of BUDDY_IDENTITY_STAT_KEYS) {
        const value = bones.stats[key];
        expect(Number.isInteger(value)).toBe(true);
        expect(value).toBeGreaterThanOrEqual(floor);
        expect(value).toBeLessThanOrEqual(100);
        expect(value).toBeLessThanOrEqual(bones.stats[bones.peakStat]);
        expect(value).toBeGreaterThanOrEqual(bones.stats[bones.dumpStat]);
      }

      expect(BUDDY_IDENTITY_STAT_KEYS.filter((key) => key === bones.peakStat)).toHaveLength(1);
      expect(BUDDY_IDENTITY_STAT_KEYS.filter((key) => key === bones.dumpStat)).toHaveLength(1);
      expect(bones.peakStat).not.toBe(bones.dumpStat);
    }
  });

  it('memoizes without exposing mutable cached state', () => {
    const original = getBuddyBones('memo-id', 'fox', 'common');
    const peak = original.peakStat;
    const dump = original.dumpStat;
    original.stats.debugging = 0;

    const cached = getBuddyBones('memo-id', 'fox', 'common');
    expect(cached.stats.debugging).not.toBe(0);
    expect(cached.stats).toEqual(rollBones('memo-id', 'fox', 'common').stats);
    expect(cached.peakStat).toBe(peak);
    expect(cached.dumpStat).toBe(dump);
  });
});

describe('rollStarterShiny', () => {
  it('is deterministic for the same inputs', () => {
    expect(rollStarterShiny('shiny-id', 'fox')).toBe(rollStarterShiny('shiny-id', 'fox'));
  });

  it('rolls close to 1% over 100,000 seeds', () => {
    let hits = 0;
    for (let index = 0; index < 100_000; index += 1) {
      if (rollStarterShiny(`buddy-${index}`, 'fox')) hits += 1;
    }
    const rate = hits / 100_000;
    expect(rate).toBeGreaterThan(0.0075);
    expect(rate).toBeLessThan(0.0125);
  });
});
