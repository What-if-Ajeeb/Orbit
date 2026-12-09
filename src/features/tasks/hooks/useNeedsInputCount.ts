import { useFocusEffect } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { useCallback, useState } from 'react';

import {
  listAgentTaskAttemptTaskIds,
  listAgentTasks,
} from '@/engine/agent-runtime/task-manager';
import { groupForStatus, isUserVisibleTask } from '@/engine/tasks/task-workspace';
import { useSession } from '@/platform/auth/context';

/**
 * Number of user-visible agent tasks waiting on the person (needs input).
 * Read-only mirror of the Tasks screen filter, used for the nav badge.
 */
export function useNeedsInputCount(): number {
  const db = useSQLiteContext();
  const { user } = useSession();
  const userId = user?.id;
  const [count, setCount] = useState(0);

  useFocusEffect(
    useCallback(() => {
      if (userId === undefined) {
        return;
      }

      let active = true;

      void (async () => {
        try {
          const [tasks, attemptTaskIds] = await Promise.all([
            listAgentTasks(db, userId, 200),
            listAgentTaskAttemptTaskIds(db, userId),
          ]);

          if (!active) return;

          setCount(
            tasks.filter(
              (task) =>
                isUserVisibleTask(task, { hasAttempts: attemptTaskIds.has(task.id) }) &&
                groupForStatus(task.status) === 'needs-input'
            ).length
          );
        } catch {
          if (active) setCount(0);
        }
      })();

      return () => {
        active = false;
      };
    }, [db, userId])
  );

  return count;
}
