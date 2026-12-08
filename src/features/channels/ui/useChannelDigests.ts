import { useFocusEffect } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { useCallback, useState } from 'react';

import { useSession } from '@/platform/auth/context';
import { getChannelStore } from '@/engine/channels/index';

/**
 * One-line digest summary per channel id. Loads stored rows on focus and
 * best-effort refreshes missing ones; every failure simply omits the entry
 * so channel lists stay usable without digests.
 */
export function useChannelDigests(
  channels: readonly { id: string }[]
): Record<string, string> {
  const db = useSQLiteContext();
  const { user } = useSession();
  const [summaries, setSummaries] = useState<Record<string, string>>({});
  const idsKey = channels.map((channel) => channel.id).join(',');
  const userId = user?.id;

  useFocusEffect(
    useCallback(() => {
      if (userId === undefined || !idsKey) {
        setSummaries({});
        return undefined;
      }

      let active = true;

      void (async () => {
        try {
          const store = getChannelStore(db);
          const entries: [string, string][] = [];

          for (const channelId of idsKey.split(',')) {
            let digest = await store.getChannelDigest(userId, channelId).catch(() => null);

            if (!digest) {
              digest = await store
                .refreshChannelDigest(userId, channelId)
                .catch(() => null);
            }

            if (digest) {
              entries.push([channelId, digest.summary]);
            }
          }

          if (active && entries.length > 0) {
            setSummaries(Object.fromEntries(entries));
          }
        } catch {
          // Digests are decorative; never block channel lists on them.
        }
      })();

      return () => {
        active = false;
      };
    }, [db, idsKey, userId])
  );

  return summaries;
}
