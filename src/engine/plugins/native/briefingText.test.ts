import { describe, expect, it } from 'vitest';

import {
  formatEveningReport,
  formatMeetingPrep,
  formatMorningBrief,
} from './briefingText';

const NOW = Date.UTC(2026, 11, 19, 9, 0);

describe('briefing text', () => {
  it('builds a morning brief from real sections', () => {
    const text = formatMorningBrief({
      now: NOW,
      timezone: 'UTC',
      events: [{ title: 'Standup', startAt: NOW + 3_600_000, endAt: NOW + 5_400_000 }],
      tasks: [{ title: 'Send invoice', dueAt: NOW + 7_200_000 }],
      channels: [
        { name: 'travel', unread: true },
        { name: 'design', unread: false },
      ],
    });

    expect(text).toContain('Morning brief');
    expect(text).toContain('Standup');
    expect(text).toContain('Send invoice');
    expect(text).toContain('# travel has unread messages');
    expect(text).not.toContain('# design has unread messages');
  });

  it('builds an evening report', () => {
    const text = formatEveningReport({
      now: NOW,
      timezone: 'UTC',
      done: [{ title: 'Finished deck' }],
      open: [{ title: 'Pay rent' }],
      tomorrow: [{ title: 'Kickoff', startAt: NOW + 86_400_000, endAt: NOW + 90_000_000 }],
    });

    expect(text).toContain('Evening report');
    expect(text).toContain('Finished deck');
    expect(text).toContain('Pay rent');
    expect(text).toContain('Kickoff');
  });

  it('builds a meeting prep with minutes and open tasks', () => {
    const text = formatMeetingPrep({
      now: NOW,
      timezone: 'UTC',
      event: {
        title: 'Harbor sync',
        startAt: NOW + 30 * 60_000,
        endAt: NOW + 60 * 60_000,
        location: 'Meet',
      },
      tasks: [{ title: 'Prepare numbers' }],
    });

    expect(text).toContain('starts in 30 min');
    expect(text).toContain('Harbor sync');
    expect(text).toContain('Where: Meet');
    expect(text).toContain('Prepare numbers');
  });
});
