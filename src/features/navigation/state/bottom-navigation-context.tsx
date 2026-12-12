import { usePathname } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type PropsWithChildren,
} from 'react';
import { AppState } from 'react-native';

import { useChannels } from '@/features/channels';
import { usePluginSnapshot } from '@/features/plugins';
import {
  BOTTOM_NAV_DEFAULT_IDS,
  BOTTOM_NAV_SLOT_COUNT,
  buildNavDestinations,
  channelIdFromPath,
  defaultNavSlotPreferences,
  navIdsFromSlotPreferences,
  normalizeNavIds,
  pinChannelInSlots,
  pinnedChannelIdsFromSlots,
  resolveNavSlots,
  slotPreferencesFromNavIds,
  unavailableNavIds,
  unpinSlotInSlots,
  type BottomNavDestination,
  type BottomNavSlot,
  type BottomNavSlotPreference,
} from '@/features/navigation/state/bottom-navigation';
import {
  EMPTY_BOTTOM_NAV_SIGNALS,
  computeBottomNavDots,
  loadBottomNavSignals,
  type BottomNavDots,
  type BottomNavSignalRows,
} from '@/features/navigation/state/bottom-navigation-signals';
import {
  defaultBottomNavConfig,
  loadBottomNavConfig,
  normalizeRecentChannelIds,
  saveBottomNavConfig,
  clearBottomNavConfig,
  type StoredBottomNavConfig,
} from '@/features/navigation/state/bottom-navigation-storage';
import { useScope } from '@/features/navigation/state/scope-context';
import { buildQuickSwitchOptions, type ScopeOption } from '@/features/navigation/state/scope';
import { useSession } from '@/platform/auth/context';

type BottomNavigationContextValue = {
  savedIds: string[];
  draftIds: string[];
  slots: BottomNavSlot[];
  draftSlots: BottomNavSlot[];
  destinations: BottomNavDestination[];
  unavailableIds: string[];
  hasChanges: boolean;
  setDraftSlot: (index: number, destinationId: string) => void;
  moveDraftSlot: (from: number, to: number) => void;
  saveDraft: () => Promise<void>;
  discardDraft: () => void;
  restoreDefaults: () => Promise<void>;
  /** Attention dots for the three footer slots. */
  dots: BottomNavDots;
  /** Channels currently replacing a slot, in slot order. */
  pinnedChannelIds: string[];
  /** Replaces one slot with a channel; the slot's core destination is kept. */
  pinChannel: (channelId: string, replaceIndex: number) => Promise<void>;
  /** Drops a pin and restores that slot's core destination. */
  unpinSlot: (index: number) => Promise<void>;
  /** Everything, recent channels and sets for the footer quick switch. */
  quickSwitchOptions: ScopeOption[];
  checkInsMuted: boolean;
  setCheckInsMuted: (muted: boolean) => Promise<void>;
  activePath?: string;
};

const BottomNavigationContext = createContext<BottomNavigationContextValue | null>(null);

function sameIds(left: readonly string[], right: readonly string[]): boolean {
  return left.length === right.length && left.every((id, index) => id === right[index]);
}

