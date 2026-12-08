import { useSQLiteContext } from 'expo-sqlite';
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { AccessibilityInfo } from 'react-native';

import { useSession } from '@/platform/auth/context';
import { getBuddyCharacterProfile } from '@/engine/buddy/characters/profiles';
import { BuddyCooldowns } from '@/engine/buddy/engine/cooldowns';
import { resolveReaction, type ReactionDecision } from '@/engine/buddy/engine/reactionEngine';
import { subscribeBuddyEvents, type BuddyAgentEvent } from '@/engine/buddy/events';
import {
  evaluateBuddyProgress,
  listBuddyReactions,
  recordBuddyReaction,
  type BuddyReactionRecord,
} from '@/engine/buddy/progression';
import { grantBuddyReward } from '@/engine/buddy/reward-ledger';
import {
  isReactionAllowed,
  loadBuddyReactionMode,
  saveBuddyReactionMode,
  type BuddyReactionMode,
} from '@/engine/buddy/reaction-settings';
import { getActiveBuddy, getUserBuddy } from '@/engine/buddy/store';
import type { UserBuddy } from '@/engine/buddy/types';

export type BuddyReactionsSnapshot = {
  reaction: ReactionDecision | null;
  recent: BuddyReactionRecord[];
  /** Last sanitized observations, used only by opt-in ask-by-name context. */
  events: BuddyAgentEvent[];
  mode: BuddyReactionMode;
  /** Updates the device preference and the live provider state together. */
  setReactionMode: (mode: BuddyReactionMode) => Promise<BuddyReactionMode>;
  dismiss: () => void;
};

const BuddyReactionsContext = createContext<BuddyReactionsSnapshot | null>(null);

export function BuddyReactionProvider({ children }: { children: ReactNode }) {
  const db = useSQLiteContext();
  const { user } = useSession();
  const userId = user?.id ?? null;

  const [reaction, setReaction] = useState<ReactionDecision | null>(null);
  const [recent, setRecent] = useState<BuddyReactionRecord[]>([]);
  const [events, setEvents] = useState<BuddyAgentEvent[]>([]);
  const [reactionMode, setReactionModeState] = useState<BuddyReactionMode>('full');

  const setReactionMode = useCallback(async (mode: BuddyReactionMode) => {
    const saved = await saveBuddyReactionMode(mode);
    setReactionModeState(saved);
    return saved;
  }, []);

  const buddyRef = useRef<UserBuddy | null>(null);
  const cooldownRef = useRef(new BuddyCooldowns());
  const lastTemplateIdRef = useRef<string | null>(null);
  const reducedMotionRef = useRef(false);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    let subscription: { remove: () => void } | null = null;

    void AccessibilityInfo.isReduceMotionEnabled()
      .then((enabled) => {
        reducedMotionRef.current = enabled;
      })
      .catch(() => {
        reducedMotionRef.current = false;
      });

    try {
      subscription = AccessibilityInfo.addEventListener('reduceMotionChanged', (enabled) => {
        reducedMotionRef.current = enabled;
      });
    } catch {
      subscription = null;
    }

    return () => {
      mountedRef.current = false;
      subscription?.remove();
      if (timerRef.current) clearTimeout(timerRef.current);
    };
  }, []);

  useEffect(() => {
    let active = true;

    void loadBuddyReactionMode()
      .then((saved) => {
        if (active) setReactionModeState(saved);
      })
      .catch(() => {
        if (active) setReactionModeState('full');
      });

    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    let cancelled = false;

    void (async () => {
      await Promise.resolve();
      if (cancelled) return;

      if (userId === null) {
        buddyRef.current = null;
        setRecent([]);
        setEvents([]);
        setReaction(null);
        return;
      }

      cooldownRef.current.reset();
      lastTemplateIdRef.current = null;
      setReaction(null);

      try {
        const [buddy, history] = await Promise.all([
          getActiveBuddy(db, userId),
          listBuddyReactions(db, userId, 30),
        ]);
        if (cancelled) return;
        buddyRef.current = buddy;
        setRecent(history);
      } catch (error) {
        console.warn('Buddy reaction history could not load.', error);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [db, userId]);

  const dismiss = useCallback(() => {
    if (timerRef.current) {
      clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    setReaction(null);
  }, []);

  useEffect(() => {
    if (userId === null) return;

    return subscribeBuddyEvents((event) => {
      if (event.userId !== userId) return;
      if (mountedRef.current) {
        setEvents((current) => [...current, event].slice(-10));
      }
      const buddy = buddyRef.current;
      if (!buddy) return;

      try {
        if (!isReactionAllowed(reactionMode, event)) return;
        if (!cooldownRef.current.shouldPresent(event)) return;

        const decision = resolveReaction(
          event,
          getBuddyCharacterProfile(buddy.speciesId),
          buddy,
          {
            reducedMotion: reducedMotionRef.current,
            appActive: true,
            previousTemplateId: lastTemplateIdRef.current ?? undefined,
          }
        );
        if (decision.presentation === 'suppressed') return;

        const createdAt = event.occurredAt || Date.now();
        const record: BuddyReactionRecord = {
          id: createdAt,
          eventKey: decision.eventKey,
          eventType: decision.eventType,
          templateId: decision.templateId,
          message: decision.message,
          animation: decision.animation,
          mood: decision.mood,
          presentation: decision.presentation,
          createdAt,
        };

        if (mountedRef.current) {
          lastTemplateIdRef.current = decision.templateId;
          setReaction(decision);
          setRecent((current) => [record, ...current.filter((item) => item.eventKey !== record.eventKey)].slice(0, 30));
        }

        void recordBuddyReaction(db, userId, buddy.id, decision, createdAt).catch((error) => {
          console.warn('Buddy reaction could not be stored.', error);
        });

        if (decision.reward) {
          void (async () => {
            try {
              const grant = await grantBuddyReward(
                db,
                userId,
                buddy.id,
                decision.reward!.reason,
                decision.reward!.sourceKey,
                createdAt
              );
              if (!grant.granted) return;
              const updated = await getUserBuddy(db, userId, buddy.id);
              if (updated) buddyRef.current = updated;
              await evaluateBuddyProgress(db, userId, updated ?? buddy, createdAt);
            } catch (error) {
              console.warn('Buddy progression could not be updated.', error);
            }
          })();
        }

        if (timerRef.current) clearTimeout(timerRef.current);
        timerRef.current = null;
        if (decision.dockDurationMs > 0) {
          timerRef.current = setTimeout(() => {
            timerRef.current = null;
            if (mountedRef.current) setReaction((current) =>
              current?.eventKey === decision.eventKey ? null : current
            );
          }, decision.dockDurationMs);
        }
      } catch (error) {
        console.warn('Buddy reaction could not be resolved.', error);
      }
    });
  }, [db, userId, reactionMode]);

  const value = useMemo<BuddyReactionsSnapshot>(
    () => ({ reaction, recent, events, mode: reactionMode, setReactionMode, dismiss }),
    [dismiss, events, reaction, reactionMode, recent, setReactionMode]
  );

  return <BuddyReactionsContext.Provider value={value}>{children}</BuddyReactionsContext.Provider>;
}

export function useBuddyReactions(): BuddyReactionsSnapshot {
  const value = useContext(BuddyReactionsContext);
  if (!value) {
    return {
      reaction: null,
      recent: [],
      events: [],
      mode: 'full',
      setReactionMode: (mode) => saveBuddyReactionMode(mode),
      dismiss: () => undefined,
    };
  }
  return value;
}
