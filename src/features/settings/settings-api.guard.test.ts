import { readFileSync } from 'node:fs';

import { describe, expect, it } from 'vitest';

const index = readFileSync(new URL('./index.ts', import.meta.url), 'utf8');
const route = readFileSync(
  new URL('../../app/(app)/(tabs)/settings.tsx', import.meta.url),
  'utf8'
);

describe('settings slice API', () => {
  it('exposes the tab screen separately from the generic settings layout', () => {
    expect(index).toMatch(
      /export \{ default as SettingsTabScreen \} from '\.\/ui\/SettingsTabScreen'/
    );
    expect(index).toMatch(/export \{ SettingsScreen \} from '\.\/ui\/SettingsScreen'/);
  });

  it('routes /settings to the tab screen, not the generic layout', () => {
    expect(route).toContain("import { SettingsTabScreen } from '@/features/settings'");
    expect(route).toContain('export default SettingsTabScreen;');
    expect(route).not.toContain('import { SettingsScreen }');
  });
});
