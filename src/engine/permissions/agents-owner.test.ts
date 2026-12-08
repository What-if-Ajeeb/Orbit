import { describe, expect, it, vi } from 'vitest';

import {
  MASTER_AGENT,
  channelOwnerAgent,
  getBuiltInAgent,
} from '@/engine/permissions/agents';

vi.mock('expo-crypto', () => ({ randomUUID: () => 'uuid-1' }));

describe('channel owner agent resolution', () => {
  it('resolves built-in specialists by id', () => {
    expect(getBuiltInAgent('research').id).toBe('research');
    expect(channelOwnerAgent('writer').name).toBe('Writing Agent');
  });

  it('falls back to Master for null or unknown owners', () => {
    expect(channelOwnerAgent(null)).toBe(MASTER_AGENT);
    expect(channelOwnerAgent(undefined)).toBe(MASTER_AGENT);
    expect(channelOwnerAgent('not-an-agent')).toBe(MASTER_AGENT);
    expect(getBuiltInAgent('master')).toBe(MASTER_AGENT);
  });
});
