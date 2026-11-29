import type { SQLiteDatabase } from 'expo-sqlite';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { agentToolRegistry } from '@/lib/ai/tool-registry';

import { CONNECTION_TOOLS, CONNECTION_TOOL_NAMES } from './tools';
import { ConnectionError } from './types';

const apiMocks = vi.hoisted(() => ({
  gmailSearch: vi.fn(),
  gmailRead: vi.fn(),
  gmailDraft: vi.fn(),
  gmailSend: vi.fn(),
  calendarSearch: vi.fn(),
  calendarCreate: vi.fn(),
  calendarUpdate: vi.fn(),
  driveSearch: vi.fn(),
  driveRead: vi.fn(),
  driveTrash: vi.fn(),
  slackListChannels: vi.fn(),
}));

vi.mock('./api', () => apiMocks);

const db = {} as SQLiteDatabase;

describe('connection tools', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('registers real Gmail, Calendar and Drive tools with provenance', () => {
    for (const name of CONNECTION_TOOL_NAMES) {
      expect(agentToolRegistry.get(name)).not.toBeNull();
    }

    const gmailSend = agentToolRegistry.get('google_gmail_send');
    expect(gmailSend?.meta).toMatchObject({
      source: 'connection',
      pluginId: 'connection.gmail',
      permissions: ['connection.gmail.write'],
    });
    expect(CONNECTION_TOOLS.some((tool) => tool.connectionId === 'google_calendar')).toBe(true);

    const slackChannels = agentToolRegistry.get('slack_channels_list');
    expect(slackChannels?.meta).toMatchObject({
      source: 'connection',
      pluginId: 'connection.slack',
      permissions: ['connection.slack.read'],
    });
  });

  it('returns a safe failure when the account is not authorized', async () => {
    apiMocks.gmailSearch.mockRejectedValue(
      new ConnectionError('unauthorized', 'Gmail is not connected.', 'gmail')
    );

    const result = await agentToolRegistry.execute(
      { db, userId: 1 },
      'google_gmail_search',
      '{"query":"release"}'
    );

    expect(JSON.parse(result.content)).toMatchObject({
      ok: false,
      error: 'Gmail is not connected.',
    });
    expect(result.trace).toContain('failed');
  });

  it('exposes pagination parameters on list tools', () => {
    const gmailSearch = agentToolRegistry.get('google_gmail_search');
    const calendarSearch = agentToolRegistry.get('google_calendar_search');
    const driveSearch = agentToolRegistry.get('google_drive_search');
    const slackChannels = agentToolRegistry.get('slack_channels_list');

    expect(gmailSearch?.definition.parameters.properties).toMatchObject({ pageToken: { type: 'string' } });
    expect(calendarSearch?.definition.parameters.properties).toMatchObject({ pageToken: { type: 'string' } });
    expect(driveSearch?.definition.parameters.properties).toMatchObject({ pageToken: { type: 'string' } });
    expect(slackChannels?.definition.parameters.properties).toMatchObject({ cursor: { type: 'string' } });
  });

  it('forwards the abort signal to connection API calls', async () => {
    apiMocks.gmailSearch.mockResolvedValue({ ok: true });
    const controller = new AbortController();

    await agentToolRegistry.execute(
      { db, userId: 1, signal: controller.signal },
      'google_gmail_search',
      '{"query":"release","pageToken":"next"}'
    );

    expect(apiMocks.gmailSearch).toHaveBeenCalledWith(
      1,
      expect.objectContaining({ query: 'release', pageToken: 'next' }),
      controller.signal
    );
  });

  it('does not call the remote API after cancellation', async () => {
    const controller = new AbortController();
    controller.abort();

    const result = await agentToolRegistry.execute(
      { db, userId: 1, signal: controller.signal },
      'google_gmail_search',
      '{"query":"release"}'
    );

    expect(JSON.parse(result.content)).toMatchObject({ ok: false });
    expect(apiMocks.gmailSearch).not.toHaveBeenCalled();
  });
});
