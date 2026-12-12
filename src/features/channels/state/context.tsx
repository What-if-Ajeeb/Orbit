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
  type ChannelSet,
  type ChannelStatus,
  type ChannelUpdateInput,
} from '@/engine/channels/index';

type ChannelsContextValue = {
  channels: readonly Channel[];
  sets: readonly ChannelSet[];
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
  createSet: (name: string, icon?: string | null) => Promise<ChannelSet>;
  renameSet: (setId: string, name: string) => Promise<ChannelSet>;
  archiveSet: (setId: string) => Promise<void>;
  deleteSet: (setId: string) => Promise<void>;
  reorderSets: (orderedSetIds: string[]) => Promise<void>;
  assignChannelToSet: (channelId: string, setId: string | null) => Promise<void>;
  /** Recomputes one channel's stored digest; null when the channel is gone. */
  refreshChannelDigest: (channelId: string) => Promise<ChannelStatus | null>;
};

const ChannelsContext = createContext<ChannelsContextValue | null>(null);
const EMPTY_CHANNELS: readonly Channel[] = [];
const EMPTY_SETS: readonly ChannelSet[] = [];

function unavailable(): Promise<never> {
  return Promise.reject(
    new Error('Channels are only available inside the signed-in app.')
  );
}

const FALLBACK_VALUE: ChannelsContextValue = {
  channels: [],
  sets: [],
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
  createSet: unavailable,
  renameSet: unavailable,
  archiveSet: unavailable,
  deleteSet: unavailable,
  reorderSets: unavailable,
  assignChannelToSet: unavailable,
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
  const [sets, setSets] = useState<ChannelSet[]>([]);
  const [setsUserId, setSetsUserId] = useState<number | undefined>(undefined);
  const [readyUserId, setReadyUserId] = useState<number | undefined>(undefined);
  const [error, setError] = useState<string | null>(null);
  const requestId = useRef(0);
  const mounted = useRef(true);
  const visibleChannels = channelsUserId === userId ? channels : EMPTY_CHANNELS;
  const visibleSets = setsUserId === userId ? sets : EMPTY_SETS;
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
      const store = getChannelStore(db);
      const [list, setList] = await Promise.all([
        store.listChannels(userId),
        store.listSets(userId),
      ]);

      if (mounted.current && id === requestId.current) {
        setChannels(list);
        setChannelsUserId(userId);
        setSets(setList);
        setSetsUserId(userId);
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
        const store = getChannelStore(db);
        const [list, setList] = await Promise.all([
          store.listChannels(userId),
          store.listSets(userId),
        ]);

        if (mounted.current && id === requestId.current) {
          setChannels(list);
          setChannelsUserId(userId);
          setSets(setList);
          setSetsUserId(userId);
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

  const createSet = useCallback(
    async (name: string, icon?: string | null) => {
      if (userId === undefined) {
        return unavailable();
      }

      const set = await getChannelStore(db).createSet(userId, { name, icon });
      await refresh();
      return set;
    },
    [db, refresh, userId]
  );

  const renameSet = useCallback(
    async (setId: string, name: string) => {
      if (userId === undefined) {
        return unavailable();
      }

      const set = await getChannelStore(db).renameSet(userId, setId, name);
      await refresh();
      return set;
    },
    [db, refresh, userId]
  );

  const archiveSet = useCallback(
    async (setId: string) => {
      if (userId === undefined) {
        return unavailable();
      }

      await getChannelStore(db).archiveSet(userId, setId);
      await refresh();
    },
    [db, refresh, userId]
  );

  const deleteSet = useCallback(
    async (setId: string) => {
      if (userId === undefined) {
        return unavailable();
      }

      await getChannelStore(db).deleteSet(userId, setId);
      await refresh();
    },
    [db, refresh, userId]
  );

  const reorderSets = useCallback(
    async (orderedSetIds: string[]) => {
      if (userId === undefined) {
        return unavailable();
      }

      await getChannelStore(db).reorderSets(userId, orderedSetIds);
      await refresh();
    },
    [db, refresh, userId]
  );

  const assignChannelToSet = useCallback(
    async (channelId: string, setId: string | null) => {
      if (userId === undefined) {
        return unavailable();
      }

      await getChannelStore(db).assignChannelToSet(userId, channelId, setId);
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
      sets: visibleSets,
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
      createSet,
      renameSet,
      archiveSet,
      deleteSet,
      reorderSets,
      assignChannelToSet,
      refreshChannelDigest,
    }),
    [
      archiveChannel,
      archiveSet,
      assignChannelToSet,
      createChannel,
      createChannelForPlugin,
      createSet,
      deleteSet,
      saveConversationAsChannel,
      error,
      markChannelRead,
      moveChannel,
      ready,
      refresh,
      refreshChannelDigest,
      renameChannel,
      renameSet,
      reorderSets,
      updateChannel,
      setChannelMuted,
      setChannelPlugin,
      visibleChannels,
      visibleSets,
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
