/**
 * Fixed identity stats for the Buddy profile card.
 *
 * These numbers are derived from the existing character profile on the device.
 * They are presentation-only: there is no stat table, no XP/bond effect and no
 * reward path behind them.
 */

import { getBuddyCharacterProfile } from './characters/profiles';

export const BUDDY_IDENTITY_STAT_LABELS = [
  'DEBUGGING',
  'PATIENCE',
  'CHAOS',
  'WISDOM',
  'SNARK',
] as const;

export type BuddyIdentityStatLabel = (typeof BUDDY_IDENTITY_STAT_LABELS)[number];

export interface BuddyIdentityStat {
  label: BuddyIdentityStatLabel;
  value: number;
}

/** The character profile stores 1–10 attributes; the card shows 0–100. */
function toScore(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.max(0, Math.min(100, Math.round(value * 10)));
}

/**
 * Pure, deterministic identity readout. Unknown species use the same fallback
 * as the rest of the Buddy character system.
 */
export function getBuddyIdentityStats(speciesId: string): BuddyIdentityStat[] {
  const { attributes } = getBuddyCharacterProfile(speciesId);

  return [
    { label: 'DEBUGGING', value: toScore((attributes.intelligence + attributes.curiosity) / 2) },
    { label: 'PATIENCE', value: toScore(attributes.patience) },
    { label: 'CHAOS', value: toScore((10 - attributes.patience + attributes.playfulness) / 2) },
    { label: 'WISDOM', value: toScore(attributes.wisdom) },
    { label: 'SNARK', value: toScore((attributes.intelligence + (10 - attributes.empathy)) / 2) },
  ];
}
