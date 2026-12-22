import { useFocusEffect } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { useCallback, useMemo, useState } from 'react';
import { AppState } from 'react-native';

import {
  listAgentTaskAttemptTaskIds,
  listAgentTasks,
} from '@/engine/agent-runtime/task-manager';
import { permissionManager } from '@/engine/permissions/index';
import { useChannels } from '@/features/channels';
import {
  EMPTY_ACTIVITY,
  sameChatActivity,
  selectChatActivity,
  type ChatActivity,
} from '@/features/chat/ui/topbar/activitySelector';
import { useSession } from '@/platform/auth/context';

/** Background work is re-read at this cadence while the chat is focused. */
export const ACTIVITY_REFRESH_MS = 15_000;

/**
 * Read-only activity elsewhere, selected from the existing agent-task store.
 * Refreshes on focus, app foreground, permission events and a slow interval;
 * the selector keeps the previous object whenever the selected values did not
 * change, so a streaming reply cannot push new props into the bar or sheet.
 */
export function useChatActivity({
  activeConversationId,
}: {
  activeConversationId: number | null;
}): ChatActivity {
  const db = useSQLiteContext();
  const { user } = useSession();
  const { channels } = useChannels();
  const userId = user?.id;
  const [activity, setActivity] = useState<ChatActivity>(EMPTY_ACTIVITY);

  const channelIdByConversationId = useMemo(() => {
    const map = new Map<number, string>();

    for (const channel of channels) {
      if (channel.archivedAt === null && channel.conversationId !== null) {
        map.set(channel.conversationId, channel.id);
      }
    }

    return map;
  }, [channels]);

  useFocusEffect(
    useCallback(() => {
      if (userId === undefined) {
        return;
      }

      let active = true;

      const read = async () => {
        try {
          const [tasks, attemptTaskIds] = await Promise.all([
            listAgentTasks(db, userId, 200),
            listAgentTaskAttemptTaskIds(db, userId),
          ]);

          if (!active) {
            return;
          }

          const next = selectChatActivity({
            tasks,
            attemptTaskIds,
            channelIdByConversationId,
            excludeConversationId: activeConversationId,
          });
          setActivity((current) =>
            sameChatActivity(current, next) ? current : next
          );
        } catch {
          if (active) {
            setActivity(EMPTY_ACTIVITY);
          }
        }
      };

      void read();
      const unsubscribe = permissionManager.subscribe?.(() => {
        void read();
      });
      const interval = setInterval(() => {
        void read();
      }, ACTIVITY_REFRESH_MS);
      const appState = AppState.addEventListener('change', (state) => {
        if (state === 'active') {
          void read();
        }
      });

      return () => {
        active = false;
        unsubscribe?.();
        clearInterval(interval);
        appState.remove();
      };
    }, [activeConversationId, channelIdByConversationId, db, userId])
  );

  return activity;
}
