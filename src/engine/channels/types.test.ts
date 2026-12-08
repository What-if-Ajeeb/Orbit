import { describe, expect, it } from 'vitest';

import {
  CHANNEL_ICON_KEYS,
  CHANNEL_PURPOSE_MAX_LENGTH,
  normalizeChannelIcon,
  normalizeChannelOnlyBoundPluginTools,
  normalizeChannelPurpose,
} from '@/engine/channels/types';

describe('channel identity values', () => {
  it('only accepts allowlisted icons', () => {
    expect(normalizeChannelIcon('rocket-outline')).toBe('rocket-outline');
    expect(normalizeChannelIcon(' rocket-outline ')).toBe('rocket-outline');
    expect(normalizeChannelIcon('definitely-not-an-icon')).toBeNull();
    expect(normalizeChannelIcon(null)).toBeNull();
    expect(normalizeChannelIcon(undefined)).toBeNull();
    expect(CHANNEL_ICON_KEYS).toHaveLength(24);
    expect(new Set(CHANNEL_ICON_KEYS).size).toBe(CHANNEL_ICON_KEYS.length);
  });

  it('trims, bounds and clears the purpose', () => {
    expect(normalizeChannelPurpose('  Keep inbox calm  ')).toBe('Keep inbox calm');
    expect(normalizeChannelPurpose('First line\nSecond line')).toBe(
      'First line\nSecond line'
    );
    expect(normalizeChannelPurpose('   ')).toBeNull();
    expect(normalizeChannelPurpose(null)).toBeNull();
    expect(normalizeChannelPurpose(42)).toBeNull();

    const long = 'a'.repeat(CHANNEL_PURPOSE_MAX_LENGTH + 40);
    expect(normalizeChannelPurpose(long)).toHaveLength(CHANNEL_PURPOSE_MAX_LENGTH);

    const emoji = '🙂'.repeat(CHANNEL_PURPOSE_MAX_LENGTH + 2);
    expect(Array.from(normalizeChannelPurpose(emoji) ?? '')).toHaveLength(
      CHANNEL_PURPOSE_MAX_LENGTH
    );
  });

  it('treats only an explicit true or stored 1 as strict tool scope', () => {
    expect(normalizeChannelOnlyBoundPluginTools(true)).toBe(true);
    expect(normalizeChannelOnlyBoundPluginTools(1)).toBe(true);
    expect(normalizeChannelOnlyBoundPluginTools(false)).toBe(false);
    expect(normalizeChannelOnlyBoundPluginTools(0)).toBe(false);
    expect(normalizeChannelOnlyBoundPluginTools(null)).toBe(false);
    expect(normalizeChannelOnlyBoundPluginTools(undefined)).toBe(false);
    expect(normalizeChannelOnlyBoundPluginTools('true')).toBe(false);
  });
});
