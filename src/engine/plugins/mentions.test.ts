import { describe, expect, it } from 'vitest';

import {
  activePluginMentionQuery,
  buildPluginMentionCandidates,
  buildPluginTurnContext,
  formatPluginMentionNotice,
  formatPluginMentionToken,
  insertPluginMentionToken,
  pluginChatPrompt,
  parsePluginMentionTokens,
  removePluginMentionTokens,
  resolvePluginMentions,
  type PluginMentionCandidate,
} from '@/engine/plugins/mentions';
import type { PluginSummary } from '@/engine/plugins/types';

function candidate(
  id: string,
  name: string,
  overrides: Partial<PluginMentionCandidate> = {}
): PluginMentionCandidate {
  return {
    id,
    name,
    icon: 'extension-puzzle-outline',
    available: true,
    exposesTools: true,
    description: '',
    actions: [],
    callableTools: true,
    source: 'builtin',
    ...overrides,
  };
}

function summary(
  id: string,
  name: string,
  overrides: Omit<Partial<PluginSummary>, 'manifest'> & {
    manifest?: Partial<PluginSummary['manifest']>;
  } = {}
): PluginSummary {
  const { manifest, ...rest } = overrides;

  return {
    manifest: {
      manifestVersion: 1,
      pluginId: id,
      name,
      version: '1.0.0',
      description: 'Test plugin.',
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
      mcpTools: [],
      events: { emits: [], listens: [] },
      lifecycleHooks: [],
      dataSchemaVersion: 1,
      updatePolicy: 'manual',
      ...manifest,
    },
    trustLevel: 'official',
    source: 'builtin',
    status: 'running',
    enabled: true,
    running: true,
    grantedPermissions: ['ai.invoke'],
    missingPermissions: [],
    installedAt: 1,
    updatedAt: 1,
    error: null,
    health: {
      status: 'healthy',
      failures: 0,
      lastError: null,
      lastCheckedAt: 1,
    },
    legacy: false,
    hasUpdate: false,
    ...rest,
  };
}

describe('plugin mention parser', () => {
  it('parses multiple plain-text tokens', () => {
    const tokens = parsePluginMentionTokens(
      'Use @[Weather] and @[Calendar](orbit.calendar) before replying.'
    );

    expect(tokens).toHaveLength(2);
    expect(tokens[0]).toMatchObject({ name: 'Weather', pluginId: null });
    expect(tokens[1]).toMatchObject({ name: 'Calendar', pluginId: 'orbit.calendar' });
    expect(tokens[1].raw).toBe('@[Calendar](orbit.calendar)');
  });

  it('normalises whitespace and skips empty tokens', () => {
    expect(parsePluginMentionTokens('@[  Morning   Brief  ]')).toMatchObject([
      { name: 'Morning Brief' },
    ]);
    expect(parsePluginMentionTokens('@[] @[ ]')).toEqual([]);
  });

  it('ignores tokens inside inline and fenced code spans', () => {
    expect(
      parsePluginMentionTokens(
        'Try `@[Weather]` or ```\n@[Calendar]\n``` then @[Mail].'
      )
    ).toMatchObject([{ name: 'Mail' }]);
  });

  it('keeps scanning after an unmatched backtick', () => {
    expect(parsePluginMentionTokens('Use ` then @[Mail] later')).toMatchObject([
      { name: 'Mail' },
    ]);
  });

  it('does not treat an at-sign inside a word as a candidate range', () => {
    expect(activePluginMentionQuery('mail@example.com', 16)).toBeNull();
    expect(activePluginMentionQuery('ask @Wea', 8)).toEqual({ start: 4, query: 'Wea' });
    expect(activePluginMentionQuery('@', 1)).toEqual({ start: 0, query: '' });
  });

  it('inserts a token over the active query and keeps the stored text plain', () => {
    expect(insertPluginMentionToken('ask @Wea', { start: 8, end: 8 }, candidate('weather', 'Weather')))
      .toEqual({ text: 'ask @[Weather] ', cursor: 15 });

    expect(
      insertPluginMentionToken('ask @Wea', { start: 4, end: 8 }, candidate('weather', 'Weather'))
    ).toEqual({ text: 'ask @[Weather] ', cursor: 15 });
  });

  it('uses the id form only when the display name cannot be a token', () => {
    expect(formatPluginMentionToken({ id: 'a', name: 'Weather' })).toBe('@[Weather]');
    expect(formatPluginMentionToken({ id: 'a', name: 'Notes [beta]' })).toBe(
      '@[Notes (beta)](a)'
    );
  });

  it('builds a prefilled chat prompt focused on one plugin', () => {
    expect(pluginChatPrompt({ id: 'builder', name: 'Weekly Planner' })).toBe(
      'How can I use @[Weekly Planner]?'
    );
  });
});

