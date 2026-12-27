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
import { AccessibilityInfo, AppState } from 'react-native';

import { loadBuddyChatContextEnabled } from '@/engine/buddy/chat-settings';
import { getBuddyCharacterProfile } from '@/engine/buddy/characters/profiles';
import { recordBuddyDecision } from '@/engine/buddy/diagnostics';
import { BuddyCooldowns } from '@/engine/buddy/engine/cooldowns';
import { BuddyReactionThrottle } from '@/engine/buddy/engine/reaction-policy';
import { resolveReaction, type ReactionDecision } from '@/engine/buddy/engine/reactionEngine';
import { subscribeBuddyEvents, type BuddyAgentEvent } from '@/engine/buddy/events';
import {
  evaluateBuddyProgress,
  listBuddyReactions,
  recordBuddyReaction,
  type BuddyReactionRecord,
} from '@/engine/buddy/progression';
import {
  clampBuddyBubble,
  requestBuddyBubbleReply,
  stockBuddyReply,
} from '@/engine/buddy/reaction-reply';
import {
  isReactionAllowed,
  loadBuddyReactionMode,
  saveBuddyReactionMode,
  type BuddyReactionMode,
} from '@/engine/buddy/reaction-settings';
import { grantBuddyReward } from '@/engine/buddy/reward-ledger';
import { isBuddyTyping, isBuddyVoiceActive } from '@/engine/buddy/runtime-state';
import { ensureStarterBuddy, getActiveBuddy, getUserBuddy } from '@/engine/buddy/store';
import type { UserBuddy } from '@/engine/buddy/types';
import { useSession } from '@/platform/auth/context';

export type BuddyAddressedReplyInput = {
  message: string;
  includeChatContext?: boolean;
  contextEvents?: readonly BuddyAgentEvent[];
  lastAssistantReply?: string | null;
};

export type BuddyAddressedReplyResult = {
  text: string;
  source: 'ai' | 'local';
  offline: boolean;
  limited?: 'in_flight' | 'rate_limit';
};

export type BuddyReactionsSnapshot = {
  reaction: ReactionDecision | null;
  recent: BuddyReactionRecord[];
  /** Last sanitized observations, used only by opt-in ask-by-name context. */
  events: BuddyAgentEvent[];
  mode: BuddyReactionMode;
  /** Updates the device preference and the live provider state together. */
  setReactionMode: (mode: BuddyReactionMode) => Promise<BuddyReactionMode>;
  dismiss: () => void;
  /**
   * Stock bubble first, then an optional bounded model reply. The caller can
   * use the returned result for the in-thread Buddy answer.
   */
  requestAddressedReply?: (
    input: BuddyAddressedReplyInput
  ) => Promise<BuddyAddressedReplyResult | null>;
};

const BuddyReactionsContext = createContext<BuddyReactionsSnapshot | null>(null);

const MAX_PENDING_EVENTS = 50;
const MAX_EVENTS = 10;
const ADDRESSED_GATE_MS = 1_500;

function makeAddressedEvent(buddy: UserBuddy, eventKey: string): BuddyAgentEvent {
  return {
    eventKey,
    userId: buddy.userId,
    occurredAt: Date.now(),
    source: 'chat',
    type: 'addressed_by_name',
    surface: 'agent_chat',
  };
}

function makeAddressedDecision(
  buddy: UserBuddy,
  eventKey: string,
  comment: string,
  options: { previousTemplateId?: string; reducedMotion?: boolean; appActive?: boolean } = {}
): ReactionDecision {
  const profile = getBuddyCharacterProfile(buddy.speciesId);
  const decision = resolveReaction(makeAddressedEvent(buddy, eventKey), profile, buddy, {
    reducedMotion: options.reducedMotion,
    appActive: options.appActive,
    previousTemplateId: options.previousTemplateId,
  });
  const bounded = clampBuddyBubble(comment);
  return {
    ...decision,
    comment: bounded,
    message: `${decision.action} ${bounded}`,
  };
}

