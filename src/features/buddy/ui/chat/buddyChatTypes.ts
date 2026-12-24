import type { BuddyChatMode, BuddyChatPanel } from '@/engine/buddy/chat-mode';
import type { BuddyCommand } from '@/engine/buddy/commands';
import type { BuddyInteraction } from '@/engine/buddy/interactions';
import type { BuddySoul } from '@/engine/buddy/soul';
import type { BuddyAnimationState, UserBuddy } from '@/engine/buddy/types';

export type { BuddyInteraction };

export type BuddyChatSoul = (BuddySoul & { buddyId: string }) | null;

export type BuddyChatCommandHandler = (command: BuddyCommand) => Promise<void> | void;

export type BuddyChatPanelProps = {
  buddy: UserBuddy;
  onBuddyChanged: (buddy: UserBuddy) => void;
  onNotice: (notice: string) => void;
  onSelectPanel: (panel: BuddyChatPanel) => void;
  onCommand: BuddyChatCommandHandler;
};

export type BuddyChatSurfaceProps = {
  mode: BuddyChatMode;
  panel: BuddyChatPanel;
  buddy: UserBuddy | null;
  soul: BuddyChatSoul;
  soulPending: boolean;
  petPulse: number;
  onSelectPanel: (panel: BuddyChatPanel) => void;
  onCommand: BuddyChatCommandHandler;
  onModeChange: (mode: BuddyChatMode) => Promise<unknown> | void;
  onBuddyChanged: (buddy: UserBuddy) => void;
  onNotice: (notice: string) => void;
  onGenerateSoul: () => void;
};

export type BuddySoulView = BuddySoul | null;

export type BuddyChatAnimation = BuddyAnimationState;
