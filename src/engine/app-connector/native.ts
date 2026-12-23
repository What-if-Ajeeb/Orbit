import type { IntentResolution, IntentSpec } from './types';

export type NativeEnvelope<T> =
  | { ok: true; data: T }
  | { ok: false; error: { code: string; message: string } };

export type DiscoveredApp = {
  packageName: string;
  appName: string;
  category: string;
  actions: string[];
  iconUri: string | null;
  systemApp: boolean;
};

/** Typed, platform-neutral bridge over the Android module. */
export type DeviceAppBridge = {
  listInstalledApps: () => Promise<NativeEnvelope<DiscoveredApp[]>>;
  resolveIntent: (spec: IntentSpec) => Promise<NativeEnvelope<IntentResolution>>;
  sendIntent: (spec: IntentSpec) => Promise<NativeEnvelope<IntentResolution>>;
  isAccessibilityFallbackAvailable: () => Promise<NativeEnvelope<boolean>>;
  openAccessibilitySettings: () => Promise<NativeEnvelope<boolean>>;
};

function unavailable<T>(): NativeEnvelope<T> {
  return {
    ok: false,
    error: {
      code: 'native_unavailable',
      message: 'Connecting to other apps is only available in the Android app.',
    },
  };
}

/** Non-Android fallback. The native module is never loaded here. */
const bridge: DeviceAppBridge = {
  async listInstalledApps() {
    return unavailable();
  },
  async resolveIntent() {
    return unavailable();
  },
  async sendIntent() {
    return unavailable();
  },
  async isAccessibilityFallbackAvailable() {
    return unavailable();
  },
  async openAccessibilitySettings() {
    return unavailable();
  },
};

export default bridge;
