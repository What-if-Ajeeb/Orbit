import { describe, expect, it } from 'vitest';

import {
  buildMeetingEmail,
  meetingProposalCall,
  parseMeetingEmailIntent,
  parseMeetingIntent,
} from '@/engine/hybrid-agent/meeting-actions';

const NOW = new Date(2026, 11, 4, 10, 0, 0).getTime();

describe('meeting intent parsing', () => {
  it('builds a meeting card from Hinglish text', () => {
    const meeting = parseMeetingIntent('Kal shaam 5 baje meeting add karo', NOW);

    expect(meeting).not.toBeNull();
    expect(meeting?.title).toBe('Meeting');

    const start = new Date(meeting!.start);
    const end = new Date(meeting!.end);

    expect(start.getFullYear()).toBe(2026);
    expect(start.getMonth()).toBe(11);
    expect(start.getDate()).toBe(5);
    expect(start.getHours()).toBe(17);
    expect(start.getMinutes()).toBe(0);
    expect(end.getTime() - start.getTime()).toBe(60 * 60 * 1000);
  });

  it('keeps a descriptive title and requested duration', () => {
    const meeting = parseMeetingIntent(
      'Schedule a meeting with Sarah tomorrow at 3pm for 30 minutes',
      NOW
    );

    expect(meeting?.title).toBe('Meeting with Sarah');

    const start = new Date(meeting!.start);
    const end = new Date(meeting!.end);

    expect(start.getDate()).toBe(5);
    expect(start.getHours()).toBe(15);
    expect(end.getTime() - start.getTime()).toBe(30 * 60 * 1000);
  });

  it('accepts a bare meeting phrase when it starts with the meeting noun', () => {
    const meeting = parseMeetingIntent('meeting tomorrow at 5pm', NOW);

    expect(meeting?.title).toBe('Meeting');
    expect(new Date(meeting!.start).getHours()).toBe(17);
  });

  it('extracts an explicit location or video link', () => {
    const withRoom = parseMeetingIntent(
      'meeting tomorrow at 5pm location: Room 4',
      NOW
    );
    const withLink = parseMeetingIntent(
      'meeting tomorrow at 5pm https://meet.google.com/abc-defg-hij',
      NOW
    );

    expect(withRoom?.location).toBe('Room 4');
    expect(withLink?.location).toBe('https://meet.google.com/abc-defg-hij');
  });

  it('does not turn reads, updates, deletes or untimed requests into a card', () => {
    expect(parseMeetingIntent('show my meetings tomorrow', NOW)).toBeNull();
    expect(parseMeetingIntent('reschedule meeting tomorrow at 5pm', NOW)).toBeNull();
    expect(parseMeetingIntent('cancel meeting tomorrow at 5pm', NOW)).toBeNull();
    expect(parseMeetingIntent('meeting add karo', NOW)).toBeNull();
  });

  it('produces the exact calendar proposal call', () => {
    const meeting = parseMeetingIntent('meeting tomorrow at 5pm', NOW)!;
    const call = meetingProposalCall(meeting);

    expect(call.toolName).toBe('agent_action_propose');
    expect(call.args.kind).toBe('calendar');
    expect(call.args.payload).toMatchObject({
      title: 'Meeting',
      start: meeting.start,
      end: meeting.end,
    });
  });
});

describe('meeting invite email parsing', () => {
  it('finds the recipient in a Hinglish invite request', () => {
    expect(
      parseMeetingEmailIntent('Is meeting ka email invite giri@example.com par bhi bhej do')
    ).toEqual({ to: 'giri@example.com' });
  });

  it('requires an address and a meeting reference', () => {
    expect(parseMeetingEmailIntent('Send the meeting invite to giri@example.com')).toEqual({
      to: 'giri@example.com',
    });
    expect(parseMeetingEmailIntent('Send an email to giri@example.com')).toBeNull();
    expect(parseMeetingEmailIntent('Send the meeting invite')).toBeNull();
  });

  it('builds a complete meeting invite body', () => {
    const email = buildMeetingEmail(
      {
        id: 'cal_123',
        title: 'Meeting',
        notes: 'Project sync',
        location: 'https://meet.google.com/abc',
        startAt: NOW,
        endAt: NOW + 60 * 60 * 1000,
        allDay: false,
        timezone: 'UTC',
      },
      'giri@example.com'
    );

    expect(email.to).toBe('giri@example.com');
    expect(email.subject).toBe('Meeting invite: Meeting');
    expect(email.body).toContain('Meeting: Meeting');
    expect(email.body).toContain('Location: https://meet.google.com/abc');
    expect(email.body).toContain('Notes: Project sync');
    expect(email.body).toContain('Meeting ID: cal_123');
  });
});