describe('plugin mention resolution', () => {
  const weather = candidate('weather', 'Weather');
  const mail = candidate('mail', 'Mail');

  it('resolves available plugins and dedupes repeated mentions', () => {
    const result = resolvePluginMentions(
      'Use @[Weather] twice @[Weather](weather) and @[Mail].',
      [weather, mail]
    );

    expect(result.mentions.map((item) => item.id)).toEqual(['weather', 'mail']);
    expect(result.unresolved).toEqual([]);
  });

  it('reports disabled plugins and ignores them for scope', () => {
    const disabled = candidate('weather', 'Weather', { available: false });
    const result = resolvePluginMentions('Use @[Weather].', [disabled]);

    expect(result.mentions).toEqual([]);
    expect(result.unresolved).toEqual([{ name: 'Weather', reason: 'disabled' }]);
    expect(formatPluginMentionNotice(result.unresolved)).toBe(
      'Weather is disabled, so its tools won’t be used.'
    );
  });

  it('reports missing and ambiguous mentions', () => {
    const duplicate = candidate('weather2', 'Weather');
    const result = resolvePluginMentions('@[Weather] @[Nope]', [weather, duplicate]);

    expect(result.unresolved).toEqual([
      { name: 'Weather', reason: 'ambiguous' },
      { name: 'Nope', reason: 'missing' },
    ]);
    expect(formatPluginMentionNotice(result.unresolved)).toContain('No available plugin');
    expect(formatPluginMentionNotice(result.unresolved)).toContain('More than one plugin');
  });

  it('prefers the one available plugin when names collide', () => {
    const disabled = candidate('weather-old', 'Weather', { available: false });
    const result = resolvePluginMentions('@[Weather]', [disabled, weather]);

    expect(result.mentions.map((item) => item.id)).toEqual(['weather']);
  });

  it('removes every token for a plugin and its trailing space', () => {
    expect(
      removePluginMentionTokens(
        'Use @[Weather] and @[Weather](weather) then send.',
        'weather',
        [weather]
      )
    ).toBe('Use and then send.');
  });
});

describe('mention candidates', () => {
  it('keeps installed plugins that declare or register tools', () => {
    const candidates = buildPluginMentionCandidates(
      [
        summary('weather', 'Weather'),
        summary('quiet', 'Quiet', {
          manifest: { capabilities: [], mcpTools: [] },
        }),
        summary('disabled', 'Disabled tools', { status: 'disabled', enabled: false }),
        summary('runtime', 'Runtime tools', {
          manifest: { capabilities: [], mcpTools: [] },
        }),
      ],
      ['plugin__runtime__search', 'create_task']
    );

    expect(candidates.map((item) => item.id)).toEqual(['disabled', 'runtime', 'weather']);
    expect(candidates.find((item) => item.id === 'disabled')?.available).toBe(false);
    expect(candidates.find((item) => item.id === 'quiet')).toBeUndefined();
  });

  it('drops legacy and uninstalled plugins', () => {
    expect(
      buildPluginMentionCandidates(
        [
          summary('legacy', 'Legacy', { legacy: true }),
          summary('available', 'Available', { status: 'available', enabled: false }),
        ],
        []
      )
    ).toEqual([]);
  });

  it('flattens manifest names so chips and prompt notes stay one line', () => {
    const [item] = buildPluginMentionCandidates(
      [summary('inline', 'Bad\nPlugin')],
      []
    );

    expect(item.name).toBe('Bad Plugin');
  });

  it('exposes bounded purpose and action metadata without marking them callable', () => {
    const [item] = buildPluginMentionCandidates(
      [
        summary('builder', 'Builder', {
          source: 'local',
          trustLevel: 'local',
          manifest: {
            description: '  Plans   weekly reviews\nand check-ins. ',
            mcpTools: [
              {
                name: 'plan_review',
                description: 'Drafts a weekly review plan.',
                inputSchema: {
                  type: 'object',
                  properties: { week: { type: 'string' }, focus: { type: 'string' } },
                },
              },
            ],
          },
        }),
      ],
      []
    );

    expect(item).toMatchObject({
      description: 'Plans weekly reviews and check-ins.',
      callableTools: false,
      source: 'local',
      exposesTools: true,
      actions: [
        {
          name: 'plan_review',
          description: 'Drafts a weekly review plan.',
          inputFields: ['week', 'focus'],
        },
      ],
    });
  });

  it('marks registered plugin tools as callable', () => {
    const [item] = buildPluginMentionCandidates(
      [summary('mail', 'Mail')],
      ['plugin__mail__search_inbox']
    );

    expect(item.callableTools).toBe(true);
    expect(item.exposesTools).toBe(true);
  });
});

describe('plugin turn context', () => {
  const planner = candidate('planner', 'Planner', {
    description: 'Plans weekly reviews.',
    callableTools: false,
    source: 'local',
    actions: [{ name: 'plan_review', description: 'Drafts a plan.', inputFields: ['week'] }],
  });
  const weather = candidate('weather', 'Weather', {
    description: 'Forecasts.',
    callableTools: true,
  });

  it('resolves mentions with callable flags and adds bounded notes', () => {
    const context = buildPluginTurnContext('Use @[Planner]', [planner, weather]);

    expect(context.mentionedPlugins).toEqual([
      { id: 'planner', name: 'Planner', callable: false },
    ]);
    expect(context.pluginContextNotes).toHaveLength(1);
    expect(context.pluginContextNotes[0]).toContain('@[Planner] (focused by user mention)');
    expect(context.pluginContextNotes[0]).toContain('plan_review');
  });

  it('can omit unmentioned local plugins for strict channel turns', () => {
    const context = buildPluginTurnContext('Hello', [planner, weather], {
      includeUnmentionedLocal: false,
    });

    expect(context.mentionedPlugins).toEqual([]);
    expect(context.pluginContextNotes).toEqual([]);
  });
});
