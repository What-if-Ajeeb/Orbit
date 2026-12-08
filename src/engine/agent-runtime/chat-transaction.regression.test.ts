import { describe, expect, it, vi } from 'vitest';

import { appendAgentTaskEvent } from '@/engine/agent-runtime/task-manager';
import { grantBuddyReward } from '@/engine/buddy/reward-ledger';
import { createSqliteChatStore } from '@/engine/chat/chat-store';
import { createTestDatabase } from '@/testing/node-sqlite';
import { ActivityStore } from '@/engine/safety/activity';

vi.mock('expo-crypto', () => {
  let counter = 0;
  return { randomUUID: () => `uuid-${++counter}` };
});

describe('chat and Buddy transactions on one connection', () => {
  it('serializes concurrent reward, task-event, activity and message writes', async () => {
    const db = createTestDatabase();
    const now = Date.now();

    await db.runAsync('INSERT INTO users (id, name) VALUES (?, ?)', 1, 'Test user');
    await db.runAsync(
      `INSERT INTO user_buddies
        (id, user_id, species_id, current_form_id, level, xp, bond, is_active,
         unlocked_forms, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      'buddy-1',
      1,
      'fox',
      'fox_base',
      1,
      0,
      10,
      1,
      '[]',
      now,
      now
    );

    const store = createSqliteChatStore(db);
    const conversation = await store.createConversation(1, 'Thread', 'research');
    const activity = new ActivityStore(db);

    const results = await Promise.all([
      grantBuddyReward(db, 1, 'buddy-1', 'taskComplete', 'task-1', now),
      appendAgentTaskEvent(db, {
        taskId: 'task-1',
        userId: 1,
        type: 'task.completed',
        payload: { verified: true, priority: 1 },
        createdAt: now,
      }),
      activity.append({
        userId: 1,
        conversationId: conversation.id,
        agentId: 'research',
        agentName: 'Research Agent',
        toolName: 'test_write',
        action: 'verify',
        status: 'success',
        createdAt: now,
      }),
      store.addMessage(1, conversation.id, 'assistant', 'Done', [], [], {
        agentTaskId: 'task-1',
      }),
    ]);

    expect(results[0]).toMatchObject({ granted: true });
    expect(results[1]).toMatchObject({ type: 'task.completed' });
    expect(results[2]).toMatchObject({ status: 'success' });
    expect(results[3]).toMatchObject({ role: 'assistant', content: 'Done' });

    expect(await db.getAllAsync('SELECT id FROM buddy_reward_ledger')).toHaveLength(1);
    expect(await db.getAllAsync("SELECT id FROM agent_task_events WHERE type = 'task.completed'")).toHaveLength(1);
    expect(await db.getAllAsync('SELECT id FROM agent_activity')).toHaveLength(1);
    expect(await db.getAllAsync('SELECT id FROM messages')).toHaveLength(1);

    db.close();
  });
});
