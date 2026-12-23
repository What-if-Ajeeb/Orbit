import { NativeModule, requireNativeModule } from 'expo';

declare class OrbitAppConnectorModule extends NativeModule<Record<string, never>> {
  listInstalledApps(): Promise<string>;
  resolveIntent(intentSpecJson: string): Promise<string>;
  sendIntent(intentSpecJson: string): Promise<string>;
  isAccessibilityFallbackAvailable(): Promise<string>;
  openAccessibilitySettings(): Promise<string>;
}

function unavailableEnvelope(): string {
  return JSON.stringify({
    ok: false,
    error: {
      code: 'native_unavailable',
      message: 'The Android app connector is not available in this build.',
    },
  });
}

function createUnavailableStub(): OrbitAppConnectorModule {
  const stub = {
    listInstalledApps: async () => unavailableEnvelope(),
    resolveIntent: async () => unavailableEnvelope(),
    sendIntent: async () => unavailableEnvelope(),
    isAccessibilityFallbackAvailable: async () => unavailableEnvelope(),
    openAccessibilitySettings: async () => unavailableEnvelope(),
  };

  return stub as unknown as OrbitAppConnectorModule;
}

let moduleInstance: OrbitAppConnectorModule;

try {
  moduleInstance = requireNativeModule<OrbitAppConnectorModule>('OrbitAppConnector');
} catch (error) {
  console.warn('OrbitAppConnector native module is unavailable; using soft-fail stub.', error);
  moduleInstance = createUnavailableStub();
}

export default moduleInstance;
