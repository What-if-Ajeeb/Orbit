import { describe, expect, it } from 'vitest';

import type { LlmToolDefinition } from '../ai/types';
import type { RuntimeHistoryItem } from '../agent-runtime/types';

import {
  assembleTurnMessages,
  assembleTurnTools,
  CHANNEL_CORE_TOOL_NAMES,
  isBoundPluginTool,
  isChannelCoreTool,
} from './turn-request-assembly';

const tool = (name: string): LlmToolDefinition => ({
  name,
  description: name,
  parameters: { type: 'object', properties: {} },
});

describe('turn request assembly', () => {
  it('builds a valid provider transcript with empty toolCalls on assistant history', () => {
    const history: RuntimeHistoryItem[] = [
      { role: 'user', content: 'hi' },
      { role: 'assistant', content: 'hello' },
    ];

    expect(assembleTurnMessages({ system: 'system', history })).toEqual([
      { role: 'system', content: 'system' },
      { role: 'user', content: 'hi' },
      { role: 'assistant', content: 'hello', toolCalls: [] },
    ]);
  });

  it('keeps attachment-only user turns non-empty', () => {
    const history: RuntimeHistoryItem[] = [
      {
        role: 'user',
        content: '',
        attachments: [{ name: 'photo.png', kind: 'image', mimeType: 'image/png', data: 'abc' }],
      },
    ];

    const messages = assembleTurnMessages({ system: 's', history });
    expect(messages[1]).toMatchObject({
      role: 'user',
      content: '[Attached image: photo.png]',
    });
  });

  it('limits history to the newest messages', () => {
    const history: RuntimeHistoryItem[] = Array.from({ length: 25 }, (_, index) => ({
      role: index % 2 === 0 ? ('user' as const) : ('assistant' as const),
      content: `m${index}`,
    }));

    const messages = assembleTurnMessages({ system: 's', history, maxMessages: 3 });
    expect(messages).toHaveLength(4);
    expect(messages[1]).toMatchObject({ content: 'm22' });
    expect(messages[3]).toMatchObject({ content: 'm24' });
  });

  it('applies allowed-tool and web-search filters', () => {
    const tools = [tool('a'), tool('b'), tool('web_search')];

    expect(
      assembleTurnTools({
        tools,
        allowedTool: (name) => name !== 'b',
        webSearchDisabled: true,
        webSearchToolName: 'web_search',
      }).map((item) => item.name)
    ).toEqual(['a']);
  });

  it('covers every real task, artifact and calendar tool with the core constant', () => {
    // Keep this list in sync with TASK_TOOLS / ARTIFACT_TOOLS / CALENDAR_TOOLS
    // in src/lib/ai/*-tools.ts; importing those modules here would pull Expo
    // into this otherwise pure assembly suite.
    const registryCoreNames = [
      'create_task',
      'list_tasks',
      'complete_task',
      'update_task',
      'delete_task',
      'artifact_create',
      'artifact_update',
      'artifact_edit',
      'artifact_read',
      'artifact_append',
      'artifact_list',
      'calendar_search',
      'calendar_create',
      'calendar_update',
      'calendar_delete',
    ];

    for (const name of registryCoreNames) {
      expect(CHANNEL_CORE_TOOL_NAMES).toContain(name);
      expect(isChannelCoreTool(name)).toBe(true);
    }

    expect(CHANNEL_CORE_TOOL_NAMES).toContain('ask_user');
    expect(isChannelCoreTool('calendar_future_tool')).toBe(true);
    expect(isChannelCoreTool('google_gmail_search')).toBe(false);
    expect(isBoundPluginTool('plugin__mail__search_inbox', 'mail')).toBe(true);
    expect(isBoundPluginTool('plugin__orbit_builtin_mail__search', 'orbit.builtin.mail')).toBe(
      true
    );
    expect(isBoundPluginTool('plugin__other__search', 'mail')).toBe(false);
  });

  it('keeps bound plugin tools when per-turn selection drops them, without bypassing permissions', () => {
    const tools = [
      tool('plugin__mail__search_inbox'),
      tool('plugin__other__search'),
      tool('create_task'),
    ];
    const selectedTool = (name: string) => name !== 'plugin__mail__search_inbox';

    expect(
      assembleTurnTools({
        tools,
        allowedTool: () => true,
        selectedTool,
        channelPluginId: 'mail',
      }).map((item) => item.name)
    ).toEqual(['plugin__mail__search_inbox', 'plugin__other__search', 'create_task']);

    // The permission/agent gate is never bypassed by channel scope.
    expect(
      assembleTurnTools({
        tools,
        allowedTool: (name) => name !== 'plugin__mail__search_inbox',
        channelPluginId: 'mail',
      }).map((item) => item.name)
    ).toEqual(['plugin__other__search', 'create_task']);

    // Without a bound plugin, selection applies as before.
    expect(
      assembleTurnTools({ tools, selectedTool }).map((item) => item.name)
    ).toEqual(['plugin__other__search', 'create_task']);
  });

  it('restricts strict channels to bound plugin tools plus the core set', () => {
    const tools = [
      tool('plugin__mail__search_inbox'),
      tool('plugin__other__search'),
      tool('create_task'),
      tool('artifact_read'),
      tool('calendar_search'),
      tool('ask_user'),
      tool('google_gmail_search'),
    ];

    expect(
      assembleTurnTools({
        tools,
        channelPluginId: 'mail',
        onlyBoundPluginTools: true,
      }).map((item) => item.name)
    ).toEqual([
      'plugin__mail__search_inbox',
      'create_task',
      'artifact_read',
      'calendar_search',
      'ask_user',
    ]);

    // Permission-denied core tools are still dropped in strict mode.
    expect(
      assembleTurnTools({
        tools,
        allowedTool: (name) => name !== 'create_task',
        channelPluginId: 'mail',
        onlyBoundPluginTools: true,
      }).map((item) => item.name)
    ).toEqual([
      'plugin__mail__search_inbox',
      'artifact_read',
      'calendar_search',
      'ask_user',
    ]);
  });

  it('ignores missing core tools instead of failing strict assembly', () => {
    const tools = [tool('plugin__mail__search_inbox'), tool('google_gmail_search')];

    expect(
      assembleTurnTools({
        tools,
        channelPluginId: 'mail',
        onlyBoundPluginTools: true,
      }).map((item) => item.name)
    ).toEqual(['plugin__mail__search_inbox']);
  });
});
