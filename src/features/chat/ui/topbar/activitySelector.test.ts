import { describe, expect, it } from 'vitest';

import type { AgentTask, AgentTaskStatus } from '@/engine/agent-runtime/types';

import {
  EMPTY_ACTIVITY,
  sameChatActivity,
  selectChatActivity,
} from './activitySelector';

function task(
  id: string,
  status: AgentTaskStatus,
  overrides: Partial<AgentTask> = {}
): AgentTask {
  return {
    id,
    userId: 1,
    conversationId: 42,
    projectId: '',
    parentTaskId: null,
    subagentId: null,
    kind: 'workflow',
    title: id,
    status,
    phase: 'ai',
    input: {},
    result: null,
    verification: null,
    error: null,
    attempts: 1,
    maxAttempts: 3,
    priority: 0,
    idempotencyKey: null,
    leaseOwner: null,
    leaseUntil: null,
    budget: {},
    grants: [],
    createdAt: 100,
    updatedAt: 100,
    startedAt: null,
    finishedAt: null,
    nextRunAt: null,
    ...overrides,
  };
}

const CHANNELS = new Map([
  [10, 'ch_design'],
  [11, 'ch_inbox'],
]);

describe('selectChatActivity', () => {
  it('returns the shared empty value when there is no other work', () => {
    expect(selectChatActivity({ tasks: [] })).toBe(EMPTY_ACTIVITY);
    expect(
      selectChatActivity({
        tasks: [task('done', 'completed'), task('failed', 'failed')],
      })
    ).toBe(EMPTY_ACTIVITY);
  });

  it('separates running from needs-input work', () => {
    const activity = selectChatActivity({
      tasks: [
        task('run', 'running', { conversationId: 10 }),
        task('approve', 'awaiting_approval', { conversationId: 11 }),
      ],
      channelIdByConversationId: CHANNELS,
    });

    expect(activity.runningElsewhere).toBe(true);
    expect(activity.needsInputElsewhere).toBe(true);
    expect(activity.perChannel).toEqual({
      ch_design: { needsInput: false, running: true },
      ch_inbox: { needsInput: true, running: false },
    });
  });

  it('never counts the open conversation', () => {
    const activity = selectChatActivity({
      tasks: [
        task('mine', 'running', { conversationId: 12 }),
        task('other', 'running', { conversationId: 10 }),
      ],
      channelIdByConversationId: new Map([[12, 'ch_open'], ...CHANNELS]),
      excludeConversationId: 12,
    });

    expect(activity.runningElsewhere).toBe(true);
    expect(activity.perChannel).toEqual({
      ch_design: { needsInput: false, running: true },
    });
  });

  it('keeps plain chat turns out unless they have attempts', () => {
    const quiet = task('quiet', 'running', { kind: 'turn' });
    const attempted = task('attempted', 'running', { kind: 'turn' });
    const approval = task('approval', 'awaiting_approval', { kind: 'turn' });

    expect(selectChatActivity({ tasks: [quiet] })).toBe(EMPTY_ACTIVITY);
    expect(
      selectChatActivity({ tasks: [quiet], attemptTaskIds: new Set(['quiet']) })
        .runningElsewhere
    ).toBe(true);
    expect(
      selectChatActivity({
        tasks: [attempted],
        attemptTaskIds: new Set(['attempted']),
      }).runningElsewhere
    ).toBe(true);
    expect(
      selectChatActivity({ tasks: [approval] }).needsInputElsewhere
    ).toBe(true);
  });

  it('merges both states on one channel', () => {
    const activity = selectChatActivity({
      tasks: [
        task('run', 'running', { conversationId: 10 }),
        task('pause', 'paused', { conversationId: 10 }),
      ],
      channelIdByConversationId: CHANNELS,
    });

    expect(activity.perChannel.ch_design).toEqual({
      needsInput: true,
      running: true,
    });
    expect(activity.needsInputElsewhere).toBe(true);
  });

  it('counts work without a conversation globally but not per channel', () => {
    const activity = selectChatActivity({
      tasks: [task('scheduled', 'running', { conversationId: null })],
      channelIdByConversationId: CHANNELS,
    });

    expect(activity.runningElsewhere).toBe(true);
    expect(activity.perChannel).toEqual({});
  });
});

describe('sameChatActivity', () => {
  it('compares by value, not object identity', () => {
    const left = {
      needsInputElsewhere: true,
      runningElsewhere: false,
      perChannel: { ch_a: { needsInput: true, running: false } },
    };
    const right = {
      needsInputElsewhere: true,
      runningElsewhere: false,
      perChannel: { ch_a: { needsInput: true, running: false } },
    };

    expect(sameChatActivity(left, right)).toBe(true);
    expect(sameChatActivity(left, EMPTY_ACTIVITY)).toBe(false);
    expect(
      sameChatActivity(left, {
        ...right,
        perChannel: { ch_a: { needsInput: true, running: true } },
      })
    ).toBe(false);
    expect(
      sameChatActivity(left, { ...right, perChannel: { ch_b: { needsInput: true, running: false } } })
    ).toBe(false);
    expect(sameChatActivity(left, { ...right, runningElsewhere: true })).toBe(false);
  });
});
