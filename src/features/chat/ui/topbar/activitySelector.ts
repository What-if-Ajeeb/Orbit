import type { AgentTask } from '@/engine/agent-runtime/types';
import { groupForStatus, isUserVisibleTask } from '@/engine/tasks/task-workspace';

export type ChannelActivity = {
  needsInput: boolean;
  running: boolean;
};

export type ChatActivity = {
  needsInputElsewhere: boolean;
  runningElsewhere: boolean;
  perChannel: Record<string, ChannelActivity>;
};

export const EMPTY_ACTIVITY: ChatActivity = Object.freeze({
  needsInputElsewhere: false,
  runningElsewhere: false,
  perChannel: Object.freeze({}) as Record<string, ChannelActivity>,
});

const NO_ATTEMPT_IDS: ReadonlySet<string> = new Set();
const NO_CHANNELS: ReadonlyMap<number, string> = new Map();

/**
 * Reads the existing agent-task rows and keeps only work that is somewhere
 * else: the open conversation is removed before grouping, so the bar can never
 * show a dot for the chat the person is already looking at.
 */
export function selectChatActivity(input: {
  tasks: readonly AgentTask[];
  attemptTaskIds?: ReadonlySet<string>;
  channelIdByConversationId?: ReadonlyMap<number, string>;
  excludeConversationId?: number | null;
}): ChatActivity {
  const {
    tasks,
    attemptTaskIds = NO_ATTEMPT_IDS,
    channelIdByConversationId = NO_CHANNELS,
    excludeConversationId = null,
  } = input;
  let needsInputElsewhere = false;
  let runningElsewhere = false;
  const perChannel: Record<string, ChannelActivity> = {};

  for (const task of tasks) {
    if (
      task.conversationId !== null &&
      task.conversationId === excludeConversationId
    ) {
      continue;
    }

    if (!isUserVisibleTask(task, { hasAttempts: attemptTaskIds.has(task.id) })) {
      continue;
    }

    const group = groupForStatus(task.status);

    if (group !== 'needs-input' && group !== 'working') {
      continue;
    }

    const needsInput = group === 'needs-input';

    if (needsInput) {
      needsInputElsewhere = true;
    } else {
      runningElsewhere = true;
    }

    const channelId =
      task.conversationId === null
        ? undefined
        : channelIdByConversationId.get(task.conversationId);

    if (channelId) {
      const current = perChannel[channelId] ?? { needsInput: false, running: false };
      perChannel[channelId] = {
        needsInput: current.needsInput || needsInput,
        running: current.running || !needsInput,
      };
    }
  }

  if (
    !needsInputElsewhere &&
    !runningElsewhere &&
    Object.keys(perChannel).length === 0
  ) {
    return EMPTY_ACTIVITY;
  }

  return { needsInputElsewhere, runningElsewhere, perChannel };
}

/** Value equality for the selector result, so unchanged work keeps its identity. */
export function sameChatActivity(left: ChatActivity, right: ChatActivity): boolean {
  if (left === right) {
    return true;
  }

  if (
    left.needsInputElsewhere !== right.needsInputElsewhere ||
    left.runningElsewhere !== right.runningElsewhere
  ) {
    return false;
  }

  const leftKeys = Object.keys(left.perChannel);

  if (leftKeys.length !== Object.keys(right.perChannel).length) {
    return false;
  }

  return leftKeys.every((key) => {
    const leftChannel = left.perChannel[key];
    const rightChannel = right.perChannel[key];

    return (
      rightChannel !== undefined &&
      leftChannel.needsInput === rightChannel.needsInput &&
      leftChannel.running === rightChannel.running
    );
  });
}
