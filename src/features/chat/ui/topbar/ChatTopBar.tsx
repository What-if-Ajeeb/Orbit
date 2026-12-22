import Ionicons from '@expo/vector-icons/Ionicons';
import { memo } from 'react';

import { AppTopBar, type TopBarState } from '@/features/navigation';

import type { ChatHeaderIcon, ChatHeaderModel, ChatHeaderTone } from './chatHeaderModel';

const ICONS: Record<ChatHeaderIcon, keyof typeof Ionicons.glyphMap> = {
  chat: 'chatbubble-outline',
  channel: 'chatbubbles-outline',
  history: 'time-outline',
  task: 'document-text-outline',
};

function stateFor(tone: ChatHeaderTone): TopBarState {
  if (tone === 'working') return 'working';
  if (tone === 'needs') return 'needs';
  if (tone === 'error') return 'error';
  return 'idle';
}

type ChatTopBarProps = {
  model: ChatHeaderModel;
  compact?: boolean;
  onLeftPress: () => void;
  onPress: () => void;
  onMore: () => void;
  pillMaxWidth?: number;
  elevated?: boolean;
  /** Overrides the left control's label; defaults to Open menu / Back. */
  leftLabel?: string;
  /** Overrides the overflow label; the attention dot still gets its own label. */
  moreLabel?: string;
  pillAccessibilityLabel?: string;
};

/** Conversation Manager bar: scope on the left, thread pill, actions on the right. */
export const ChatTopBar = memo(function ChatTopBar({
  model,
  compact = false,
  onLeftPress,
  onPress,
  onMore,
  pillMaxWidth = 420,
  elevated = false,
  leftLabel,
  moreLabel,
  pillAccessibilityLabel,
}: ChatTopBarProps) {
  const resolvedMoreLabel =
    moreLabel ?? (model.dot === 'attention' ? 'Chat options, attention needed' : 'Chat options');

  return (
    <AppTopBar
      variant="conversation"
      leftAction={model.leftAction}
      onLeftPress={onLeftPress}
      leftLabel={leftLabel}
      icon={ICONS[model.icon]}
      iconText={model.icon === 'channel' ? '#' : undefined}
      title={model.title}
      subtitle={model.subtitle}
      state={stateFor(model.subtitleTone)}
      dot={model.dot}
      onPress={onPress}
      pillAccessibilityLabel={pillAccessibilityLabel}
      onMore={onMore}
      moreLabel={resolvedMoreLabel}
      compact={compact}
      pillMaxWidth={pillMaxWidth}
      elevated={elevated}
    />
  );
});
