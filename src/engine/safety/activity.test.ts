import { describe, expect, it } from 'vitest';

import { createTestDatabase } from '@/testing/node-sqlite';
import { ActivityStore } from '@/engine/safety/activity';
import type { ActivityInput } from '@/engine/safety/types';

function activity(overrides: Partial<ActivityInput> = {}): ActivityInput {
  return {
    userId: 1,
    agentId: 'agent-a',
    agentName: 'Agent A',
    toolName: 'calendar_create',
    action: 'Create meeting',
    status: 'success',
    ...overrides,
  };
}

describe('ActivityStore.listForAgent', () => {
  it('filters by agent in SQL so a busier agent cannot hide its rows', async () => {
    const db = createTestDatabase();
    const store = new ActivityStore(db);

    for (let index = 0; index < 5; index += 1) {
      await store.append(
        activity({
          agentId: 'agent-b',
          agentName: 'Agent B',
          action: `B action ${index}`,
          conversationId: 7,
        })
      );
    }

    await store.append(activity({ action: 'A task', conversationId: 7 }));
    await store.append(activity({ action: 'A global', conversationId: null }));

    const rows = await store.listForAgent(1, 'agent-a', { conversationId: 7, limit: 2 });

    expect(rows.map((row) => row.action)).toEqual(['A global', 'A task']);
    expect(rows.every((row) => row.agentId === 'agent-a')).toBe(true);
  });

  it('keeps other users and other conversations out', async () => {
    const db = createTestDatabase();
    const store = new ActivityStore(db);

    await store.append(activity({ conversationId: 7, action: 'wanted' }));
    await store.append(activity({ conversationId: 8, action: 'other chat' }));
    await store.append(activity({ userId: 2, conversationId: 7, action: 'other user' }));

    const rows = await store.listForAgent(1, 'agent-a', { conversationId: 7 });

    expect(rows.map((row) => row.action)).toEqual(['wanted']);
  });
});
