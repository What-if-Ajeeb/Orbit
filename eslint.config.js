// https://docs.expo.dev/guides/using-eslint/
const { defineConfig } = require('eslint/config');
const expoConfig = require('eslint-config-expo/flat');

/**
 * Boundary zones for the target architecture (docs/ARCHITECTURE.md).
 * no-restricted-paths is warn-only while the tree migrates; the count is
 * recorded in docs/architecture/guardrail-baseline.md.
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

const LAYERS = ['app', 'features', 'engine', 'platform', 'shared'];

// A layer's files may not import the layers above it.
const UPWARD = {
  shared: ['app', 'features', 'engine', 'platform'],
  platform: ['app', 'features', 'engine'],
  engine: ['app', 'features'],
  features: ['app'],
};

const layerZones = Object.entries(UPWARD).flatMap(([target, forbidden]) =>
  forbidden.map((from) => ({ target: `./src/${target}`, from: `./src/${from}` }))
);

// A feature may import another feature only through its index.ts.
const featureZones = FEATURES.flatMap((from) =>
  FEATURES.filter((target) => target !== from).map((target) => ({
    target: `./src/features/${target}`,
    from: `./src/features/${from}`,
    except: ['./index.ts'],
  }))
);

// LEGACY-INTERIM: approximates the layers in the current mixed tree.
// Remove once docs/architecture/migration-map.md has been executed.
const legacyZones = [
  { target: './src/lib', from: './src/components' },
  { target: './src/lib', from: './src/context' },
  { target: './src/lib', from: './src/app' },
];

module.exports = defineConfig([
  expoConfig,
  {
    ignores: ['dist/*'],
  },
  {
    files: ['src/**/*.{ts,tsx}'],
    ignores: [
      'src/shared/ui/**',
      // Crash surfaces render above ThemeProvider and must use plain Text.
      'src/platform/observability/ui/FatalErrorScreen.tsx',
    ],
    rules: {
      'no-restricted-imports': [
        'warn',
        {
          paths: [
            {
              name: 'react-native',
              importNames: ['Text', 'TextInput'],
              message:
                'Use AppText / AppTextInput from src/shared/ui so every text element has an explicit font family.',
            },
          ],
        },
      ],
    },
  },
  {
    // Converted areas are enforced, not warned: raw Text/TextInput fails lint.
    files: [
      'src/features/home/**/*.{ts,tsx}',
      'src/features/navigation/ui/AppTopBar.tsx',
      'src/features/tasks/ui/TaskGroupSection.tsx',
      'src/features/tasks/ui/AgentTaskRow.tsx',
      'src/features/tasks/ui/TaskItem.tsx',
      'src/features/tasks/ui/TasksTabScreen.tsx',
      'src/features/tasks/ui/TaskWorkspaceControls.tsx',
      'src/shared/ui/StatusPill.tsx',
    ],
    ignores: ['**/*.test.ts', '**/*.test.tsx', '**/*.rn.test.ts', '**/*.rn.test.tsx'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          paths: [
            {
              name: 'react-native',
              importNames: ['Text', 'TextInput'],
              message:
                'Use AppText / AppTextInput from src/shared/ui so every text element has an explicit font family.',
            },
          ],
        },
      ],
    },
  },
  {
    // Keep chat UI files small. ESLint's max-lines has one severity, so 400 is
    // the lint warning; 600 remains the hard review/CI ceiling.
    files: ['src/features/chat/ui/**/*.{ts,tsx}'],
    ignores: ['**/*.test.ts', '**/*.test.tsx', '**/*.rn.test.ts', '**/*.rn.test.tsx'],
    rules: {
      'max-lines': ['warn', { max: 400, skipBlankLines: false, skipComments: false }],
    },
  },
  {
    files: ['src/**/*.{ts,tsx}'],
    rules: {
      'import/no-restricted-paths': [
        'warn',
        {
          basePath: __dirname,
          zones: [...layerZones, ...featureZones, ...legacyZones],
        },
      ],
    },
  },
]);
