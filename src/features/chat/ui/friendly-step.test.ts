import { describe, expect, it } from 'vitest';

import { friendlyStepLabel } from './friendly-step';

describe('friendlyStepLabel', () => {
  it('names the work, never the tool', () => {
    expect(friendlyStepLabel('send_email')).toBe('Drafting the email');
    expect(friendlyStepLabel('calendar_create')).toBe('Checking your calendar');
    expect(friendlyStepLabel('create_task')).toBe('Updating your tasks');
    expect(friendlyStepLabel('web_search')).toBe('Searching the web');
    expect(friendlyStepLabel('artifact_update')).toBe('Writing the document');
    expect(friendlyStepLabel('untrusted_content_check')).toBe('Checking what it can trust');
    expect(friendlyStepLabel('sensitive_check')).toBe('Checking what it can trust');
    expect(friendlyStepLabel('outbound_hold')).toBe('Holding a message');
    expect(friendlyStepLabel('task_wait')).toBe('Waiting for the task');
    expect(friendlyStepLabel('ask_user')).toBe('Asking you');
    expect(friendlyStepLabel('json_transform')).toBe('Working through your data');
    expect(friendlyStepLabel('table_summarize')).toBe('Working through your data');
    expect(friendlyStepLabel('dedupe_compare')).toBe('Working through your data');
    expect(friendlyStepLabel('date_time_math')).toBe('Working through your data');
    expect(friendlyStepLabel('skill_propose')).toBe('Preparing a skill for your approval');
  });

  it('falls back to a calm generic label', () => {
    expect(friendlyStepLabel('some_internal_tool')).toBe('Working on it…');
    expect(friendlyStepLabel(undefined)).toBe('Working on it…');
    expect(friendlyStepLabel('')).toBe('Working on it…');
  });

  it('never echoes the tool name', () => {
    for (const tool of ['send_email', 'weird_tool_xyz', 'calendar_search', 'ask_user', 'outbound_hold']) {
      expect(friendlyStepLabel(tool)).not.toContain(tool);
    }
  });
});
