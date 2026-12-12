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

import { useChannels } from '@/features/channels';
import {
  buildScopeOptions,
  parseStoredScope,
  resolveScopeAvailability,
  scopeLabel,
  serializeScope,
  type ScopeOption,
  type ScopeSnapshot,
} from '@/features/navigation/state/scope';
import { useSession } from '@/platform/auth/context';
import { readScopePreference, writeScopePreference } from '@/platform/storage/scope-storage';
import {
  EVERYTHING_SCOPE,
  getChannelStore,
  normalizeScope,
  type ChannelSet,
  type Scope,
} from '@/engine/channels';

type ScopeContextValue = {
  scope: Scope;
  setScope: (next: Scope) => void;
  label: string;
  options: ScopeOption[];
  notice: string | null;
};

const ScopeContext = createContext<ScopeContextValue | null>(null);

const EMPTY_SETS: readonly ChannelSet[] = [];
const EMPTY_CHANNELS: ScopeSnapshot['channels'] = [];

function persistScope(scope: Scope): void {
  void writeScopePreference(serializeScope(scope)).catch(() => {
    // Scope is a convenience preference; a failed write must never block UI.
  });
}

/**
 * Owns the app-wide Sets/Scope selection. The last choice is restored at
 * launch and the effective scope falls back to Everything with a short notice
 * when its set or channel was archived or deleted.
 */
export function ScopeProvider({ children }: PropsWithChildren) {
  const db = useSQLiteContext();
  const { user } = useSession();
  const userId = user?.id;
  const { channels, ready: channelsReady } = useChannels();
  const [sets, setSets] = useState<ChannelSet[]>([]);
  const [setsLoadedFor, setSetsLoadedFor] = useState<number | null>(null);
  const [selection, setSelection] = useState<Scope>(EVERYTHING_SCOPE);
  const [selectionUserId, setSelectionUserId] = useState<number | undefined>(
    undefined
  );
  const [restoredFor, setRestoredFor] = useState<number | null>(null);
  const explicitSelection = useRef(false);
  const restoreToken = useRef(0);
  const lastChannels = useRef(channels);
  const lastUserId = useRef(userId);
  const persistedFallback = useRef<number | null>(null);

  const visibleSets = setsLoadedFor === userId ? sets : EMPTY_SETS;
  const visibleChannels = userId === undefined ? EMPTY_CHANNELS : channels;
  const snapshot = useMemo<ScopeSnapshot>(
    () => ({ sets: visibleSets, channels: visibleChannels }),
    [visibleChannels, visibleSets]
  );
  const snapshotReady =
    userId !== undefined && channelsReady && setsLoadedFor === userId;
  const ownedSelection =
    userId !== undefined && selectionUserId === userId ? selection : EVERYTHING_SCOPE;
  const resolved =
    snapshotReady && restoredFor === userId
      ? resolveScopeAvailability(ownedSelection, snapshot)
      : { scope: ownedSelection, notice: null };

  useEffect(() => {
    if (userId === undefined) {
      return;
    }

    // The channel list identity is the refresh signal: channel and set
    // mutations reload it together, so sets follow it instead of polling.
    if (setsLoadedFor === userId && lastChannels.current === channels) {
      return;
    }

    lastChannels.current = channels;
    let active = true;

    const loadSets = () => {
      void getChannelStore(db)
        .listSets(userId)
        .then((listed) => {
          if (!active) return;
          setSets(listed);
          setSetsLoadedFor(userId);
        })
        .catch(() => {
          if (!active) return;
          setSets([]);
          setSetsLoadedFor(userId);
        });
    };

    loadSets();

    const subscription = AppState.addEventListener('change', (state) => {
      if (state === 'active') {
        loadSets();
      }
    });

    return () => {
      active = false;
      subscription.remove();
    };
  }, [channels, db, setsLoadedFor, userId]);

  // A different user invalidates any in-flight restore and forgets an explicit
  // selection from the previous session. The first mount keeps both intact so
  // a channel opened during launch is not overwritten by the restore.
  useEffect(() => {
    if (lastUserId.current === userId) {
      return;
    }

    lastUserId.current = userId;
    restoreToken.current += 1;
    explicitSelection.current = false;
  }, [userId]);

  // Restore once per user, only after sets and channels are known, so a saved
  // scope is never mistaken for a deleted one while the lists are still empty.
  useEffect(() => {
    if (!snapshotReady || userId === undefined || restoredFor === userId) {
      return;
    }

    const token = restoreToken.current;

    void (async () => {
      const raw = explicitSelection.current
        ? await Promise.resolve(null)
        : await readScopePreference();

      if (restoreToken.current !== token) {
        return;
      }

      if (explicitSelection.current) {
        setRestoredFor(userId);
        return;
      }

      setSelection(parseStoredScope(raw));
      setSelectionUserId(userId);
      setRestoredFor(userId);
    })();
  }, [restoredFor, snapshotReady, userId]);

  // Once a set/channel is gone it never comes back (there is no unarchive),
  // so persist the Everything fallback instead of showing the notice forever.
  const showingFallback = resolved.notice !== null;

  useEffect(() => {
    if (!showingFallback) {
      persistedFallback.current = null;
      return;
    }

    if (
      !snapshotReady ||
      userId === undefined ||
      restoredFor !== userId ||
      persistedFallback.current === userId
    ) {
      return;
    }

    persistedFallback.current = userId;
    persistScope(resolved.scope);
  }, [resolved.scope, restoredFor, showingFallback, snapshotReady, userId]);

  const setScope = useCallback(
    (next: Scope) => {
      if (userId === undefined) {
        return;
      }

      const normalized = normalizeScope(next);
      explicitSelection.current = true;
      setSelection(normalized);
      setSelectionUserId(userId);
      persistScope(normalized);
    },
    [userId]
  );

  const options = useMemo(() => buildScopeOptions(snapshot), [snapshot]);
  const label = useMemo(
    () => scopeLabel(resolved.scope, snapshot),
    [resolved.scope, snapshot]
  );
  const value = useMemo<ScopeContextValue>(
    () => ({
      scope: resolved.scope,
      setScope,
      label,
      options,
      notice: resolved.notice,
    }),
    [label, options, resolved.notice, resolved.scope, setScope]
  );

  return <ScopeContext.Provider value={value}>{children}</ScopeContext.Provider>;
}

export function useScope(): ScopeContextValue {
  const context = useContext(ScopeContext);

  if (!context) {
    throw new Error('useScope must be used inside ScopeProvider.');
  }

  return context;
}
