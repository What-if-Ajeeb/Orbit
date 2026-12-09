import type { ActivityStatus } from './types';

/**
 * What the person is allowed to see. Everything else is internal mechanics and
 * stays silent (it still lives in the activity journal).
 */
export type UserFacingTaskState =
  | 'needs-input'
  | 'needs-permission'
  | 'working'
  | 'done'
  | 'couldnt-finish'
  | 'unconfirmed'
  | 'silent';

const STATUS_TO_USER_STATE: Record<ActivityStatus, UserFacingTaskState> = {
  running: 'working',
  pending: 'working',
  // Approved but not executed yet: internal, the approval card already spoke.
  approved: 'silent',
  success: 'done',
  denied: 'needs-permission',
  failed: 'couldnt-finish',
  cancelled: 'silent',
  stopped: 'silent',
  blocked: 'needs-permission',
  unknown: 'unconfirmed',
  // Recovered work: the outcome appears in Tasks, not as activity mechanics.
  restored: 'silent',
};

/**
 * Pure mapping from the journal status to a user state. No reconciliation, no
 * timing, no side effects: callers decide where a state is rendered.
 */
export function userFacingStatus(status: ActivityStatus): UserFacingTaskState {
  return STATUS_TO_USER_STATE[status] ?? 'silent';
}

/** Copy for every state that can be shown. `silent` has none by definition. */
export const USER_FACING_STATE_COPY: Record<
  Exclude<UserFacingTaskState, 'silent'>,
  string
> = {
  'needs-input': 'Needs your input',
  'needs-permission': 'Needs permission',
  working: 'Working on it…',
  done: 'Done',
  'couldnt-finish': "Couldn't finish",
  unconfirmed: "Couldn't confirm - Check and retry",
};
