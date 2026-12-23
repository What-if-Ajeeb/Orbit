import { NativeModule, registerWebModule } from 'expo';

class OrbitAppConnectorModule extends NativeModule<Record<string, never>> {
  private unavailable(): Promise<string> {
    return Promise.resolve(
      JSON.stringify({
        ok: false,
        error: {
          code: 'unsupported_platform',
          message: 'The ORBIT app connector is Android-only.',
        },
      })
    );
  }

  listInstalledApps(): Promise<string> {
    return this.unavailable();
  }

  resolveIntent(): Promise<string> {
    return this.unavailable();
  }

  sendIntent(): Promise<string> {
    return this.unavailable();
  }

  isAccessibilityFallbackAvailable(): Promise<string> {
    return this.unavailable();
  }

  openAccessibilitySettings(): Promise<string> {
    return this.unavailable();
  }
}

export default registerWebModule(OrbitAppConnectorModule, 'OrbitAppConnector');
