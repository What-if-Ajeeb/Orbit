import * as Speech from 'expo-speech';
import type { SQLiteDatabase } from 'expo-sqlite';
import type { Dispatch, MutableRefObject, SetStateAction } from 'react';

import {
  loadBuddyChatContextEnabled,
  saveBuddyChatContextEnabled,
} from '@/engine/buddy/chat-settings';
import type { BuddyChatMode, BuddyChatPanel } from '@/engine/buddy/chat-mode';
import {
  BUDDY_COMMAND_LIST,
  type BuddyCommand,
  type BuddyCommandKind,
} from '@/engine/buddy/commands';
import {
  buddyInteractionMessage,
  buddyVoiceLine,
  performBuddyInteraction,
} from '@/engine/buddy/interactions';
import { buddyMoodLabel } from '@/engine/buddy/labels';
import type { BuddyReactionMode } from '@/engine/buddy/reaction-settings';
import { getActiveBuddy } from '@/engine/buddy/store';

import { buddyDisplayName } from '../chatViewHelpers';

export type BuddyCommandContext = {
  activeBuddy: Awaited<ReturnType<typeof getActiveBuddy>>;
  setActiveBuddy: (buddy: Awaited<ReturnType<typeof getActiveBuddy>>) => void;
  setBuddyCardVisible: (visible: boolean) => void;
  setBuddyPetPulse: Dispatch<SetStateAction<number>>;
  buddyChatMode: BuddyChatMode;
  buddyPanel: BuddyChatPanel;
  setBuddyChatMode: (mode: BuddyChatMode) => Promise<unknown> | void;
  setBuddyPanel: (panel: BuddyChatPanel) => void;
  buddyReactionMode: BuddyReactionMode;
  setBuddyReactionMode: (mode: BuddyReactionMode) => Promise<unknown> | void;
  previousReactionModeRef: MutableRefObject<'minimal' | 'full'>;
  generateBuddySoul: (
    buddy: NonNullable<Awaited<ReturnType<typeof getActiveBuddy>>>
  ) => Promise<{ source: string }>;
  user: { id: number; name: string } | null;
  db: SQLiteDatabase;
};

const PANEL_BY_KIND: Partial<Record<BuddyCommandKind, BuddyChatPanel>> = {
  profile: 'profile',
  collection: 'collection',
  customize: 'customize',
  evolve: 'evolve',
  progress: 'progress',
  reactions: 'reactions',
  tree: 'tree',
};

const PANEL_LABELS: Record<BuddyChatPanel, string> = {
  home: 'home',
  profile: 'profile',
  collection: 'collection',
  customize: 'customize',
  evolve: 'evolution',
  progress: 'progress',
  reactions: 'reaction history',
  tree: 'species tree',
};

async function resolveBuddy(
  context: BuddyCommandContext
): Promise<Awaited<ReturnType<typeof getActiveBuddy>>> {
  const buddy =
    context.activeBuddy ??
    (context.user ? await getActiveBuddy(context.db, context.user.id) : null);
  if (buddy) context.setActiveBuddy(buddy);
  return buddy;
}

