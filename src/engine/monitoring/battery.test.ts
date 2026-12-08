import { describe, expect, it, vi } from 'vitest';

import { LOW_BATTERY_THRESHOLD, shouldSkipForBattery } from '@/engine/monitoring/battery';

vi.mock('react-native', () => ({ Platform: { OS: 'web' } }));

describe('monitoring battery policy', () => {
  it('skips optional work only when discharging and low', () => {
    expect(
      shouldSkipForBattery({
        batteryLevel: LOW_BATTERY_THRESHOLD,
        batteryState: 1,
        lowPowerMode: false,
      })
    ).toBe(true);
    expect(
      shouldSkipForBattery({
        batteryLevel: LOW_BATTERY_THRESHOLD,
        batteryState: 2,
        lowPowerMode: false,
      })
    ).toBe(false);
  });

  it('always skips in low power mode and tolerates unknown levels', () => {
    expect(
      shouldSkipForBattery({ batteryLevel: 0.9, batteryState: 3, lowPowerMode: true })
    ).toBe(true);
    expect(
      shouldSkipForBattery({ batteryLevel: -1, batteryState: 0, lowPowerMode: false })
    ).toBe(false);
  });
});
