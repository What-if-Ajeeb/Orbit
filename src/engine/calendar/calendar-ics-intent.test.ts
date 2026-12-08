import { describe, expect, it } from 'vitest';

import {
  isCalendarExportIntent,
  isCalendarIcsAttachment,
  isCalendarImportIntent,
  isIcsFileName,
  isIcsMimeType,
} from '@/engine/calendar/calendar-ics-intent';

describe('calendar file detection', () => {
  it('recognizes calendar MIME types and extensions', () => {
    expect(isIcsMimeType('text/calendar')).toBe(true);
    expect(isIcsMimeType('text/calendar; charset=utf-8')).toBe(true);
    expect(isIcsMimeType('application/ics')).toBe(true);
    expect(isIcsMimeType('text/plain')).toBe(false);
    expect(isIcsFileName('Team.ICS')).toBe(true);
    expect(isIcsFileName('team.txt')).toBe(false);
  });

  it('accepts an octet-stream upload when the file name is .ics', () => {
    expect(
      isCalendarIcsAttachment({
        name: 'team.ics',
        mimeType: 'application/octet-stream',
      })
    ).toBe(true);
    expect(
      isCalendarIcsAttachment({ name: 'photo.png', mimeType: 'image/png' })
    ).toBe(false);
  });
});

describe('calendar import intent', () => {
  it('treats a bare attachment as an import', () => {
    expect(isCalendarImportIntent('')).toBe(true);
    expect(isCalendarImportIntent('   ')).toBe(true);
  });

  it('treats attachment-only messages built by chat as an import', () => {
    const synthetic =
      '[Attached document: team.ics]\nBEGIN:VCALENDAR\nBEGIN:VEVENT\nEND:VEVENT\nEND:VCALENDAR';

    expect(isCalendarImportIntent(synthetic)).toBe(true);
    expect(isCalendarExportIntent(synthetic)).toBe(false);
  });

  it('recognizes English and Hinglish import requests', () => {
    expect(isCalendarImportIntent('Import my calendar')).toBe(true);
    expect(isCalendarImportIntent('Ye calendar events add kar do')).toBe(true);
    expect(isCalendarImportIntent('ics file daal do')).toBe(true);
    expect(isCalendarImportIntent('Ye file merge karo')).toBe(true);
    expect(isCalendarImportIntent('Calendar import karo')).toBe(true);
  });

  it('leaves unrelated chat alone', () => {
    expect(isCalendarImportIntent('Kal ke events dikhao')).toBe(false);
    expect(isCalendarImportIntent('Meeting cancel kar do')).toBe(false);
    expect(isCalendarImportIntent('Add task pay bill')).toBe(false);
  });
});

describe('calendar export intent', () => {
  it('recognizes export requests', () => {
    expect(isCalendarExportIntent('Export my calendar')).toBe(true);
    expect(isCalendarExportIntent('Calendar backup banao')).toBe(true);
    expect(isCalendarExportIntent('Calendar ka ics file banao')).toBe(true);
    expect(isCalendarExportIntent('ICS file share kar do')).toBe(true);
  });

  it('does not treat ordinary event chat as an export', () => {
    expect(isCalendarExportIntent('Kal ke events dikhao')).toBe(false);
    expect(isCalendarExportIntent('Calendar event banao kal 5 baje')).toBe(false);
    expect(isCalendarExportIntent('Meeting cancel kar do')).toBe(false);
  });
});
