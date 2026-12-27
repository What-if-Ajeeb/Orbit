import { describe, expect, it } from 'vitest';
// @ts-expect-error - plugin is CommonJS for Expo config compatibility
import {
  applySecurityHardening,
  BACKUP_RULES,
  DATA_EXTRACTION_RULES,
  BACKUP_RULES_FILE,
  DATA_EXTRACTION_RULES_FILE,
} from '../withSecurityHardening.js';

function sampleManifest() {
  return {
    'uses-permission': [
      { $: { 'android:name': 'android.permission.INTERNET' } },
      { $: { 'android:name': 'android.permission.SYSTEM_ALERT_WINDOW' } },
      { $: { 'android:name': 'android.permission.VIBRATE' } },
    ],
    application: [
      {
        $: {
          'android:name': '.MainApplication',
          'android:allowBackup': 'true',
          'android:fullBackupContent': '@xml/secure_store_backup_rules',
          'android:dataExtractionRules': '@xml/secure_store_data_extraction_rules',
        },
      },
    ],
  };
}

describe('withSecurityHardening', () => {
  it('disables backup, points at all-exclude rules and removes overlay permission', () => {
    const manifest = applySecurityHardening(sampleManifest());
    const application = manifest.application[0].$;

    expect(application['android:allowBackup']).toBe('false');
    expect(application['android:fullBackupContent']).toBe('@xml/orbit_backup_rules');
    expect(application['android:dataExtractionRules']).toBe(
      '@xml/orbit_data_extraction_rules'
    );
    expect(
      manifest['uses-permission'].map(
        (entry: { $: { 'android:name': string } }) => entry.$['android:name']
      )
    ).toEqual(['android.permission.INTERNET', 'android.permission.VIBRATE']);
  });

  it('is idempotent', () => {
    const once = applySecurityHardening(sampleManifest());
    const twice = applySecurityHardening(once);
    expect(twice).toEqual(once);
  });

  it('excludes every backup domain from cloud backup and device transfer', () => {
    for (const domain of [
      'root',
      'file',
      'database',
      'sharedpref',
      'external',
      'device_root',
      'device_file',
      'device_database',
      'device_sharedpref',
    ]) {
      expect(DATA_EXTRACTION_RULES).toContain(`domain="${domain}"`);
    }
    expect(BACKUP_RULES).toContain('domain="database"');
    expect(BACKUP_RULES_FILE).toBe('orbit_backup_rules.xml');
    expect(DATA_EXTRACTION_RULES_FILE).toBe('orbit_data_extraction_rules.xml');
  });

  it('throws when the application element is missing', () => {
    expect(() => applySecurityHardening({})).toThrow(/application element/);
  });
});
