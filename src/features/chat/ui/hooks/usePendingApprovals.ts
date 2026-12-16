import { useSyncExternalStore } from 'react';

import { permissionManager, type PermissionRequestRecord } from '@/engine/permissions/index';

const EMPTY_STATE = { queue: [] as PermissionRequestRecord[] };

function subscribe(listener: () => void): () => void {
  return permissionManager.subscribe?.(listener) ?? (() => undefined);
}

function snapshot() {
  const state = permissionManager.getState();
  return state && Array.isArray(state.queue) ? state : EMPTY_STATE;
}

/** Pending approvals for one user and, when given, one conversation. */
export function usePendingApprovals(
  userId: number | null,
  conversationId: number | null
): PermissionRequestRecord[] {
  const state = useSyncExternalStore(subscribe, snapshot, snapshot);

  if (userId === null) {
    return [];
  }

  return (state.queue ?? []).filter(
    (request) =>
      request.userId === userId &&
      (conversationId === null || request.conversationId === conversationId)
  );
}
