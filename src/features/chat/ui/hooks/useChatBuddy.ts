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

import { requestBuddyCompletion } from '@/engine/ai/buddy-chat';
import { loadBuddyChatContextEnabled } from '@/engine/buddy/chat-settings';
import { BUDDY_COMMAND_LIST, type BuddyCommand } from '@/engine/buddy/commands';
import type { BuddyReactionMode } from '@/engine/buddy/reaction-settings';
import { requestBuddySoul } from '@/engine/buddy/soul';
import { getActiveBuddy } from '@/engine/buddy/store';
import type { PickedAttachment } from '@/engine/chat/chat-attachments';
import type { ChatMessage, ChatStore, Conversation } from '@/engine/chat/chat';
import { useBuddyReactions } from '@/features/buddy';
import { announce } from '@/platform/observability/announcements';

import type { BuddySoulState } from '../AgentChatView.types';
import { buddyDisplayName } from '../chatViewHelpers';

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

type BuddyCommandContext = {
  activeBuddy: Awaited<ReturnType<typeof getActiveBuddy>>;
  setActiveBuddy: (buddy: Awaited<ReturnType<typeof getActiveBuddy>>) => void;
  setBuddyCardVisible: (visible: boolean) => void;
  setBuddyPetPulse: Dispatch<SetStateAction<number>>;
  buddyReactionMode: BuddyReactionMode;
  setBuddyReactionMode: (mode: BuddyReactionMode) => Promise<unknown> | void;
  previousReactionModeRef: MutableRefObject<'minimal' | 'full'>;
  generateBuddySoul: (
    buddy: NonNullable<Awaited<ReturnType<typeof getActiveBuddy>>>
  ) => Promise<{ source: string }>;
  user: { id: number; name: string } | null;
  db: SQLiteDatabase;
};

async function applyBuddyCommand(
  command: BuddyCommand,
  context: BuddyCommandContext
): Promise<string | null> {
  let notice: string | null = null;

  try {
    switch (command.kind) {
      case 'open':
      case 'card':
      case 'pet': {
        const buddy =
          context.activeBuddy ??
          (context.user ? await getActiveBuddy(context.db, context.user.id) : null);
        if (!buddy) {
          notice = 'No Buddy is active yet.';
          break;
        }
        context.setActiveBuddy(buddy);
        context.setBuddyCardVisible(true);
        if (command.kind === 'pet') {
          context.setBuddyPetPulse((current) => current + 1);
          notice = `${buddyDisplayName(buddy)} loved that. Hearts are local only.`;
        } else {
          notice = `${buddyDisplayName(buddy)} profile opened.`;
        }
        break;
      }
      case 'off':
      case 'mute': {
        if (context.buddyReactionMode !== 'off') {
          context.previousReactionModeRef.current = context.buddyReactionMode;
        }
        await context.setBuddyReactionMode('off');
        notice =
          command.kind === 'mute'
            ? 'Buddy is muted. Reactions use no AI.'
            : 'Buddy reactions are off. Reactions use no AI.';
        break;
      }
      case 'on':
      case 'unmute': {
        const next =
          context.buddyReactionMode === 'off'
            ? context.previousReactionModeRef.current
            : context.buddyReactionMode;
        await context.setBuddyReactionMode(next);
        notice =
          command.kind === 'unmute'
            ? 'Buddy is unmuted. Reactions are on.'
            : 'Buddy reactions are on.';
        break;
      }
      case 'soul': {
        const buddy =
          context.activeBuddy ??
          (context.user ? await getActiveBuddy(context.db, context.user.id) : null);
        if (!buddy) {
          notice = 'No Buddy is active yet.';
          break;
        }
        context.setActiveBuddy(buddy);
        context.setBuddyCardVisible(true);
        const soul = await context.generateBuddySoul(buddy);
        notice =
          soul.source === 'ai'
            ? `${buddyDisplayName(buddy)} has a new AI soul.`
            : `${buddyDisplayName(buddy)} kept its local quirk. AI is unavailable.`;
        break;
      }
      case 'unsupported': {
        notice = `Buddy commands: ${BUDDY_COMMAND_LIST.join(', ')}.`;
        break;
      }
    }
  } catch {
    notice = 'Could not update Buddy. Please try again.';
  }

  return notice;
}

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
  } = useBuddyReactions();
  const [buddyThinking, setBuddyThinking] = useState(false);
  const [activeBuddy, setActiveBuddy] = useState<
    Awaited<ReturnType<typeof getActiveBuddy>>
  >(null);
  const [buddyCardVisible, setBuddyCardVisible] = useState(false);
  const [buddyNotice, setBuddyNotice] = useState<string | null>(null);
  const [buddyPetPulse, setBuddyPetPulse] = useState(0);
  const [buddySoul, setBuddySoul] = useState<BuddySoulState | null>(null);
  const [buddySoulPending, setBuddySoulPending] = useState(false);
  const previousReactionModeRef = useRef<'minimal' | 'full'>('full');
  const buddyAskRef = useRef(false);

  useEffect(() => {
    if (!buddyNotice) {
      return;
    }

    const timer = setTimeout(() => setBuddyNotice(null), 5000);
    return () => clearTimeout(timer);
  }, [buddyNotice]);

  const generateBuddySoul = useCallback(
    async (buddy: NonNullable<Awaited<ReturnType<typeof getActiveBuddy>>>) => {
      setBuddySoulPending(true);
      try {
        const soul = await requestBuddySoul(buddy);
        setBuddySoul({ buddyId: buddy.id, ...soul });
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
      buddyReactionMode,
      cancelVoice,
      clearDraft,
      db,
      generateBuddySoul,
      setAttachments,
      setBuddyReactionMode,
      user,
    ]
  );

  const runBuddyAsk = useCallback(
    async (
      buddy: NonNullable<Awaited<ReturnType<typeof getActiveBuddy>>>,
      prompt: string,
      originalText: string
    ) => {
      if (!user || buddyAskRef.current) return;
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

        const reply = await requestBuddyCompletion({
          buddy,
          message: prompt || originalText,
          contextEvents: buddyEvents,
          lastAssistantReply,
          includeChatContext,
        });

        await store.addMessage(
          user.id,
          conversationId,
          'assistant',
          reply.text,
          [],
          [],
          {
            agentId: scopeAgentId,
            turnKey,
            buddy: {
              source: reply.source,
              offline: reply.offline,
              speciesId: buddy.speciesId,
              formId: buddy.currentFormId,
            },
          }
        );

        const refreshed = await store.listMessages(user.id, conversationId, 200);
        setMessages(refreshed);
        await refreshList();

        announce(`${buddyDisplayName(buddy)} replied: ${reply.text}`);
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
      messages,
      refreshList,
      scopeAgentId,
      setMessages,
      store,
      user,
    ]
  );

  return {
    activeBuddy,
    buddyCardVisible,
    buddyNotice,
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
