import { Platform } from 'react-native';

export type MonitorPowerState = {
  batteryLevel: number;
  batteryState: number;
  lowPowerMode: boolean;
};

export const LOW_BATTERY_THRESHOLD = 0.15;

/**
 * Pure battery policy: skip optional background work on low battery unless the
 * device is charging. Unknown battery info is treated as safe to run.
 */
export function shouldSkipForBattery(power: MonitorPowerState): boolean {
  if (power.lowPowerMode) return true;
  if (power.batteryLevel < 0 || power.batteryLevel > 1) return false;

  // BatteryState.UNPLUGGED from expo-battery. Other values include charging,
  // full and plugged-but-not-charging; only discharging is skipped.
  return power.batteryState === 1 && power.batteryLevel <= LOW_BATTERY_THRESHOLD;
}

export async function readMonitorPowerState(): Promise<MonitorPowerState | null> {
  if (Platform.OS === 'web') return null;

  try {
    const Battery = await import('expo-battery');
    const state = await Battery.getPowerStateAsync();
    return {
      batteryLevel: state.batteryLevel,
      batteryState: state.batteryState,
      lowPowerMode: state.lowPowerMode,
    };
  } catch (error) {
    console.warn('Could not read battery state for monitoring.', error);
    return null;
  }
}
