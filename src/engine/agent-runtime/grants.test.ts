import { describe, expect, it } from 'vitest';

import { hasActiveGrant, isActiveGrant } from '@/engine/agent-runtime/grants';

describe('capability grants', () => {
  it('accepts an active grant for the requested tool', () => {
    expect(isActiveGrant({ toolName: 'calendar_create' }, 'calendar_create')).toBe(true);
    expect(isActiveGrant({ toolName: 'calendar_create', status: 'active' }, 'calendar_create')).toBe(true);
  });

  it('rejects a revoked grant', () => {
    expect(isActiveGrant({ toolName: 'calendar_create', status: 'revoked' }, 'calendar_create')).toBe(false);
  });

  it('rejects an expired grant and accepts one that has not expired', () => {
    const now = 1_000;

    expect(isActiveGrant({ toolName: 'calendar_create', expiresAt: now - 1 }, 'calendar_create', now)).toBe(false);
    expect(isActiveGrant({ toolName: 'calendar_create', expiresAt: now + 1 }, 'calendar_create', now)).toBe(true);
  });

  it('rejects a grant for a different tool', () => {
    expect(isActiveGrant({ toolName: 'calendar_search' }, 'calendar_create')).toBe(false);
  });

  it('finds any active grant among several for the same tool', () => {
    const now = 1_000;
    const grants = [
      { toolName: 'calendar_create', status: 'revoked' as const },
      { toolName: 'calendar_create', expiresAt: now - 1 },
      { toolName: 'calendar_create', expiresAt: now + 1 },
    ];

    expect(hasActiveGrant(grants, 'calendar_create', now)).toBe(true);
    expect(hasActiveGrant(grants.slice(0, 2), 'calendar_create', now)).toBe(false);
    expect(hasActiveGrant([], 'calendar_create', now)).toBe(false);
  });
});
