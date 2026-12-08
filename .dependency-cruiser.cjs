/**
 * Architecture boundaries for ORBIT (see docs/ARCHITECTURE.md).
 *
 * Layers: app -> features -> (engine, platform) -> shared.
 * Rules are warn-only while the tree migrates; `.dependency-cruiser-known-violations.json`
 * holds the baseline so only NEW violations surface. Remove the LEGACY-INTERIM
 * rules once every file has moved (docs/architecture/migration-map.md).
 */
const FEATURES = [
  'agents',
  'artifacts',
  'buddy',
  'calendar',
  'channels',
  'chat',
  'make',
  'navigation',
  'onboarding',
  'plugins',
  'settings',
  'tasks',
  'workflows',
];

/** One rule per feature: other slices may only import its index.ts. */
const featurePublicApiRules = FEATURES.map((feature) => ({
  name: `feature-${feature}-public-api`,
  comment: `features/* may import features/${feature} only through its index.ts`,
  severity: 'warn',
  from: { path: `^src/features/(?!${feature}/)` },
  to: { path: `^src/features/${feature}/(?!index\\.ts$)` },
}));

module.exports = {
  forbidden: [
    {
      name: 'no-circular',
      comment: 'Circular dependencies must be fixed with dependency inversion.',
      severity: 'warn',
      from: {},
      to: { circular: true },
    },
    {
      name: 'shared-imports-nothing',
      comment: 'shared/ is the bottom layer.',
      severity: 'warn',
      from: { path: '^src/shared/' },
      to: { path: '^src/(app|features|engine|platform)/' },
    },
    {
      name: 'platform-imports-no-up',
      comment: 'platform/ never imports engine, features or app.',
      severity: 'warn',
      from: { path: '^src/platform/' },
      to: { path: '^src/(app|features|engine)/' },
    },
    {
      name: 'engine-imports-no-up',
      comment: 'engine/ never imports features or app.',
      severity: 'warn',
      from: { path: '^src/engine/' },
      to: { path: '^src/(app|features)/' },
    },
    {
      name: 'engine-has-no-react',
      comment: 'engine/ is UI-free: no react or react-native.',
      severity: 'warn',
      from: { path: '^src/engine/' },
      to: {
        path: '^node_modules/(react|react-native)/',
        dependencyTypesNot: ['type-only'],
      },
    },
    ...featurePublicApiRules,
    {
      name: 'features-do-not-import-app',
      severity: 'warn',
      from: { path: '^src/features/' },
      to: { path: '^src/app/' },
    },

    // ---- LEGACY-INTERIM: approximate current layout, removed after migration ----
    {
      name: 'LEGACY-engine-no-react',
      comment: 'Current src/lib holds engine + platform + feature state.',
      severity: 'warn',
      from: { path: '^src/lib/' },
      to: {
        path: '^node_modules/(react|react-native)/',
        dependencyTypesNot: ['type-only'],
      },
    },
    {
      name: 'LEGACY-engine-no-up',
      comment: 'Current src/lib must not depend on UI shells or routes.',
      severity: 'warn',
      from: { path: '^src/lib/' },
      to: { path: '^src/(components|context|app)/' },
    },
    {
      name: 'LEGACY-shared-no-outside',
      comment: 'Current generic hooks must not depend on domains.',
      severity: 'warn',
      from: { path: '^src/(hooks|theme\\.ts)' },
      to: { path: '^src/(lib|components|context|app)/' },
    },
  ],
  options: {
    doNotFollow: { path: 'node_modules' },
    exclude: {
      path: '(\\.test\\.|\\.rn\\.test\\.|^sandbox-core/|^modules/.*/build/|^android/)',
    },
    tsConfig: { fileName: 'tsconfig.json' },
    tsPreCompilationDeps: false,
    enhancedResolveOptions: {
      exportsFields: ['exports'],
      conditionNames: ['import', 'require', 'node', 'default', 'types'],
    },
    reporterOptions: {
      text: { highlightFocused: true },
    },
  },
};
