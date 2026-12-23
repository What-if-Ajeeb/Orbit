import OrbitAppConnectorModule from '../../../modules/orbit-app-connector/src/OrbitAppConnectorModule';

import type { DeviceAppBridge, DiscoveredApp, NativeEnvelope } from '@/engine/app-connector/native';
import type { IntentResolution } from '@/engine/app-connector/types';

function parse<T>(raw: string): NativeEnvelope<T> {
  try {
    const value = JSON.parse(raw) as {
      ok?: unknown;
      data?: T;
      error?: { code?: unknown; message?: unknown };
    };

    if (value.ok === true) {
      return { ok: true, data: value.data as T };
    }

    return {
      ok: false,
      error: {
        code: typeof value.error?.code === 'string' ? value.error.code : 'native_failure',
        message:
          typeof value.error?.message === 'string'
            ? value.error.message
            : 'The Android app connector failed.',
      },
    };
  } catch {
    return {
      ok: false,
      error: { code: 'invalid_response', message: 'The Android app connector returned invalid JSON.' },
    };
  }
}

const bridge: DeviceAppBridge = {
  async listInstalledApps() {
    const parsed = parse<{ apps: DiscoveredApp[] }>(
      await OrbitAppConnectorModule.listInstalledApps()
    );

    return parsed.ok ? { ok: true, data: parsed.data.apps ?? [] } : parsed;
  },
  async resolveIntent(spec) {
    return parse<IntentResolution>(await OrbitAppConnectorModule.resolveIntent(JSON.stringify(spec)));
  },
  async sendIntent(spec) {
    return parse<IntentResolution>(await OrbitAppConnectorModule.sendIntent(JSON.stringify(spec)));
  },
  async isAccessibilityFallbackAvailable() {
    const parsed = parse<{ available: boolean }>(
      await OrbitAppConnectorModule.isAccessibilityFallbackAvailable()
    );

    return parsed.ok ? { ok: true, data: parsed.data.available === true } : parsed;
  },
  async openAccessibilitySettings() {
    const parsed = parse<{ opened: boolean }>(
      await OrbitAppConnectorModule.openAccessibilitySettings()
    );

    return parsed.ok ? { ok: true, data: parsed.data.opened === true } : parsed;
  },
};

export default bridge;
