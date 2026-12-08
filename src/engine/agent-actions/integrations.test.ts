import { describe, expect, it } from 'vitest';

import { getAgentActionIntegration } from '@/engine/agent-actions/integrations';

describe('calendar agent action integration', () => {
  const calendar = getAgentActionIntegration('calendar');

  function toolName(payload: Record<string, unknown>): string {
    const resolve = calendar?.toolName;

    if (typeof resolve !== 'function') {
      throw new Error('Expected a dynamic tool name.');
    }

    return resolve(payload);
  }

  it('targets the local calendar tools with local permissions', () => {
    expect(calendar).not.toBeNull();
    expect(calendar?.requiredPermissions).toEqual(['calendar.write']);
    expect(toolName({ operation: 'create' })).toBe('calendar_create');
    expect(toolName({ operation: 'update' })).toBe('calendar_update');
  });

  it('maps card fields to the local tool argument names', () => {
    expect(
      calendar?.buildArgs({
        operation: 'create',
        title: 'Team standup',
        start: '2026-11-20T09:00:00Z',
        end: '2026-11-20T10:00:00Z',
        notes: 'Daily sync',
        location: 'Room 2',
      })
    ).toEqual({
      title: 'Team standup',
      start: '2026-11-20T09:00:00Z',
      end: '2026-11-20T10:00:00Z',
      notes: 'Daily sync',
      location: 'Room 2',
    });

    expect(
      calendar?.buildArgs({
        operation: 'update',
        eventId: 'evt_1',
        start: '2026-11-20T18:00:00Z',
      })
    ).toEqual({ eventId: 'evt_1', start: '2026-11-20T18:00:00Z' });
  });

  it('accepts the legacy summary and description payload fields', () => {
    expect(
      calendar?.buildArgs({
        operation: 'create',
        summary: 'Legacy card event',
        start: '2026-11-20T09:00:00Z',
        description: 'Mapped to notes',
      })
    ).toEqual({
      title: 'Legacy card event',
      start: '2026-11-20T09:00:00Z',
      notes: 'Mapped to notes',
    });
  });

  it('requires a title and start for new events but not for updates', () => {
    expect(calendar?.validate({ operation: 'create', start: '2026-11-20T09:00:00Z' })).toContain(
      'title'
    );
    expect(calendar?.validate({ operation: 'create', title: 'Standup' })).toContain('start');
    expect(calendar?.validate({ operation: 'update', eventId: 'evt_1' })).toBeNull();
  });
});
