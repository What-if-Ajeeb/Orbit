import * as Crypto from 'expo-crypto';
import type { SQLiteDatabase } from 'expo-sqlite';
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type Dispatch,
  type MutableRefObject,
  type SetStateAction,
} from 'react';

import { requestBuddyCompletion, type BuddyChatResult } from '@/engine/ai/buddy-chat';
import { loadBuddyChatContextEnabled } from '@/engine/buddy/chat-settings';
import {
  loadBuddyChatMode,
  saveBuddyChatMode,
  type BuddyChatMode,
  type BuddyChatPanel,
} from '@/engine/buddy/chat-mode';
import type { BuddyCommand } from '@/engine/buddy/commands';
import { evaluateBuddyProgress } from '@/engine/buddy/progression';
import {
  buildAddressedBuddyInput,
  stockBuddyReply,
} from '@/engine/buddy/reaction-reply';
import { rewardDailyLogin } from '@/engine/buddy/rewards';
import { localBuddySoul, requestBuddySoul } from '@/engine/buddy/soul';
import { ensureStarterBuddy, getActiveBuddy } from '@/engine/buddy/store';
import type { PickedAttachment } from '@/engine/chat/chat-attachments';
import type { ChatMessage, ChatStore, Conversation } from '@/engine/chat/chat';
import { loadBuddySoul, saveBuddySoul, useBuddyReactions } from '@/features/buddy';
import { announce } from '@/platform/observability/announcements';

import type { BuddySoulState } from '../AgentChatView.types';
import { buddyDisplayName } from '../chatViewHelpers';
import { applyBuddyCommand } from './chatBuddyCommands';

type UseChatBuddyOptions = {
  user: { id: number; name: string } | null;
  db: SQLiteDatabase;
  cancelVoice: () => void;
  clearDraft: () => void;
  setAttachments: Dispatch<SetStateAction<PickedAttachment[]>>;
  activeIdRef: MutableRefObject<number | null>;
  adoptConversation: (conversation: Conversation) => void;
  scopeAgentId: string;
  setMessages: Dispatch<SetStateAction<ChatMessage[]>>;
  store: ChatStore;
  refreshList: () => Promise<Conversation[] | null>;
  messages: ChatMessage[];
};

