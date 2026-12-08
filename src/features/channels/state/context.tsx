import { useSQLiteContext } from 'expo-sqlite';
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type PropsWithChildren,
} from 'react';
import { AppState } from 'react-native';

import { useSession } from '@/platform/auth/context';
import {
  getChannelStore,
  type Channel,
  type ChannelInput,
  type ChannelStatus,
  type ChannelUpdateInput,
} from '@/engine/channels/index';

type ChannelsContextValue = {
  channels: readonly Channel[];
  ready: boolean;
  error: string | null;
  refresh: () => Promise<void>;
  createChannel: (input: ChannelInput) => Promise<Channel>;
  createChannelForPlugin: (
    pluginId: string,
    preferredName: string
  ) => Promise<Channel>;
  saveConversationAsChannel: (
    conversationId: number,
    input: ChannelInput
  ) => Promise<Channel>;
  renameChannel: (channelId: string, name: string) => Promise<Channel>;
  updateChannel: (
    channelId: string,
    input: ChannelUpdateInput
  ) => Promise<Channel>;
  setChannelMuted: (
    channelId: string,
    muted: boolean
  ) => Promise<void>;
  setChannelPlugin: (
    channelId: string,
    pluginId: string | null
  ) => Promise<void>;
  archiveChannel: (channelId: string) => Promise<void>;
  moveChannel: (channelId: string, targetIndex: number) => Promise<void>;
  markChannelRead: (channelId: string, readAt?: number) => Promise<void>;
  /** Recomputes one channel's stored digest; null when the channel is gone. */
  refreshChannelDigest: (channelId: string) => Promise<ChannelStatus | null>;
};

const ChannelsContext = createContext<ChannelsContextValue | null>(null);
const EMPTY_CHANNELS: readonly Channel[] = [];

function unavailable(): Promise<never> {
  return Promise.reject(
    new Error('Channels are only available inside the signed-in app.')
  );
}

const FALLBACK_VALUE: ChannelsContextValue = {
  channels: [],
  ready: true,
  error: null,
  refresh: async () => undefined,
  createChannel: unavailable,
  createChannelForPlugin: unavailable,
  saveConversationAsChannel: unavailable,
  renameChannel: unavailable,
  updateChannel: unavailable,
  setChannelMuted: unavailable,
  setChannelPlugin: unavailable,
  archiveChannel: unavailable,
  moveChannel: unavailable,
  markChannelRead: unavailable,
  refreshChannelDigest: unavailable,
};

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : 'The channel could not be updated.';
}

/**
 * Shared channel state for the sidebar and channel screens. SQLite remains the
 * source of truth; every mutation reloads the list so unread dots, ordering and
 * archived rows cannot drift between surfaces.
 */