export function BottomNavigationProvider({ children }: PropsWithChildren) {
  const db = useSQLiteContext();
  const { user } = useSession();
  const userId = user?.id;
  const { navigation } = usePluginSnapshot();
  const { channels, sets } = useChannels();
  const { scope } = useScope();
  const activePath = usePathname();
  const [savedConfig, setSavedConfig] =
    useState<StoredBottomNavConfig>(defaultBottomNavConfig);
  const [draftPreferences, setDraftPreferences] = useState<BottomNavSlotPreference[]>(
    defaultNavSlotPreferences
  );
  const [signals, setSignals] = useState<BottomNavSignalRows>(EMPTY_BOTTOM_NAV_SIGNALS);
  const [refreshTick, setRefreshTick] = useState(0);

  const destinations = useMemo(
    () => buildNavDestinations(navigation, channels),
    [channels, navigation]
  );
  const savedIds = useMemo(
    () => navIdsFromSlotPreferences(savedConfig.slots),
    [savedConfig.slots]
  );
  const draftIds = useMemo(
    () => navIdsFromSlotPreferences(draftPreferences),
    [draftPreferences]
  );
  const slots = useMemo(() => resolveNavSlots(savedIds, destinations), [savedIds, destinations]);
  const draftSlots = useMemo(
    () => resolveNavSlots(draftIds, destinations),
    [draftIds, destinations]
  );
  const unavailableIds = useMemo(
    () => unavailableNavIds(savedIds, destinations),
    [savedIds, destinations]
  );
  const hasChanges = !sameIds(draftIds, savedIds);
  const pinnedChannelIds = useMemo(
    () => pinnedChannelIdsFromSlots(savedConfig.slots),
    [savedConfig.slots]
  );
  const quickSwitchOptions = useMemo(
    () =>
      buildQuickSwitchOptions({ sets, channels }, savedConfig.recentChannelIds),
    [channels, savedConfig.recentChannelIds, sets]
  );

  useEffect(() => {
    let active = true;

    void (async () => {
      const stored = await loadBottomNavConfig();

      if (active) {
        setSavedConfig(stored);
        setDraftPreferences(stored.slots);
      }
    })();

    return () => {
      active = false;
    };
  }, []);

  // Opening a channel feeds the quick switch; the list is capped and persisted
  // with the footer configuration.
  const activeChannelId = activePath ? channelIdFromPath(activePath) : null;

  useEffect(() => {
    if (!activeChannelId || savedConfig.recentChannelIds[0] === activeChannelId) {
      return;
    }

    const next: StoredBottomNavConfig = {
      ...savedConfig,
      recentChannelIds: normalizeRecentChannelIds([
        activeChannelId,
        ...savedConfig.recentChannelIds.filter((id) => id !== activeChannelId),
      ]),
    };

    void (async () => {
      setSavedConfig(next);
      await saveBottomNavConfig(next);
    })().catch(() => {
      // Recents are a convenience; a failed write must not block navigation.
    });
  }, [activeChannelId, savedConfig]);

  useEffect(() => {
    if (userId === undefined) {
      return;
    }

    let active = true;

    void loadBottomNavSignals(db, userId, scope)
      .then((rows) => {
        if (active) {
          setSignals(rows);
        }
      })
      .catch(() => {
        if (active) {
          setSignals(EMPTY_BOTTOM_NAV_SIGNALS);
        }
      });

    return () => {
      active = false;
    };
  }, [activePath, db, refreshTick, scope, userId]);

  useEffect(() => {
    const subscription = AppState.addEventListener('change', (state) => {
      if (state === 'active') {
        setRefreshTick((value) => value + 1);
      }
    });

    return () => subscription.remove();
  }, []);

  const dots = useMemo(
    () =>
      userId === undefined
        ? { chat: false, tasks: false, make: false }
        : computeBottomNavDots({
            channels,
            scope,
            checkInsMuted: savedConfig.checkInsMuted,
            tasks: signals.tasks,
            workflowRuns: signals.workflowRuns,
          }),
    [channels, savedConfig.checkInsMuted, scope, signals, userId]
  );

  const setDraftSlot = useCallback(
    (index: number, destinationId: string) => {
      if (index < 0 || index >= BOTTOM_NAV_SLOT_COUNT) {
        return;
      }

      if (!destinations.some((destination) => destination.id === destinationId)) {
        return;
      }

      setDraftPreferences((current) => {
        const currentIds = navIdsFromSlotPreferences(current);
        const previousForIndex = currentIds[index] ?? BOTTOM_NAV_DEFAULT_IDS[index];
        const otherIndex = currentIds.indexOf(destinationId);
        const next = [...currentIds];

        // Swapping keeps the three destinations unique even when the user picks
        // an ID that is already assigned to another slot.
        if (otherIndex >= 0 && otherIndex !== index) {
          next[otherIndex] = previousForIndex;
        }

        next[index] = destinationId;
        return slotPreferencesFromNavIds(next);
      });
    },
    [destinations]
  );

  const moveDraftSlot = useCallback((from: number, to: number) => {
    if (from < 0 || to < 0 || from >= BOTTOM_NAV_SLOT_COUNT || to >= BOTTOM_NAV_SLOT_COUNT) {
      return;
    }

    setDraftPreferences((current) => {
      const next = [...current];
      const moved = next[from];
      next[from] = next[to];
      next[to] = moved;
      return next;
    });
  }, []);

  const saveDraft = useCallback(async () => {
    const normalized = normalizeNavIds(
      navIdsFromSlotPreferences(draftPreferences),
      destinations
    );
    const saved = await saveBottomNavConfig({
      ...savedConfig,
      slots: slotPreferencesFromNavIds(normalized),
    });

    setSavedConfig(saved);
    setDraftPreferences(saved.slots);
  }, [destinations, draftPreferences, savedConfig]);

  const discardDraft = useCallback(() => {
    setDraftPreferences(savedConfig.slots);
  }, [savedConfig.slots]);

  const restoreDefaults = useCallback(async () => {
    await clearBottomNavConfig();

    const defaults = defaultBottomNavConfig();
    setSavedConfig(defaults);
    setDraftPreferences(defaults.slots);
  }, []);

  const pinChannel = useCallback(
    async (channelId: string, replaceIndex: number) => {
      if (replaceIndex < 0 || replaceIndex >= BOTTOM_NAV_SLOT_COUNT) {
        return;
      }

      if (!channels.some((channel) => channel.id === channelId && channel.archivedAt === null)) {
        return;
      }

      const nextSlots = pinChannelInSlots(savedConfig.slots, channelId, replaceIndex);

      if (sameIds(navIdsFromSlotPreferences(nextSlots), savedIds)) {
        return;
      }

      const saved = await saveBottomNavConfig({ ...savedConfig, slots: nextSlots });
      setSavedConfig(saved);
      setDraftPreferences(saved.slots);
    },
    [channels, savedConfig, savedIds]
  );

  const unpinSlot = useCallback(
    async (index: number) => {
      if (index < 0 || index >= BOTTOM_NAV_SLOT_COUNT) {
        return;
      }

      const nextSlots = unpinSlotInSlots(savedConfig.slots, index);

      if (sameIds(navIdsFromSlotPreferences(nextSlots), savedIds)) {
        return;
      }

      const saved = await saveBottomNavConfig({ ...savedConfig, slots: nextSlots });
      setSavedConfig(saved);
      setDraftPreferences(saved.slots);
    },
    [savedConfig, savedIds]
  );

  const setCheckInsMuted = useCallback(
    async (muted: boolean) => {
      if (savedConfig.checkInsMuted === muted) {
        return;
      }

      const previous = savedConfig;
      const next = { ...savedConfig, checkInsMuted: muted };
      setSavedConfig(next);

      try {
        await saveBottomNavConfig(next);
      } catch {
        setSavedConfig(previous);
      }
    },
    [savedConfig]
  );

  const value = useMemo<BottomNavigationContextValue>(
    () => ({
      savedIds,
      draftIds,
      slots,
      draftSlots,
      destinations,
      unavailableIds,
      hasChanges,
      setDraftSlot,
      moveDraftSlot,
      saveDraft,
      discardDraft,
      restoreDefaults,
      dots,
      pinnedChannelIds,
      pinChannel,
      unpinSlot,
      quickSwitchOptions,
      checkInsMuted: savedConfig.checkInsMuted,
      setCheckInsMuted,
      activePath,
    }),
    [
      activePath,
      destinations,
      discardDraft,
      dots,
      draftIds,
      draftSlots,
      hasChanges,
      moveDraftSlot,
      pinChannel,
      pinnedChannelIds,
      quickSwitchOptions,
      restoreDefaults,
      savedConfig.checkInsMuted,
      savedIds,
      saveDraft,
      setCheckInsMuted,
      setDraftSlot,
      slots,
      unavailableIds,
      unpinSlot,
    ]
  );

  return (
    <BottomNavigationContext.Provider value={value}>{children}</BottomNavigationContext.Provider>
  );
}

export function useBottomNavigation(): BottomNavigationContextValue {
  const context = useContext(BottomNavigationContext);

  if (!context) {
    throw new Error('useBottomNavigation must be used inside BottomNavigationProvider.');
  }

  return context;
}
