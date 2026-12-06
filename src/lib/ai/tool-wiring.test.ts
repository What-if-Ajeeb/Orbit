import { describe, expect, it, vi } from 'vitest';

import { DEFAULT_ALLOWED_TOOLS } from '@/lib/agent-settings';
import { agentToolRegistry } from '@/lib/ai/tool-registry';
// Side-effect import: the exact registration path the app uses at startup.
import '@/lib/ai/tools';

/**
 * `src/lib/ai/tools.ts` reaches the React Native / Expo surface through the
 * sandbox gate, the Android permission helper and the plugin platform. Node has
 * none of those, and the wiring under test never calls them at import time.
 * `vi.mock` calls are hoisted above every import by Vitest, so their source
 * position here does not change what gets mocked.
 */
vi.mock('react-native', () => ({
  Platform: { OS: 'android', select: (options: Record<string, unknown>) => options.android },
  PermissionsAndroid: {
    PERMISSIONS: {
      CAMERA: 'android.permission.CAMERA',
      RECORD_AUDIO: 'android.permission.RECORD_AUDIO',
      LOCATION: 'android.permission.ACCESS_FINE_LOCATION',
      CONTACTS: 'android.permission.READ_CONTACTS',
    },
    check: vi.fn(async () => true),
    request: vi.fn(async () => 'granted'),
  },
}));
vi.mock('expo-crypto', () => ({ randomUUID: () => 'uuid-1' }));
vi.mock('expo-constants', () => ({ default: { executionEnvironment: 'storeClient' } }));
vi.mock('expo-secure-store', () => ({
  getItemAsync: vi.fn(async () => null),
  setItemAsync: vi.fn(async () => null),
  deleteItemAsync: vi.fn(async () => null),
}));
vi.mock('expo-file-system', () => ({}));
vi.mock('expo-auth-session', () => ({ makeRedirectUri: () => 'orbit://oauth' }));
vi.mock('@/lib/plugins/platform', () => ({ getPluginPlatform: () => ({}) }));
vi.mock('@/lib/plugins/demand-runtime', () => ({ getSmartPluginInstaller: () => ({}) }));

/**
 * Registered by the declarative skill layer at turn start, not by `tools.ts`.
 */
const DYNAMICALLY_REGISTERED = new Set(['skill_web_search_search_web']);

/**
 * Registered tools that are deliberately absent from the default allowlist.
 * New agents run in `selected` mode, so a tool missing from
 * `DEFAULT_ALLOWED_TOOLS` is unreachable for them even though it exists — the
 * silent half of a wiring mistake. Each entry is a product decision.
 *
 * When you add a tool, either allowlist it or add it here. The last assertion
 * fails until you do one of the two, so a new tool can never be added without
 * someone deciding who may call it.
 */
const INTENTIONALLY_NOT_DEFAULT = new Set([
  // Destructive or irreversible: opt-in only.
  'delete_task',
  'artifact_create',
  'artifact_update',
  'artifact_edit',
  'artifact_append',
  'file_trash',
  'file_restore',
  'file_undo_last',
  // Privileged: needs a paired desktop or an explicit grant.
  'computer_execute',
  // Escalation primitives the model reaches for last, never by default.
  'skill_propose',
  'delegate_task',
  // External accounts: always opt-in through Connections.
  'google_gmail_search',
  'google_gmail_read',
  'google_gmail_draft',
  'google_gmail_send',
  'google_drive_search',
  'google_drive_read',
  'google_drive_trash',
  'slack_channels_list',
]);

describe('tool wiring guard', () => {
  it('registers the built-in tool modules without duplicates', () => {
    const names = agentToolRegistry.definitions().map((definition) => definition.name);

    expect(names.length).toBeGreaterThan(0);
    expect(new Set(names).size).toBe(names.length);

    // Dropping one of these from the registration array in `tools.ts` used to
    // fail silently: the model simply never saw the tool.
    for (const required of [
      'agent_action_propose',
      'calendar_search',
      'calendar_create',
      'calendar_update',
      'calendar_delete',
      'list_tasks',
      'create_task',
      'memory_remember',
      'memory_recall',
      'orbit_plugin_discover',
      'orbit_plugin_request',
    ]) {
      expect(names, `expected "${required}" to be registered`).toContain(required);
    }
  });

  it('keeps every default-allowed tool reachable', () => {
    const registered = new Set(
      agentToolRegistry.definitions().map((definition) => definition.name)
    );
    const missing = DEFAULT_ALLOWED_TOOLS.filter(
      (name) => !registered.has(name) && !DYNAMICALLY_REGISTERED.has(name)
    );

    expect(
      missing,
      'allowlisted tools that no module registers — agents would call a tool that does not exist'
    ).toEqual([]);
  });

  it('classifies every registered tool as default-allowed or intentionally excluded', () => {
    const allowed = new Set(DEFAULT_ALLOWED_TOOLS);
    const unclassified = agentToolRegistry
      .definitions()
      .map((definition) => definition.name)
      .filter(
        (name) =>
          !allowed.has(name) &&
          !INTENTIONALLY_NOT_DEFAULT.has(name) &&
          !DYNAMICALLY_REGISTERED.has(name)
      );

    expect(
      unclassified,
      'registered tools with no allowlist decision — add them to DEFAULT_ALLOWED_TOOLS or to INTENTIONALLY_NOT_DEFAULT'
    ).toEqual([]);
  });

  it('never leaves the default allowlist and the exclusion list overlapping', () => {
    const overlap = DEFAULT_ALLOWED_TOOLS.filter((name) => INTENTIONALLY_NOT_DEFAULT.has(name));

    expect(overlap, 'a tool cannot be both default-allowed and intentionally excluded').toEqual([]);
  });
});