export function BuddyReactionProvider({ children }: { children: ReactNode }) {
  const db = useSQLiteContext();
  const { user } = useSession();
  const userId = user?.id ?? null;

  const [reaction, setReaction] = useState<ReactionDecision | null>(null);
  const [recent, setRecent] = useState<BuddyReactionRecord[]>([]);
  const [events, setEvents] = useState<BuddyAgentEvent[]>([]);
  const [reactionMode, setReactionModeState] = useState<BuddyReactionMode>('full');

  const userIdRef = useRef<number | null>(userId);
  const mountedRef = useRef(true);
  const modeLoadedRef = useRef(false);
  const buddyReadyRef = useRef(false);
  const buddyRef = useRef<UserBuddy | null>(null);
  const reactionModeRef = useRef<BuddyReactionMode>('full');
  const cooldownRef = useRef(new BuddyCooldowns());
  const throttleRef = useRef(new BuddyReactionThrottle());
  const appActiveRef = useRef(true);
  const reactionRef = useRef<ReactionDecision | null>(null);
  const eventsRef = useRef<BuddyAgentEvent[]>([]);
  const pendingRef = useRef<BuddyAgentEvent[]>([]);
  const lastTemplateIdRef = useRef<string | null>(null);
  const reducedMotionRef = useRef(false);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const addressedGateRef = useRef<{ at: number; allowed: boolean; stockShown: boolean } | null>(
    null
  );
  const processRef = useRef<(event: BuddyAgentEvent) => void>(() => undefined);

  useEffect(() => {
    userIdRef.current = userId;
  }, [userId]);

  useEffect(() => {
    reactionModeRef.current = reactionMode;
  }, [reactionMode]);

  const clearTimer = useCallback(() => {
    if (timerRef.current) {
      clearTimeout(timerRef.current);
      timerRef.current = null;
    }
  }, []);

  const setReactionSafe = useCallback((next: ReactionDecision | null) => {
    reactionRef.current = next;
    if (mountedRef.current) setReaction(next);
  }, []);

  const dismiss = useCallback(() => {
    clearTimer();
    setReactionSafe(null);
  }, [clearTimer, setReactionSafe]);

  const applyReaction = useCallback(
    (decision: ReactionDecision, options: { persist: boolean }) => {
      if (!mountedRef.current) return;

      lastTemplateIdRef.current = decision.templateId;
      setReactionSafe(decision);
      const createdAt = Date.now();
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
      setRecent((current) =>
        [record, ...current.filter((item) => item.eventKey !== record.eventKey)].slice(0, 30)
      );

      const uid = userIdRef.current;
      const buddy = buddyRef.current;

      if (options.persist && uid !== null && buddy) {
        void recordBuddyReaction(db, uid, buddy.id, decision, createdAt).catch((error) => {
          console.warn('Buddy reaction could not be stored.', error);
        });

        if (decision.reward) {
          void (async () => {
            try {
              const grant = await grantBuddyReward(
                db,
                uid,
                buddy.id,
                decision.reward!.reason,
                decision.reward!.sourceKey,
                createdAt
              );
              if (!grant.granted) return;
              const updated = await getUserBuddy(db, uid, buddy.id);
              if (updated) buddyRef.current = updated;
              await evaluateBuddyProgress(db, uid, updated ?? buddy, createdAt);
            } catch (error) {
              console.warn('Buddy progression could not be updated.', error);
            }
          })();
        }
      }

      clearTimer();
      if (decision.presentation === 'inline' && decision.dockDurationMs > 0) {
        timerRef.current = setTimeout(() => {
          timerRef.current = null;
          if (mountedRef.current) {
            setReaction((current) =>
              current?.eventKey === decision.eventKey ? null : current
            );
            if (reactionRef.current?.eventKey === decision.eventKey) {
              reactionRef.current = null;
            }
          }
        }, decision.dockDurationMs);
      }
    },
    [clearTimer, db, setReactionSafe]
  );

  const flushPending = useCallback(() => {
    if (!modeLoadedRef.current || userIdRef.current === null || !buddyReadyRef.current) {
      return;
    }
    const currentUser = userIdRef.current;
    const pending = pendingRef.current;
    pendingRef.current = [];
    for (const event of pending) {
      if (event.userId !== currentUser) continue;
      processRef.current(event);
    }
  }, []);

  const setReactionMode = useCallback(
    async (mode: BuddyReactionMode) => {
      const saved = await saveBuddyReactionMode(mode);
      setReactionModeState(saved);
      reactionModeRef.current = saved;
      if (saved === 'off') {
        clearTimer();
        setReactionSafe(null);
        recordBuddyDecision({ reason: 'muted', mode: saved });
      }
      flushPending();
      return saved;
    },
    [clearTimer, flushPending, setReactionSafe]
  );

  const handleEvent = useCallback(
    (event: BuddyAgentEvent) => {
      const mode = reactionModeRef.current;
      const now = event.occurredAt || Date.now();

      if (mode === 'off') {
        recordBuddyDecision({ reason: 'off', eventType: event.type, mode });
        return;
      }

      if (!isReactionAllowed(mode, event)) {
        recordBuddyDecision({ reason: 'no-trigger', eventType: event.type, mode });
        return;
      }

      eventsRef.current = [...eventsRef.current, event].slice(-MAX_EVENTS);
      if (mountedRef.current) setEvents(eventsRef.current);

      if (event.type === 'addressed_by_name') {
        recordBuddyDecision({ reason: 'name-detected', eventType: event.type, mode });
        const gate = throttleRef.current.allow(event, now, {
          typing: isBuddyTyping(),
          voiceActive: isBuddyVoiceActive(),
          bypassGlobal: true,
        });
        if (gate === 'typing') {
          addressedGateRef.current = { at: now, allowed: false, stockShown: false };
          recordBuddyDecision({ reason: 'typing', eventType: event.type, mode });
          return;
        }
        if (gate === 'cooldown') {
          addressedGateRef.current = { at: now, allowed: false, stockShown: false };
          recordBuddyDecision({ reason: 'cooldown', eventType: event.type, mode });
          return;
        }
        addressedGateRef.current = { at: now, allowed: true, stockShown: true };
        const buddy = buddyRef.current;
        if (!buddy) {
          recordBuddyDecision({ reason: 'no-trigger', eventType: event.type, mode });
          return;
        }
        const decision = makeAddressedDecision(buddy, event.eventKey, stockBuddyReply(buddy), {
          previousTemplateId: lastTemplateIdRef.current ?? undefined,
          reducedMotion: reducedMotionRef.current,
          appActive: appActiveRef.current,
        });
        applyReaction(decision, { persist: true });
        recordBuddyDecision({ reason: 'fired', eventType: event.type, mode });
        return;
      }

      const buddy = buddyRef.current;
      if (!buddy) {
        recordBuddyDecision({ reason: 'no-trigger', eventType: event.type, mode });
        return;
      }

      if (!appActiveRef.current) {
        const background = resolveReaction(
          event,
          getBuddyCharacterProfile(buddy.speciesId),
          buddy,
          {
            reducedMotion: reducedMotionRef.current,
            appActive: false,
            previousTemplateId: lastTemplateIdRef.current ?? undefined,
          }
        );
        applyReaction(background, { persist: true });
        recordBuddyDecision({ reason: 'no-trigger', eventType: event.type, mode });
        return;
      }

      const gate = throttleRef.current.allow(event, now, {
        typing: isBuddyTyping(),
        voiceActive: isBuddyVoiceActive(),
      });
      if (gate === 'typing') {
        recordBuddyDecision({ reason: 'typing', eventType: event.type, mode });
        return;
      }
      if (gate === 'cooldown') {
        recordBuddyDecision({ reason: 'cooldown', eventType: event.type, mode });
        return;
      }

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
      if (decision.presentation !== 'inline') {
        recordBuddyDecision({ reason: 'no-trigger', eventType: event.type, mode });
        return;
      }

      applyReaction(decision, { persist: true });
      recordBuddyDecision({ reason: 'fired', eventType: event.type, mode });
    },
    [applyReaction]
  );

  useEffect(() => {
    processRef.current = handleEvent;
  }, [handleEvent]);

  const requestAddressedReply = useCallback(
    async (input: BuddyAddressedReplyInput): Promise<BuddyAddressedReplyResult | null> => {
      const buddy = buddyRef.current;
      const mode = reactionModeRef.current;

      if (!buddy) {
        recordBuddyDecision({ reason: 'no-trigger', eventType: 'addressed_by_name', mode });
        return null;
      }
      if (mode === 'off') {
        recordBuddyDecision({ reason: 'off', eventType: 'addressed_by_name', mode });
        return null;
      }
      recordBuddyDecision({ reason: 'name-detected', eventType: 'addressed_by_name', mode });
      if (isBuddyTyping() || isBuddyVoiceActive()) {
        recordBuddyDecision({ reason: 'typing', eventType: 'addressed_by_name', mode });
        return null;
      }

      const now = Date.now();
      const priorGate = addressedGateRef.current;
      let stockShown = false;
      if (priorGate && now - priorGate.at < ADDRESSED_GATE_MS) {
        if (!priorGate.allowed) return null;
        stockShown = priorGate.stockShown;
      } else {
        const probe = throttleRef.current.allow(
          makeAddressedEvent(buddy, `evt_addressed_probe_${now}`),
          now,
          { typing: false, voiceActive: false, bypassGlobal: true }
        );
        if (probe !== 'fired') {
          recordBuddyDecision({ reason: 'cooldown', eventType: 'addressed_by_name', mode });
          return null;
        }
        addressedGateRef.current = { at: now, allowed: true, stockShown: false };
      }

      if (!stockShown) {
        const decision = makeAddressedDecision(
          buddy,
          `evt_addressed_stock_${now}`,
          stockBuddyReply(buddy),
          {
            previousTemplateId: lastTemplateIdRef.current ?? undefined,
            reducedMotion: reducedMotionRef.current,
            appActive: appActiveRef.current,
          }
        );
        applyReaction(decision, { persist: true });
        addressedGateRef.current = { at: now, allowed: true, stockShown: true };
      }

      let includeChatContext = input.includeChatContext;
      if (includeChatContext === undefined) {
        try {
          includeChatContext = await loadBuddyChatContextEnabled();
        } catch {
          includeChatContext = true;
        }
      }

      try {
        const result = await requestBuddyBubbleReply({
          buddy,
          message: input.message,
          includeChatContext,
          contextEvents: input.contextEvents ?? eventsRef.current,
          lastAssistantReply: input.lastAssistantReply ?? null,
        });

        if (result.source === 'ai' && result.text.trim()) {
          const text = clampBuddyBubble(result.text);
          const current = reactionRef.current;
          if (current && current.eventType === 'addressed_by_name') {
            applyReaction(
              {
                ...current,
                comment: text,
                message: `${current.action} ${text}`,
                templateId: `${current.templateId}:reply`,
              },
              { persist: false }
            );
          }
          recordBuddyDecision({ reason: 'fired', eventType: 'addressed_by_name', mode });
          return { ...result, text };
        }

        recordBuddyDecision({
          reason: result.offline || result.limited ? 'provider-unavailable' : 'stock-only',
          eventType: 'addressed_by_name',
          mode,
        });
        return result;
      } catch (error) {
        console.warn('Buddy reply could not be resolved.', error);
        recordBuddyDecision({ reason: 'provider-unavailable', eventType: 'addressed_by_name', mode });
        return null;
      }
    },
    [applyReaction]
  );

  useEffect(() => {
    mountedRef.current = true;
    let subscription: { remove: () => void } | null = null;
    let appSubscription: { remove: () => void } | null = null;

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

    const appState = AppState.currentState;
    appActiveRef.current = !appState || appState === 'active';

    try {
      appSubscription = AppState.addEventListener('change', (next) => {
        const active = next === 'active';
        appActiveRef.current = active;
        if (active) {
          throttleRef.current.reset();
        }
      });
    } catch {
      appSubscription = null;
    }

    const unsubscribe = subscribeBuddyEvents((event) => {
      if (
        !modeLoadedRef.current ||
        userIdRef.current === null ||
        !buddyReadyRef.current
      ) {
        if (userIdRef.current !== null && event.userId !== userIdRef.current) return;
        pendingRef.current = [...pendingRef.current, event].slice(-MAX_PENDING_EVENTS);
        return;
      }
      if (event.userId !== userIdRef.current) return;
      processRef.current(event);
    });

    return () => {
      mountedRef.current = false;
      unsubscribe();
      subscription?.remove();
      appSubscription?.remove();
      clearTimer();
    };
  }, [clearTimer]);

  useEffect(() => {
    let active = true;

    void loadBuddyReactionMode()
      .then((saved) => {
        if (!active) return;
        modeLoadedRef.current = true;
        setReactionModeState(saved);
        reactionModeRef.current = saved;
        flushPending();
      })
      .catch(() => {
        if (!active) return;
        modeLoadedRef.current = true;
        setReactionModeState('full');
        reactionModeRef.current = 'full';
        flushPending();
      });

    return () => {
      active = false;
    };
  }, [flushPending]);

  useEffect(() => {
    let cancelled = false;

    void (async () => {
      await Promise.resolve();
      if (cancelled) return;

      buddyReadyRef.current = false;
      buddyRef.current = null;

      if (userId === null) {
        pendingRef.current = [];
        eventsRef.current = [];
        setRecent([]);
        setEvents([]);
        setReactionSafe(null);
        return;
      }

      cooldownRef.current.reset();
      throttleRef.current.reset();
      lastTemplateIdRef.current = null;
      setReactionSafe(null);
      eventsRef.current = [];
      setEvents([]);

      try {
        const [existingBuddy, history] = await Promise.all([
          getActiveBuddy(db, userId),
          listBuddyReactions(db, userId, 30),
        ]);
        let buddy = existingBuddy;
        if (!buddy) {
          try {
            buddy = await ensureStarterBuddy(db, userId);
          } catch (starterError) {
            console.warn('Buddy starter could not be created.', starterError);
          }
        }
        if (cancelled) return;
        buddyRef.current = buddy;
        setRecent(history);
      } catch (error) {
        console.warn('Buddy reaction history could not load.', error);
      } finally {
        if (!cancelled) {
          buddyReadyRef.current = true;
          flushPending();
        }
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [db, flushPending, setReactionSafe, userId]);

  useEffect(() => {
    if (reactionMode === 'off') {
      clearTimer();
      setReactionSafe(null);
    }
  }, [clearTimer, reactionMode, setReactionSafe]);

  const value = useMemo<BuddyReactionsSnapshot>(
    () => ({
      reaction,
      recent,
      events,
      mode: reactionMode,
      setReactionMode,
      dismiss,
      requestAddressedReply,
    }),
    [dismiss, events, reaction, reactionMode, recent, requestAddressedReply, setReactionMode]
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
