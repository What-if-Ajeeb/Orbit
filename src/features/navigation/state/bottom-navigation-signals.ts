import type { SQLiteDatabase } from 'expo-sqlite';

import type { AgentTaskKind, AgentTaskStatus } from '@/engine/agent-runtime/types';
import {
  buildConversationScopeFilter,
  type Scope,
} from '@/engine/channels/scope';
import { groupForStatus, isUserVisibleTask } from '@/engine/tasks/task-workspace';

/** Small attention dots on the three footer slots. */
export type BottomNavDots = {
  chat: boolean;
  tasks: boolean;
  make: boolean;
};

/**
 * Only the fields the dot needs. `unreadIsCheckIn` marks a channel whose
 * unread activity is entirely check-ins, so the check-ins mute can hide it
 * without hiding ordinary unread messages.
 */
export type ChatDotChannel = {
  id: string;
  setId: string | null;
  muted: boolean;
  unread: boolean;
  archivedAt: number | null;
  unreadIsCheckIn?: boolean;
};

export type DotTask = {
  id: string;
  kind: string;
  status: string;
  attempts?: number;
};

export type DotWorkflowRun = {
  status: string;
};

export type ChatDotInput = {
  channels: readonly ChatDotChannel[];
  scope: Scope;
  /** User preference that hides check-in-only unread from the chat dot. */
  checkInsMuted?: boolean;
};

export function channelMatchesScope(
  channel: Pick<ChatDotChannel, 'id' | 'setId'>,
  scope: Scope
): boolean {
  if (scope.kind === 'everything') {
    return true;
  }

  if (scope.kind === 'set') {
    return channel.setId === scope.setId;
  }

  return channel.id === scope.channelId;
}

/** A channel in scope has unread messages; muted channels and muted check-ins never count. */
export function computeChatDot({
  channels,
  scope,
  checkInsMuted = false,
}: ChatDotInput): boolean {
  return channels.some(
    (channel) =>
      channel.archivedAt == null &&
      channelMatchesScope(channel, scope) &&
      channel.unread &&
      !channel.muted &&
      !(checkInsMuted && channel.unreadIsCheckIn === true)
  );
}

/**
 * Tasks in the needs-input group. Callers pass tasks already narrowed to the
 * active scope (see `loadBottomNavSignals`), mirroring the Tasks screen filter.
 */
export function computeTasksDot(tasks: readonly DotTask[]): boolean {
  return tasks.some(
    (task) =>
      isUserVisibleTask(
        { kind: task.kind as AgentTaskKind, status: task.status as AgentTaskStatus },
        { hasAttempts: (task.attempts ?? 0) > 0 }
      ) && groupForStatus(task.status as AgentTaskStatus) === 'needs-input'
  );
}

/** A workflow run that is still in progress. */
export function computeMakeDot(runs: readonly DotWorkflowRun[]): boolean {
  return runs.some((run) => run.status === 'running');
}

export type BottomNavDotInput = {
  channels: readonly ChatDotChannel[];
  tasks: readonly DotTask[];
  workflowRuns: readonly DotWorkflowRun[];
  scope: Scope;
  checkInsMuted?: boolean;
};

export function computeBottomNavDots({
  channels,
  tasks,
  workflowRuns,
  scope,
  checkInsMuted = false,
}: BottomNavDotInput): BottomNavDots {
  return {
    chat: computeChatDot({ channels, scope, checkInsMuted }),
    tasks: computeTasksDot(tasks),
    make: computeMakeDot(workflowRuns),
  };
}

export type BottomNavSignalRows = {
  tasks: DotTask[];
  workflowRuns: DotWorkflowRun[];
};

export const EMPTY_BOTTOM_NAV_SIGNALS: BottomNavSignalRows = {
  tasks: [],
  workflowRuns: [],
};

/**
 * Scoped task and workflow rows for the dots. Both filters join through the
 * conversation's channel, so a set/channel scope never counts another scope's
 * work; Everything keeps the existing all-rows behavior.
 */
export async function loadBottomNavSignals(
  db: SQLiteDatabase,
  userId: number,
  scope: Scope
): Promise<BottomNavSignalRows> {
  const taskScope = buildConversationScopeFilter(scope, 't.conversation_id');
  const runScope = buildConversationScopeFilter(scope, 'r.conversation_id');

  const [tasks, workflowRuns] = await Promise.all([
    db.getAllAsync<DotTask>(
      `SELECT t.id, t.kind, t.status, t.attempts
       FROM agent_tasks t
       WHERE t.user_id = ? ${taskScope.clause}
       ORDER BY t.created_at DESC LIMIT 500`,
      userId,
      ...taskScope.params
    ),
    db.getAllAsync<DotWorkflowRun>(
      `SELECT r.status
       FROM workflow_runs r
       WHERE r.user_id = ? ${runScope.clause}
       ORDER BY r.id DESC LIMIT 200`,
      userId,
      ...runScope.params
    ),
  ]);

  return { tasks, workflowRuns };
}
