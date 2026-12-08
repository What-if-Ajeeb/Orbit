import { beforeEach, describe, expect, it, vi } from 'vitest';

import { ConnectionError } from '@/platform/connections/types';
import { buildGmailFindings, scanGmailSource, type GmailMeta } from '@/engine/monitoring/external-sources';

const mocks = vi.hoisted(() => ({
  gmailSearch: vi.fn(),
  gmailMessageMeta: vi.fn(),
}));

vi.mock('@/platform/connections/api', () => ({
  gmailSearch: mocks.gmailSearch,
  gmailMessageMeta: mocks.gmailMessageMeta,
}));

const NOW = new Date(2026, 0, 2, 9, 0, 0).getTime();
const H = 60 * 60 * 1000;

function gmail(overrides: Partial<GmailMeta> = {}): GmailMeta {
  return {
    id: 'msg_1',
    threadId: 'thread_1',
    subject: 'Invoice for December',
    from: 'Billing <billing@example.com>',
    date: new Date(NOW - H).toUTCString(),
    internalDate: NOW - H,
    labelIds: ['UNREAD', 'INBOX'],
    ...overrides,
  };
}

describe('external monitoring sources', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('builds one Gmail finding per unread thread with provider metadata only', () => {
    const findings = buildGmailFindings(
      [
        gmail({ id: 'old', internalDate: NOW - 2 * H }),
        gmail({ id: 'new', internalDate: NOW - 30 * 60 * 1000 }),
        gmail({ id: 'read', threadId: 'thread_2', labelIds: ['INBOX'] }),
      ],
      NOW
    );

    expect(findings).toHaveLength(1);
    expect(findings[0]).toMatchObject({
      fingerprint: 'gmail:thread_1:unread',
      title: 'Invoice for December',
      detail: 'From Billing <billing@example.com>',
      sourceRef: 'new',
      priority: 45,
      occurredAt: NOW - 30 * 60 * 1000,
    });
    expect(findings[0]?.deepLink).toContain('#inbox/thread_1');
  });

  it('reports disconnected sources honestly and keeps no placeholder findings', async () => {
    mocks.gmailSearch.mockRejectedValueOnce(
      new ConnectionError('unauthorized', 'Gmail is not connected.', 'gmail')
    );

    const result = await scanGmailSource(1, NOW);

    expect(result.findings).toEqual([]);
    expect(result.status).toMatchObject({
      source: 'gmail',
      state: 'disconnected',
    });
    expect(result.status.detail).toContain('Connect Gmail');
  });

  it('reads metadata only for listed unread messages', async () => {
    mocks.gmailSearch.mockResolvedValueOnce({
      messages: [{ id: 'msg_1' }, { id: 'msg_2' }],
    });
    mocks.gmailMessageMeta.mockImplementation(async (_userId: number, id: string) =>
      id === 'msg_1' ? gmail() : Promise.reject(new Error('rate limited'))
    );

    const result = await scanGmailSource(1, NOW);

    expect(mocks.gmailMessageMeta).toHaveBeenCalledTimes(2);
    expect(result.findings).toHaveLength(1);
    expect(result.status.state).toBe('ready');
    expect(result.status.detail).toContain('some messages could not be checked');
    expect(result.complete).toBe(false);
  });
});
