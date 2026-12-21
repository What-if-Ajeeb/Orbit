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
};

/** Conversation Manager bar. Standalone in PR-1; ChatScreen wiring follows. */
export const ChatTopBar = memo(function ChatTopBar({
  model,
  compact = false,
  onLeftPress,
  onPress,
  onMore,
  pillMaxWidth = 420,
  elevated = false,
}: ChatTopBarProps) {
  const moreLabel =
    model.dot === 'attention' ? 'Chat options, attention needed' : 'Chat options';

  return (
    <AppTopBar
      variant="conversation"
      leftAction={model.leftAction}
      onLeftPress={onLeftPress}
      icon={ICONS[model.icon]}
      iconText={model.icon === 'channel' ? '#' : undefined}
      title={model.title}
      subtitle={model.subtitle}
      state={stateFor(model.subtitleTone)}
      dot={model.dot}
      onPress={onPress}
      onMore={onMore}
      moreLabel={moreLabel}
      compact={compact}
      pillMaxWidth={pillMaxWidth}
      elevated={elevated}
    />
  );
});
