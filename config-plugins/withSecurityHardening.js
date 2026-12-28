const fs = require('fs');
const path = require('path');

const { withAndroidManifest, withDangerousMod } = require('@expo/config-plugins');

const BACKUP_RULES_FILE = 'orbit_backup_rules.xml';
const DATA_EXTRACTION_RULES_FILE = 'orbit_data_extraction_rules.xml';

// Local-first data must never leave the device through Android backup or
// device-to-device transfer. Exclude every domain instead of relying on the
// default allowBackup behaviour.
const BACKUP_RULES = `<?xml version="1.0" encoding="utf-8"?>
<full-backup-content>
    <exclude domain="root" path="." />
    <exclude domain="file" path="." />
    <exclude domain="database" path="." />
    <exclude domain="sharedpref" path="." />
    <exclude domain="external" path="." />
</full-backup-content>
`;

const DATA_EXTRACTION_RULES = `<?xml version="1.0" encoding="utf-8"?>
<data-extraction-rules>
    <cloud-backup>
        <exclude domain="root" path="." />
        <exclude domain="file" path="." />
        <exclude domain="database" path="." />
        <exclude domain="sharedpref" path="." />
        <exclude domain="external" path="." />
        <exclude domain="device_root" path="." />
        <exclude domain="device_file" path="." />
        <exclude domain="device_database" path="." />
        <exclude domain="device_sharedpref" path="." />
    </cloud-backup>
    <device-transfer>
        <exclude domain="root" path="." />
        <exclude domain="file" path="." />
        <exclude domain="database" path="." />
        <exclude domain="sharedpref" path="." />
        <exclude domain="external" path="." />
        <exclude domain="device_root" path="." />
        <exclude domain="device_file" path="." />
        <exclude domain="device_database" path="." />
        <exclude domain="device_sharedpref" path="." />
    </device-transfer>
</data-extraction-rules>
`;

const REMOVED_PERMISSIONS = ['android.permission.SYSTEM_ALERT_WINDOW'];

function findMainApplication(manifest) {
  const application = manifest?.application;

  if (!Array.isArray(application)) {
    return null;
  }

  return (
    application.find((entry) =>
      entry?.$?.['android:name']?.endsWith('.MainApplication')
    ) ??
    application[0] ??
    null
  );
}

/** Pure manifest hardening step, exported for tests. */
function applySecurityHardening(manifest) {
  const application = findMainApplication(manifest);

  if (!application) {
    throw new Error('AndroidManifest.xml is missing the application element.');
  }

  application.$ = application.$ || {};
  application.$['android:allowBackup'] = 'false';
  application.$['android:fullBackupContent'] = `@xml/${BACKUP_RULES_FILE.replace(/\.xml$/, '')}`;
  application.$['android:dataExtractionRules'] =
    `@xml/${DATA_EXTRACTION_RULES_FILE.replace(/\.xml$/, '')}`;

  if (Array.isArray(manifest['uses-permission'])) {
    manifest['uses-permission'] = manifest['uses-permission'].filter((entry) => {
      const name = entry?.$?.['android:name'];
      return !REMOVED_PERMISSIONS.includes(name);
    });
  }

  return manifest;
}

function withSecurityRulesFiles(config) {
  return withDangerousMod(config, [
    'android',
    async (modConfig) => {
      const xmlDir = path.join(
        modConfig.modRequest.platformProjectRoot,
        'app',
        'src',
        'main',
        'res',
        'xml'
      );
      fs.mkdirSync(xmlDir, { recursive: true });
      fs.writeFileSync(path.join(xmlDir, BACKUP_RULES_FILE), BACKUP_RULES);
      fs.writeFileSync(
        path.join(xmlDir, DATA_EXTRACTION_RULES_FILE),
        DATA_EXTRACTION_RULES
      );
      return modConfig;
    },
  ]);
}

function withSecurityHardening(config) {
  return withSecurityRulesFiles(
    withAndroidManifest(config, (modConfig) => {
      applySecurityHardening(modConfig.modResults.manifest);
      return modConfig;
    })
  );
}

module.exports = withSecurityHardening;
module.exports.applySecurityHardening = applySecurityHardening;
module.exports.BACKUP_RULES = BACKUP_RULES;
module.exports.DATA_EXTRACTION_RULES = DATA_EXTRACTION_RULES;
module.exports.BACKUP_RULES_FILE = BACKUP_RULES_FILE;
module.exports.DATA_EXTRACTION_RULES_FILE = DATA_EXTRACTION_RULES_FILE;