export function useChatBuddy({
  user,
  db,
  cancelVoice,
  clearDraft,
  setAttachments,
  activeIdRef,
  adoptConversation,
  scopeAgentId,
  setMessages,
  store,
  refreshList,
  messages,
}: UseChatBuddyOptions) {
  const {
    events: buddyEvents,
    mode: buddyReactionMode,
    setReactionMode: setBuddyReactionMode,
    requestAddressedReply,
  } = useBuddyReactions();
  const [buddyThinking, setBuddyThinking] = useState(false);
  const [activeBuddy, setActiveBuddy] = useState<
    Awaited<ReturnType<typeof getActiveBuddy>>
  >(null);
  const [buddyChatMode, setBuddyChatModeState] = useState<BuddyChatMode>('off');
  const [buddyPanel, setBuddyPanel] = useState<BuddyChatPanel>('home');
  const [buddyCardVisible, setBuddyCardVisible] = useState(false);
  const [buddyNotice, setBuddyNotice] = useState<string | null>(null);
  const [buddyPetPulse, setBuddyPetPulse] = useState(0);
  const [buddySoul, setBuddySoul] = useState<BuddySoulState | null>(null);
  const [buddySoulPending, setBuddySoulPending] = useState(false);
  const previousReactionModeRef = useRef<'minimal' | 'full'>('full');
  const buddyAskRef = useRef(false);

  useEffect(() => {
    let cancelled = false;

    void loadBuddyChatMode()
      .then((saved) => {
        if (!cancelled) setBuddyChatModeState(saved);
      })
      .catch(() => {
        if (!cancelled) setBuddyChatModeState('off');
      });

    return () => {
      cancelled = true;
    };
  }, []);

  const updateBuddyChatMode = useCallback(async (mode: BuddyChatMode) => {
    setBuddyChatModeState(mode);
    try {
      return await saveBuddyChatMode(mode);
    } catch (error) {
      console.warn('Could not save Buddy chat mode.', error);
      return mode;
    }
  }, []);

  useEffect(() => {
    if (buddyChatMode !== 'on' || !user || activeBuddy) return;

    let cancelled = false;
    void (async () => {
      try {
        const starter = await ensureStarterBuddy(db, user.id);
        const daily = await rewardDailyLogin(db, user.id);
        const current = daily.buddy ?? starter;
        await evaluateBuddyProgress(db, user.id, current);
        if (!cancelled) setActiveBuddy(current);
      } catch (error) {
        console.warn('Could not load Buddy for chat mode.', error);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [activeBuddy, buddyChatMode, db, user]);

  const handleBuddyPanelSelect = useCallback(
    (panel: BuddyChatPanel) => {
      setBuddyPanel(panel);
      void updateBuddyChatMode('on');
    },
    [updateBuddyChatMode]
  );

  useEffect(() => {
    if (!buddyNotice) {
      return;
    }

    const timer = setTimeout(() => setBuddyNotice(null), 5000);
    return () => clearTimeout(timer);
  }, [buddyNotice]);

  useEffect(() => {
    if (!activeBuddy) return;
    let cancelled = false;
    const buddy = activeBuddy;
    void (async () => {
      try {
        const stored = await loadBuddySoul(buddy.id);
        if (cancelled) return;
        if (stored) {
          setBuddySoul({ buddyId: buddy.id, ...stored });
          return;
        }
        const local = localBuddySoul(buddy);
        setBuddySoul({ buddyId: buddy.id, ...local });
        await saveBuddySoul(buddy.id, local);
      } catch (error) {
        console.warn('Could not load Buddy soul.', error);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [activeBuddy]);

  const generateBuddySoul = useCallback(
    async (buddy: NonNullable<Awaited<ReturnType<typeof getActiveBuddy>>>) => {
      setBuddySoulPending(true);
      try {
        const soul = await requestBuddySoul(buddy);
        setBuddySoul({ buddyId: buddy.id, ...soul });
        await saveBuddySoul(buddy.id, soul);
        return soul;
      } finally {
        setBuddySoulPending(false);
      }
    },
    []
  );

  const handleGenerateBuddySoul = useCallback(() => {
    const buddy = activeBuddy;
    if (!buddy || buddySoulPending) return;
    void generateBuddySoul(buddy).then((soul) => {
      const notice =
        soul.source === 'ai'
          ? `${buddyDisplayName(buddy)} has a new AI soul.`
          : `${buddyDisplayName(buddy)} kept its local quirk. AI is unavailable.`;
      setBuddyNotice(notice);
      announce(notice);
    });
  }, [activeBuddy, buddySoulPending, generateBuddySoul]);

  const handleBuddyCardNotice = useCallback((notice: string) => {
    setBuddyNotice(notice);
    announce(notice);
  }, []);

  const handleBuddyCommand = useCallback(
    async (command: BuddyCommand) => {
      cancelVoice();
      clearDraft();
      setAttachments([]);

      const notice = await applyBuddyCommand(command, {
        activeBuddy,
        setActiveBuddy,
        setBuddyCardVisible,
        setBuddyPetPulse,
        buddyChatMode,
        buddyPanel,
        setBuddyChatMode: updateBuddyChatMode,
        setBuddyPanel,
        buddyReactionMode,
        setBuddyReactionMode,
        previousReactionModeRef,
        generateBuddySoul,
        user,
        db,
      });

      setBuddyNotice(notice);
      if (notice) announce(notice);
    },
    [
      activeBuddy,
      buddyChatMode,
      buddyPanel,
      buddyReactionMode,
      cancelVoice,
      clearDraft,
      db,
      generateBuddySoul,
      setAttachments,
      setBuddyReactionMode,
      updateBuddyChatMode,
      user,
    ]
  );

  const runBuddyAsk = useCallback(
    async (
      buddy: NonNullable<Awaited<ReturnType<typeof getActiveBuddy>>>,
      originalText: string
    ) => {
      if (!user || buddyAskRef.current) return;
      if (buddyReactionMode === 'off') return;
      buddyAskRef.current = true;
      setBuddyThinking(true);

      try {
        const turnKey = Crypto.randomUUID();
        let conversationId = activeIdRef.current;
        if (conversationId == null) {
          const created = await store.createConversation(user.id, 'New chat', scopeAgentId);
          adoptConversation(created);
          conversationId = created.id;
        }

        await store.addMessage(
          user.id,
          conversationId,
          'user',
          originalText,
          [],
          [],
          {
            agentId: scopeAgentId,
            turnKey,
            buddy: {
              source: 'user',
              asked: true,
              speciesId: buddy.speciesId,
              formId: buddy.currentFormId,
            },
          }
        );

        const includeChatContext = await loadBuddyChatContextEnabled();
        let lastAssistantReply: string | null = null;
        for (let index = messages.length - 1; index >= 0; index -= 1) {
          const candidate = messages[index];
          if (candidate?.role === 'assistant' && !candidate.buddy) {
            lastAssistantReply = candidate.content;
            break;
          }
        }

        let reply: BuddyChatResult | null = null;
        if (requestAddressedReply) {
          reply = await requestAddressedReply({
            message: originalText,
            includeChatContext,
            contextEvents: buddyEvents,
            lastAssistantReply,
          });
        }
        if (!reply) {
          const raw = await requestBuddyCompletion(
            buildAddressedBuddyInput({
              buddy,
              message: originalText,
              includeChatContext,
              contextEvents: buddyEvents,
              lastAssistantReply,
            })
          );
          reply = raw;
        }

        const stock = stockBuddyReply(buddy);
        const finalReply: BuddyChatResult =
          reply.source === 'ai' && reply.text.trim()
            ? { ...reply, text: reply.text.trim() }
            : { text: stock, source: 'local', offline: true };

        await store.addMessage(
          user.id,
          conversationId,
          'assistant',
          finalReply.text,
          [],
          [],
          {
            agentId: scopeAgentId,
            turnKey,
            buddy: {
              source: finalReply.source,
              offline: finalReply.offline,
              speciesId: buddy.speciesId,
              formId: buddy.currentFormId,
            },
          }
        );

        const replyResult = finalReply;

        const refreshed = await store.listMessages(user.id, conversationId, 200);
        setMessages(refreshed);
        await refreshList();

        announce(`${buddyDisplayName(buddy)} replied: ${replyResult.text}`);
      } catch {
        // A Buddy exchange never blocks or changes the agent. Failures are local.
      } finally {
        buddyAskRef.current = false;
        setBuddyThinking(false);
      }
    },
    [
      activeIdRef,
      adoptConversation,
      buddyEvents,
      buddyReactionMode,
      messages,
      refreshList,
      requestAddressedReply,
      scopeAgentId,
      setMessages,
      store,
      user,
    ]
  );

  return {
    activeBuddy,
    buddyCardVisible,
    buddyChatMode,
    buddyNotice,
    buddyPanel,
    handleBuddyPanelSelect,
    setBuddyChatMode: updateBuddyChatMode,
    buddyPetPulse,
    buddySoul,
    buddySoulPending,
    buddyThinking,
    handleBuddyCardNotice,
    handleBuddyCommand,
    handleGenerateBuddySoul,
    runBuddyAsk,
    setActiveBuddy,
    setBuddyCardVisible,
  };
}
