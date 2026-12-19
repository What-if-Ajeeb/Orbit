import { describe, expect, it } from 'vitest';

import { rankInbox } from './mailTriage';

const NOW = Date.UTC(2026, 11, 19, 12, 0);

function message(overrides: Record<string, unknown> = {}) {
  return {
    id: 'm1',
    subject: 'Hello',
    from: 'maya@example.com',
    date: new Date(NOW - 60_000).toISOString(),
    body: 'Can you confirm?',
    ...overrides,
  };
}

describe('rankInbox', () => {
  it('puts urgent unanswered mail first', () => {
    const ranked = rankInbox(
      [
        message({ id: 'low', subject: 'Newsletter', from: 'news@example.com' }),
        message({ id: 'urgent', subject: 'URGENT: invoice overdue' }),
      ],
      NOW
    );

    expect(ranked[0].id).toBe('urgent');
    expect(ranked[0].reasons).toContain('Urgent wording');
  });

  it('marks bulk mail as not needing a reply and lowers it', () => {
    const ranked = rankInbox(
      [message({ id: 'bulk', from: 'no-reply@example.com' })],
      NOW
    );

    expect(ranked[0].needsReply).toBe(false);
    expect(ranked[0].urgency).toBeLessThan(0);
  });

  it('ages up old messages and keeps a stable order on ties', () => {
    const ranked = rankInbox(
      [
        message({ id: 'b', date: new Date(NOW - 2 * 86_400_000).toISOString() }),
        message({ id: 'a', date: new Date(NOW - 2 * 86_400_000).toISOString() }),
      ],
      NOW
    );

    expect(ranked.map((item) => item.id)).toEqual(['a', 'b']);
    expect(ranked[0].reasons).toContain('Older than a day');
  });
});
