import { beforeEach, describe, expect, it, vi } from 'vitest';

import { ConnectionError } from '../connections/types';
import {
  buildCalendarFindings,
  buildGmailFindings,
  scanCalendarSource,
  scanGmailSource,
  type CalendarEventInput,
  type GmailMeta,
} from './external-sources';

const mocks = vi.hoisted(() => ({
  gmailSearch: vi.fn(),
  gmailMessageMeta: vi.fn(),
  calendarSearch: vi.fn(),
}));

vi.mock('../connections/api', () => ({
  gmailSearch: mocks.gmailSearch,
  gmailMessageMeta: mocks.gmailMessageMeta,
  calendarSearch: mocks.calendarSearch,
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

function event(overrides: Partial<CalendarEventInput> = {}): CalendarEventInput {
  return {
    id: 'evt_1',
    summary: 'Team standup',
    start: new Date(NOW + H).toISOString(),
    location: 'Meet',
    htmlLink: 'https://calendar.google.com/calendar/event?eid=abc',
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

  it('keeps upcoming calendar events and drops stale or distant ones', () => {
    const findings = buildCalendarFindings(
      [
        event(),
        event({ id: 'past', start: new Date(NOW - 2 * H).toISOString() }),
        event({ id: 'far', start: new Date(NOW + 30 * H).toISOString() }),
        event({ id: 'second', start: new Date(NOW + 3 * H).toISOString(), summary: 'Review' }),
      ],
      NOW
    );

    expect(findings.map((item) => item.itemId)).toEqual(['evt_1', 'second']);
    expect(findings[0]).toMatchObject({
      fingerprint: 'calendar:evt_1:event',
      title: 'Team standup',
      detail: 'Meet',
      deepLink: 'https://calendar.google.com/calendar/event?eid=abc',
    });
  });

  it('keeps an all-day event for the current local day after midnight', () => {
    const findings = buildCalendarFindings(
      [
        event({ id: 'all-day', summary: 'Launch day', start: '2026-01-02' }),
        event({ id: 'yesterday', summary: 'Old all-day', start: '2026-01-01' }),
      ],
      NOW
    );

    expect(findings.map((item) => item.itemId)).toEqual(['all-day']);
    expect(findings[0]).toMatchObject({ title: 'Launch day', kind: 'event' });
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

  it('returns a connected status and real events for calendar', async () => {
    mocks.calendarSearch.mockResolvedValueOnce({
      events: [
        {
          id: 'evt_1',
          summary: 'Team standup',
          start: event().start,
          location: 'Meet',
          htmlLink: event().htmlLink,
        },
      ],
    });

    const result = await scanCalendarSource(1, NOW);

    expect(result.status).toMatchObject({ source: 'calendar', state: 'ready' });
    expect(result.status.detail).toContain('1 event');
    expect(result.findings[0]?.title).toBe('Team standup');
  });

  it('marks calendar unavailable when OAuth is not configured', async () => {
    mocks.calendarSearch.mockRejectedValueOnce(
      new ConnectionError('not_configured', 'Missing client id', 'google_calendar')
    );

    const result = await scanCalendarSource(1, NOW);

    expect(result.findings).toEqual([]);
    expect(result.status).toMatchObject({ state: 'unavailable' });
  });
});