export function ChannelsProvider({ children }: PropsWithChildren) {
  const db = useSQLiteContext();
  const { user } = useSession();
  const userId = user?.id;
  const [channels, setChannels] = useState<Channel[]>([]);
  const [channelsUserId, setChannelsUserId] = useState<number | undefined>(undefined);
  const [readyUserId, setReadyUserId] = useState<number | undefined>(undefined);
  const [error, setError] = useState<string | null>(null);
  const requestId = useRef(0);
  const mounted = useRef(true);
  const visibleChannels = channelsUserId === userId ? channels : EMPTY_CHANNELS;
  const ready = userId !== undefined && readyUserId === userId;

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  /** Best-effort stale-digest sweep; failures never affect channel loading. */
  const sweepStaleDigests = useCallback(
    (uid: number) => {
      void getChannelStore(db)
        .refreshStaleChannelDigests(uid)
        .catch(() => undefined);
    },
    [db]
  );

  const refresh = useCallback(async () => {
    const id = requestId.current + 1;
    requestId.current = id;

    if (userId === undefined) {
      setError(null);
      return;
    }

    try {
      const list = await getChannelStore(db).listChannels(userId);

      if (mounted.current && id === requestId.current) {
        setChannels(list);
        setChannelsUserId(userId);
        setError(null);
      }
    } catch (loadError) {
      if (mounted.current && id === requestId.current) {
        setError(errorMessage(loadError));
      }
    } finally {
      if (mounted.current && id === requestId.current) {
        setReadyUserId(userId);
        sweepStaleDigests(userId);
      }
    }
  }, [db, sweepStaleDigests, userId]);

  useEffect(() => {
    if (userId === undefined) {
      return;
    }

    const id = requestId.current + 1;
    requestId.current = id;

    void (async () => {
      try {
        const list = await getChannelStore(db).listChannels(userId);

        if (mounted.current && id === requestId.current) {
          setChannels(list);
          setChannelsUserId(userId);
          setError(null);
        }
      } catch (loadError) {
        if (mounted.current && id === requestId.current) {
          setError(errorMessage(loadError));
        }
      } finally {
        if (mounted.current && id === requestId.current) {
          setReadyUserId(userId);
          sweepStaleDigests(userId);
        }
      }
    })();
  }, [db, sweepStaleDigests, userId]);

  useEffect(() => {
    const subscription = AppState.addEventListener('change', (state) => {
      if (state === 'active') {
        void refresh();
      }
    });

    return () => subscription.remove();
  }, [refresh]);

  const createChannel = useCallback(
    async (input: ChannelInput) => {
      if (userId === undefined) {
        return unavailable();
      }

      const channel = await getChannelStore(db).createChannel(userId, input);
      await refresh();
      return channel;
    },
    [db, refresh, userId]
  );

  const createChannelForPlugin = useCallback(
    async (pluginId: string, preferredName: string) => {
      if (userId === undefined) {
        return unavailable();
      }

      const store = getChannelStore(db);
      const current = await store.listChannels(userId, { includeArchived: true });
      const existing = current.find((channel) => channel.pluginId === pluginId);

      if (existing && existing.archivedAt === null) {
        return existing;
      }

      const name = await store.suggestChannelName(userId, preferredName);
      const channel = await store.createChannel(userId, { name, pluginId });
      await refresh();
      return channel;
    },
    [db, refresh, userId]
  );

  const saveConversationAsChannel = useCallback(
    async (conversationId: number, input: ChannelInput) => {
      if (userId === undefined) {
        return unavailable();
      }

      const channel = await getChannelStore(db).saveConversationAsChannel(
        userId,
        conversationId,
        input
      );
      await refresh();
      return channel;
    },
    [db, refresh, userId]
  );

  const renameChannel = useCallback(
    async (channelId: string, name: string) => {
      if (userId === undefined) {
        return unavailable();
      }

      const channel = await getChannelStore(db).renameChannel(userId, channelId, name);
      await refresh();
      return channel;
    },
    [db, refresh, userId]
  );

  const updateChannel = useCallback(
    async (channelId: string, input: ChannelUpdateInput) => {
      if (userId === undefined) {
        return unavailable();
      }

      const channel = await getChannelStore(db).updateChannel(userId, channelId, input);
      await refresh();
      return channel;
    },
    [db, refresh, userId]
  );

  const setChannelMuted = useCallback(
    async (channelId: string, muted: boolean) => {
      if (userId === undefined) {
        return unavailable();
      }

      await getChannelStore(db).setChannelMuted(userId, channelId, muted);
      await refresh();
    },
    [db, refresh, userId]
  );

  const setChannelPlugin = useCallback(
    async (channelId: string, pluginId: string | null) => {
      if (userId === undefined) {
        return unavailable();
      }

      await getChannelStore(db).setChannelPlugin(userId, channelId, pluginId);
      await refresh();
    },
    [db, refresh, userId]
  );

  const archiveChannel = useCallback(
    async (channelId: string) => {
      if (userId === undefined) {
        return unavailable();
      }

      await getChannelStore(db).archiveChannel(userId, channelId);
      await refresh();
    },
    [db, refresh, userId]
  );

  const moveChannel = useCallback(
    async (channelId: string, targetIndex: number) => {
      if (userId === undefined) {
        return unavailable();
      }

      await getChannelStore(db).moveChannel(userId, channelId, targetIndex);
      await refresh();
    },
    [db, refresh, userId]
  );

  const markChannelRead = useCallback(
    async (channelId: string, readAt = Date.now()) => {
      if (userId === undefined) {
        return unavailable();
      }

      await getChannelStore(db).markChannelRead(userId, channelId, readAt);
      await refresh();
    },
    [db, refresh, userId]
  );

  const refreshChannelDigest = useCallback(
    async (channelId: string) => {
      if (userId === undefined) {
        return unavailable();
      }

      return getChannelStore(db).refreshChannelDigest(userId, channelId);
    },
    [db, userId]
  );

  const value = useMemo<ChannelsContextValue>(
    () => ({
      channels: visibleChannels,
      ready,
      error,
      refresh,
      createChannel,
      createChannelForPlugin,
      saveConversationAsChannel,
      renameChannel,
      updateChannel,
      setChannelMuted,
      setChannelPlugin,
      archiveChannel,
      moveChannel,
      markChannelRead,
      refreshChannelDigest,
    }),
    [
      archiveChannel,
      createChannel,
      createChannelForPlugin,
      saveConversationAsChannel,
      error,
      markChannelRead,
      moveChannel,
      ready,
      refresh,
      refreshChannelDigest,
      renameChannel,
      updateChannel,
      setChannelMuted,
      setChannelPlugin,
      visibleChannels,
    ]
  );

  return (
    <ChannelsContext.Provider value={value}>
      {children}
    </ChannelsContext.Provider>
  );
}

/** Inert defaults keep shared components renderable outside the app shell. */
export function useChannels(): ChannelsContextValue {
  return useContext(ChannelsContext) ?? FALLBACK_VALUE;
}
