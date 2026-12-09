import { describe, expect, it } from 'vitest';

import type { ActivityStatus } from './types';
import { USER_FACING_STATE_COPY, userFacingStatus } from './user-facing-status';

const ALL_STATUSES: ActivityStatus[] = [
  'running',
  'pending',
  'approved',
  'success',
  'denied',
  'failed',
  'cancelled',
  'stopped',
  'blocked',
  'unknown',
  'restored',
];

describe('userFacingStatus', () => {
  it('covers all 11 activity statuses', () => {
    expect(ALL_STATUSES).toHaveLength(11);
    for (const status of ALL_STATUSES) {
      expect(typeof userFacingStatus(status)).toBe('string');
    }
  });

  it.each([
    ['running', 'working'],
    ['pending', 'working'],
    ['approved', 'silent'],
    ['success', 'done'],
    ['denied', 'needs-permission'],
    ['failed', 'couldnt-finish'],
    ['cancelled', 'silent'],
    ['stopped', 'silent'],
    ['blocked', 'needs-permission'],
    ['unknown', 'unconfirmed'],
    ['restored', 'silent'],
  ] as const)('maps %s to %s', (status, expected) => {
    expect(userFacingStatus(status)).toBe(expected);
  });

  it('keeps internal states out of the visible vocabulary', () => {
    expect(userFacingStatus('approved')).toBe('silent');
    expect(userFacingStatus('restored')).toBe('silent');
  });

  it('has copy for every state that can be shown', () => {
    for (const state of ['needs-input', 'needs-permission', 'working', 'done', 'couldnt-finish', 'unconfirmed'] as const) {
      expect(USER_FACING_STATE_COPY[state]).toBeTruthy();
    }
    expect(USER_FACING_STATE_COPY.unconfirmed).toBe("Couldn't confirm - Check and retry");
  });
});