export async function applyBuddyCommand(
  command: BuddyCommand,
  context: BuddyCommandContext
): Promise<string | null> {
  let notice: string | null = null;

  try {
    const panel = PANEL_BY_KIND[command.kind];
    if (panel) {
      await context.setBuddyChatMode('on');
      context.setBuddyPanel(panel);
      context.setBuddyCardVisible(false);
      notice = `Buddy ${PANEL_LABELS[panel]} opened in chat.`;
      return notice;
    }

    switch (command.kind) {
      case 'open': {
        const buddy = await resolveBuddy(context);
        await context.setBuddyChatMode('on');
        context.setBuddyPanel('home');
        context.setBuddyCardVisible(false);
        notice = buddy
          ? `${buddyDisplayName(buddy)} opened in chat.`
          : 'Buddy mode is on in chat.';
        break;
      }
      case 'card': {
        const buddy = await resolveBuddy(context);
        await context.setBuddyChatMode('on');
        context.setBuddyPanel('home');
        context.setBuddyCardVisible(Boolean(buddy));
        notice = buddy
          ? `${buddyDisplayName(buddy)} card opened.`
          : 'Buddy mode is on in chat.';
        break;
      }
      case 'on': {
        const buddy = await resolveBuddy(context);
        await context.setBuddyChatMode('on');
        context.setBuddyPanel('home');
        notice = buddy
          ? `${buddyDisplayName(buddy)} is in chat.`
          : 'Buddy mode is on in chat.';
        break;
      }
      case 'off': {
        await context.setBuddyChatMode('off');
        context.setBuddyCardVisible(false);
        notice = 'Buddy mode is off.';
        break;
      }
      case 'mute': {
        if (context.buddyReactionMode !== 'off') {
          context.previousReactionModeRef.current = context.buddyReactionMode;
        }
        await context.setBuddyReactionMode('off');
        notice = 'Buddy is muted. Reactions use no AI.';
        break;
      }
      case 'unmute': {
        const next =
          context.buddyReactionMode === 'off'
            ? context.previousReactionModeRef.current
            : context.buddyReactionMode;
        await context.setBuddyReactionMode(next);
        notice = 'Buddy is unmuted. Reactions are on.';
        break;
      }
      case 'minimal':
      case 'full': {
        context.previousReactionModeRef.current = command.kind;
        await context.setBuddyReactionMode(command.kind);
        notice = `Buddy reactions set to ${command.kind}.`;
        break;
      }
      case 'pet':
      case 'feed':
      case 'play':
      case 'train': {
        const buddy = await resolveBuddy(context);
        if (!buddy) {
          notice = 'No Buddy is active yet.';
          break;
        }
        await context.setBuddyChatMode('on');
        context.setBuddyPanel('home');

        let updated = buddy;
        let message = buddyInteractionMessage(buddy, command.kind);
        if (context.user) {
          try {
            const result = await performBuddyInteraction(
              context.db,
              context.user.id,
              buddy,
              command.kind,
              'buddy_chat'
            );
            updated = result.buddy;
            message = result.message;
          } catch {
            // Keep local feedback even when persistence is unavailable.
          }
        }
        context.setActiveBuddy(updated);
        if (command.kind === 'pet') {
          context.setBuddyPetPulse((current) => current + 1);
        }
        notice = message;
        break;
      }
      case 'voice': {
        const buddy = await resolveBuddy(context);
        if (!buddy) {
          notice = 'No Buddy is active yet.';
          break;
        }
        await context.setBuddyChatMode('on');
        context.setBuddyPanel('home');
        const line = buddyVoiceLine(buddy);
        try {
          Speech.stop();
          Speech.speak(line, { rate: 0.95, pitch: 1.0 });
        } catch {
          // Speech is optional; the text line is still shown.
        }
        notice = `${buddyDisplayName(buddy)} says: ${line}`;
        break;
      }
      case 'soul': {
        const buddy = await resolveBuddy(context);
        if (!buddy) {
          notice = 'No Buddy is active yet.';
          break;
        }
        await context.setBuddyChatMode('on');
        context.setBuddyPanel('home');
        context.setBuddyCardVisible(false);
        const soul = await context.generateBuddySoul(buddy);
        notice =
          soul.source === 'ai'
            ? `${buddyDisplayName(buddy)} has a new AI soul.`
            : `${buddyDisplayName(buddy)} kept its local quirk. AI is unavailable.`;
        break;
      }
      case 'status': {
        const buddy = await resolveBuddy(context);
        const modeLabel =
          context.buddyChatMode === 'on'
            ? `on (${PANEL_LABELS[context.buddyPanel]})`
            : 'off';
        if (!buddy) {
          notice = `Buddy mode is ${modeLabel}. No Buddy is active yet.`;
        } else {
          notice = `${buddyDisplayName(buddy)} · Lv ${buddy.level} · ${buddyMoodLabel(
            buddy.mood
          )} · Bond ${buddy.bond}% · Mode ${modeLabel} · Reactions ${
            context.buddyReactionMode
          }.`;
        }
        break;
      }
      case 'context': {
        const enabled = await loadBuddyChatContextEnabled();
        await saveBuddyChatContextEnabled(!enabled);
        notice = !enabled
          ? 'Buddy can use a redacted chat excerpt when you ask.'
          : 'Buddy will answer without chat context.';
        break;
      }
      case 'help': {
        notice = `Buddy keywords: ${BUDDY_COMMAND_LIST.join(', ')}.`;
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
