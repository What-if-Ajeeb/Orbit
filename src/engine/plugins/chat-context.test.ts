import { describe, expect, it } from 'vitest';

import {
  extractPluginChatActions,
  formatPluginChatContext,
  MAX_PLUGIN_CHAT_ACTIONS,
  MAX_PLUGIN_CHAT_CONTEXT_CHARS,
  MAX_PLUGIN_CHAT_FIELDS,
  type PluginChatContextPlugin,
} from '@/engine/plugins/chat-context';
import type { PluginManifest } from '@/engine/plugins/types';

function manifestWithTools(tools: PluginManifest['mcpTools']): PluginManifest {
  return {
    manifestVersion: 1,
    pluginId: 'example.plugin',
    name: 'Example Plugin',
    version: '1.0.0',
    description: 'Helps with examples.',
    author: { name: 'Orbit' },
    publisher: { id: 'orbit', name: 'Orbit', verified: true },
    category: 'tool',
    icon: 'extension-puzzle-outline',
    minimumOrbitVersion: '1.0.0',
    platformSupport: ['android', 'ios', 'web'],
    entryPoint: { kind: 'declarative', screen: 'plugin-home' },
    permissions: ['ai.invoke'],
    capabilities: ['tools.ai'],
    dependencies: [],
    optionalDependencies: [],
    routes: [],
    navigationEntries: [],
    dashboardWidgets: [],
    settingsSections: [],
    settingsSchema: [],
    toolbarActions: [],
    contextActions: [],
    mcpTools: tools,
    events: { emits: [], listens: [] },
    lifecycleHooks: [],
    dataSchemaVersion: 1,
    updatePolicy: 'manual',
  };
}

function plugin(
  id: string,
  overrides: Partial<PluginChatContextPlugin> = {}
): PluginChatContextPlugin {
  return {
    id,
    name: id,
    description: '',
    actions: [],
    available: true,
    callableTools: false,
    source: 'local',
    ...overrides,
  };
}

describe('plugin chat context', () => {
  it('extracts bounded action metadata from manifest mcpTools', () => {
    const properties = Object.fromEntries(
      Array.from({ length: MAX_PLUGIN_CHAT_FIELDS + 4 }, (_, index) => [
        `field_${index}`,
        { type: 'string' },
      ])
    );
    const tools = Array.from({ length: MAX_PLUGIN_CHAT_ACTIONS + 3 }, (_, index) => ({
      name: `action_${index}`,
      description: `Action ${index}`,
      inputSchema: { type: 'object', properties },
      outputSchema: { type: 'object' },
    }));

    const actions = extractPluginChatActions(manifestWithTools(tools));

    expect(actions).toHaveLength(MAX_PLUGIN_CHAT_ACTIONS);
    expect(actions[0].inputFields).toHaveLength(MAX_PLUGIN_CHAT_FIELDS);
    expect(actions[0]).toMatchObject({
      name: 'action_0',
      description: 'Action 0',
    });
  });

  it('includes mentioned metadata and running local plugins without a mention', () => {
    const text = formatPluginChatContext({
      plugins: [
        plugin('mentioned', {
          name: 'Mentioned',
          description: 'Mentioned plugin.',
          available: false,
          callableTools: true,
        }),
        plugin('local', {
          name: 'Local Builder',
          description: 'Plans weekly reviews.',
          actions: [{ name: 'plan_review', description: 'Drafts a plan.', inputFields: ['week'] }],
        }),
        plugin('builtin', {
          name: 'Builtin',
          description: 'Should not appear unless mentioned.',
          source: 'builtin',
        }),
        plugin('stopped', {
          name: 'Stopped',
          available: false,
        }),
      ],
      mentionedPluginIds: ['mentioned'],
    });

    expect(text).toContain('@[Mentioned] (focused by user mention)');
    expect(text).toContain('Local Builder (available in chat');
    expect(text).toContain('plan_review — Drafts a plan. (inputs: week)');
    expect(text).toContain('metadata only');
    expect(text).toContain('never claim its external action ran');
    expect(text).not.toContain('Should not appear unless mentioned.');
    expect(text).not.toContain('Stopped (available in chat');
  });

  it('distinguishes registered callable tools from inert metadata', () => {
    const text = formatPluginChatContext({
      plugins: [
        plugin('callable', { available: true, callableTools: true }),
        plugin('guidance', { available: true, callableTools: false }),
      ],
      mentionedPluginIds: [],
    });

    expect(text).toContain('callable tools registered for this turn');
    expect(text).toContain('metadata only — no callable tool is registered');
  });

  it('returns null when there is nothing relevant to add', () => {
    expect(
      formatPluginChatContext({
        plugins: [plugin('builtin', { source: 'builtin' })],
        mentionedPluginIds: [],
      })
    ).toBeNull();
  });

  it('stays within the prompt budget for many long plugins', () => {
    const plugins = Array.from({ length: 20 }, (_, index) =>
      plugin(`plugin-${index}`, {
        name: `Very Long Plugin Name ${index}`,
        description: 'Long description '.repeat(50),
        actions: [
          {
            name: 'action',
            description: 'Action description '.repeat(20),
            inputFields: ['a', 'b', 'c'],
          },
        ],
      })
    );

    const text = formatPluginChatContext({
      plugins,
      mentionedPluginIds: plugins.map((entry) => entry.id),
    });

    expect(text).not.toBeNull();
    expect(text!.length).toBeLessThanOrEqual(MAX_PLUGIN_CHAT_CONTEXT_CHARS);
  });
});
