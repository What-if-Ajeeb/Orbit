import { describe, expect, it, vi } from 'vitest';

import { isStatusIntentText, routeDeterministically } from '@/engine/agent-runtime/capability-router';

vi.mock('react-native', () => ({ Platform: { OS: 'ios' } }));
vi.mock('expo-crypto', () => ({ randomUUID: () => 'uuid-1' }));
vi.mock('@/engine/agent-runtime/agent-settings', () => ({
  isToolAllowedForAgent: (
    config: { toolAccessMode?: string; allowedTools?: string[] } | undefined,
    toolName: string
  ) =>
    config?.toolAccessMode === 'selected'
      ? Array.isArray(config?.allowedTools) && config.allowedTools.includes(toolName)
      : true,
}));
vi.mock('@/engine/skills/skills', () => ({ WEB_SEARCH_TOOL_NAME: 'skill_web_search_search_web' }));
vi.mock('@/engine/memory/tools', () => ({
  MEMORY_REMEMBER_TOOL_NAME: 'memory_remember',
  MEMORY_RECALL_TOOL_NAME: 'memory_recall',
  MEMORY_FORGET_TOOL_NAME: 'memory_forget',
}));
vi.mock('@/engine/plugins/demand', () => ({ inferDemandCapabilities: () => [] }));
vi.mock('@/shared/utils/dates', () => ({
  parseTaskText: (text: string) => ({ title: text.trim(), hasTime: false, dueAt: null }),
}));
vi.mock('@/engine/ai/tool-registry', () => {
  const names = new Set(['list_tasks', 'create_task', 'complete_task', 'channels_status', 'app_resolve', 'app_action']);
  return {
    agentToolRegistry: {
      get: (name: string) => (names.has(name) ? { definition: { name } } : null),
      descriptors: () => [],
      register: () => undefined,
      execute: async () => ({ content: '{"ok":true}', success: true }),
    },
    toolFail: (message: string) => JSON.stringify({ ok: false, error: message }),
  };
});

describe('status intent detection', () => {
  it.each([
    'Kal kya karna tha?',
    'aaj ka kaam batao',
    'aaj ka status?',
    'kya pending hai',
    "what's pending",
    'what do I have today',
    "what's my status",
    'pending',
    'status',
  ])('matches status question: %s', (text) => {
    expect(isStatusIntentText(text)).toBe(true);
  });

  it.each([
    'Aaj ke email kya hain?',
    'pending wali file bhej do',
    'status report likhne me madad karo',
    'Summarize my status with AI',
    'email ka reply likho',
    'what is the status of my email to John?',
  ])('does not match ordinary chat: %s', (text) => {
    expect(isStatusIntentText(text)).toBe(false);
  });

  it('routes a status question to channels_status deterministically', () => {
    expect(routeDeterministically({ text: 'Kal kya karna tha?' })).toMatchObject({
      kind: 'handled',
      calls: [{ toolName: 'channels_status', args: {} }],
    });
  });

  it('denies the route when the tool is not enabled for the agent', () => {
    const result = routeDeterministically({
      text: 'aaj ka kaam',
      agentConfig: {
        toolAccessMode: 'selected',
        allowedTools: [],
      } as never,
    });

    expect(result).toMatchObject({ kind: 'denied', toolName: 'channels_status' });
  });

  it('keeps ordinary task listing on list_tasks', () => {
    expect(routeDeterministically({ text: 'what are my pending tasks' })).toMatchObject({
      kind: 'handled',
      calls: [{ toolName: 'list_tasks' }],
    });
  });

  it('routes an app hand-off straight to app_action before any capability route', () => {
    expect(routeDeterministically({ text: 'Open WhatsApp and find bhai' })).toMatchObject({
      kind: 'partial',
      calls: [
        {
          toolName: 'app_action',
          args: { targetAppQuery: 'WhatsApp', action: 'launch' },
        },
      ],
    });
  });

  it('parses an exact message and recipient for app_action', () => {
    expect(
      routeDeterministically({ text: 'Send good morning to bhai on WhatsApp' })
    ).toMatchObject({
      kind: 'partial',
      calls: [
        {
          toolName: 'app_action',
          args: {
            targetAppQuery: 'WhatsApp',
            action: 'send_message',
            recipient: 'bhai',
            body: 'good morning',
          },
        },
      ],
    });

    expect(routeDeterministically({ text: 'bhai ko good morning message karo' })).toMatchObject({
      calls: [
        {
          toolName: 'app_action',
          args: { action: 'send_message', recipient: 'bhai', body: 'good morning' },
        },
      ],
    });
  });

  it('falls back to app_resolve when the action is incomplete', () => {
    expect(routeDeterministically({ text: 'WhatsApp pe message bhejo' })).toMatchObject({
      kind: 'partial',
      calls: [{ toolName: 'app_resolve', args: { query: 'WhatsApp' } }],
    });
  });
});
