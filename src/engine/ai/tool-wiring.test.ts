import { describe, expect, it, vi } from 'vitest';

import { DEFAULT_ALLOWED_TOOLS } from '@/engine/agent-runtime/agent-settings';
import { agentToolRegistry } from '@/engine/ai/tool-registry';
// Side-effect import: the exact registration path the app uses at startup.
import '@/engine/ai/tools';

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
vi.mock('@/engine/plugins/platform', () => ({ getPluginPlatform: () => ({}) }));
vi.mock('@/engine/plugins/demand-runtime', () => ({ getSmartPluginInstaller: () => ({}) }));

/**
 * Registered at runtime instead of by `tools.ts`: the declarative web-search
 * skill, and the reviewed orbit.data-toolkit plugin tools that only exist once
 * that native plugin is enabled.
 */
const DYNAMICALLY_REGISTERED = new Set([
  'skill_web_search_search_web',
  'plugin__orbit_builtin_data_toolkit__json_transform',
  'plugin__orbit_builtin_data_toolkit__table_summarize',
  'plugin__orbit_builtin_data_toolkit__dedupe_compare',
  'plugin__orbit_builtin_data_toolkit__date_time_math',
  'plugin__orbit_builtin_data_toolkit__text_extract',
  'plugin__orbit_builtin_data_toolkit__hash_encode',
  'plugin__orbit_builtin_data_toolkit__calculate',
  'plugin__orbit_builtin_web_research__web_fetch',
  'plugin__orbit_builtin_web_research__news_digest',
  'plugin__orbit_builtin_web_research__page_monitor',
  'plugin__orbit_builtin_briefings__morning_brief',
  'plugin__orbit_builtin_briefings__evening_report',
  'plugin__orbit_builtin_briefings__meeting_prep',
  'plugin__orbit_builtin_scheduler_plus__find_free_slots',
  'plugin__orbit_builtin_mail_assistant__inbox_triage',
  'plugin__orbit_builtin_mail_assistant__followup_tracker',
]);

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
  // Sandbox file operations are opt-in: the write is destructive and every
  // operation is mediated by its own fresh, resource-bound approval.
  'sandbox_write_file',
  'sandbox_list_files',
  'sandbox_stat_file',
  'sandbox_search_files',
  'sandbox_file_convert',
  'sandbox_file_patch',
  // A fetch leaves the device: opt-in, and every call needs a fresh approval
  // bound to the exact URL (and body hash).
  'sandbox_fetch_url',
  'plugin__orbit_builtin_web_research__web_fetch',
  'plugin__orbit_builtin_web_research__news_digest',
  'plugin__orbit_builtin_web_research__page_monitor',
  'plugin__orbit_builtin_briefings__morning_brief',
  'plugin__orbit_builtin_briefings__evening_report',
  'plugin__orbit_builtin_briefings__meeting_prep',
  // Privileged: needs a paired desktop or an explicit grant.
  'computer_execute',
  // Escalation primitives the model reaches for last, never by default.
  'skill_propose',
  'delegate_task',
  // Only the approved app card may run this. It is bound to the exact intent
  // and refuses unless the card is in the executing state.
  'app_action_execute',
  // Writes local data (a held message or a scheduled wait) even though it has
  // no external effect: opt-in, and the policy asks before each call.
  'outbound_hold',
  'task_wait',
  // External accounts: always opt-in through Connections.
  'google_gmail_search',
  'google_gmail_read',
  'google_gmail_draft',
  'google_gmail_send',
  'google_drive_search',
  'google_drive_read',
  'google_drive_trash',
  'slack_channels_list',
  'plugin__orbit_builtin_mail_assistant__inbox_triage',
  'plugin__orbit_builtin_mail_assistant__followup_tracker',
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
      'untrusted_content_check',
      'sensitive_check',
      'ask_user',
      'outbound_hold',
      'task_wait',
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

  it('gives every registered tool a well-formed model-facing schema', () => {
    const issues: string[] = [];

    for (const definition of agentToolRegistry.definitions()) {
      const label = definition.name || '<unnamed>';

      if (!definition.name.trim()) {
        issues.push('a tool has an empty name');
      }

      if (!definition.description.trim()) {
        issues.push(`${label}: empty description`);
      }

      const parameters = definition.parameters as unknown;

      if (
        typeof parameters !== 'object' ||
        parameters === null ||
        Array.isArray(parameters)
      ) {
        issues.push(`${label}: parameters must be a schema object`);
        continue;
      }

      const schema = parameters as Record<string, unknown>;

      if (schema.type !== 'object') {
        issues.push(`${label}: parameters.type must be "object"`);
      }

      const properties = schema.properties;

      if (properties !== undefined) {
        if (typeof properties !== 'object' || properties === null || Array.isArray(properties)) {
          issues.push(`${label}: parameters.properties must be an object`);
        } else {
          for (const [property, propertySchema] of Object.entries(properties)) {
            if (!property.trim()) {
              issues.push(`${label}: empty property name`);
            }

            if (
              typeof propertySchema !== 'object' ||
              propertySchema === null ||
              Array.isArray(propertySchema)
            ) {
              issues.push(`${label}.${property}: property schema must be an object`);
            }
          }
        }
      }

      const required = schema.required;

      if (required !== undefined) {
        if (!Array.isArray(required) || required.some((entry) => typeof entry !== 'string')) {
          issues.push(`${label}: parameters.required must be an array of strings`);
        } else {
          if (new Set(required).size !== required.length) {
            issues.push(`${label}: parameters.required contains duplicates`);
          }

          const declared = new Set(
            typeof properties === 'object' && properties !== null && !Array.isArray(properties)
              ? Object.keys(properties)
              : []
          );

          for (const entry of required as string[]) {
            if (!declared.has(entry)) {
              issues.push(`${label}: required "${entry}" is not declared in properties`);
            }
          }
        }
      }
    }

    expect(issues).toEqual([]);
  });
});
