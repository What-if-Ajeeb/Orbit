import { describe, expect, it } from 'vitest';

import { friendlyStepLabel } from './friendly-step';

describe('friendlyStepLabel', () => {
  it('names the work, never the tool', () => {
    expect(friendlyStepLabel('send_email')).toBe('Drafting the email');
    expect(friendlyStepLabel('calendar_create')).toBe('Checking your calendar');
    expect(friendlyStepLabel('create_task')).toBe('Updating your tasks');
    expect(friendlyStepLabel('web_search')).toBe('Searching the web');
    expect(friendlyStepLabel('artifact_update')).toBe('Writing the document');
  });

  it('falls back to a calm generic label', () => {
    expect(friendlyStepLabel('some_internal_tool')).toBe('Working on it…');
    expect(friendlyStepLabel(undefined)).toBe('Working on it…');
    expect(friendlyStepLabel('')).toBe('Working on it…');
  });

  it('never echoes the tool name', () => {
    for (const tool of ['send_email', 'weird_tool_xyz', 'calendar_search']) {
      expect(friendlyStepLabel(tool)).not.toContain(tool);
    }
  });
});
