import Ionicons from '@expo/vector-icons/Ionicons';
import { BottomSheet, RNHostView } from '@expo/ui';
import { useRouter, type Href } from 'expo-router';
import { memo, useMemo, useState } from 'react';
import { Alert, Pressable, ScrollView, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import type { Channel } from '@/engine/channels';
import type { Conversation } from '@/engine/chat/chat';
import {
  ChannelActionsSheet,
  ChannelEditorSheet,
  useChannels,
} from '@/features/channels';
import { useScope } from '@/features/navigation';
import { useTabletLayout } from '@/platform/layout/tablet-layout-context';
import { useAppTheme, useStyles } from '@/shared/theme/context';
import { spacing } from '@/shared/theme/theme';
import { AppText } from '@/shared/ui/AppText';

import { makeStyles } from './conversationSwitcherStyles';
import { conversationDot } from './chatHeaderModel';
import type { ChannelActivity } from './activitySelector';
import { useConversationSwitcherData } from './useConversationSwitcherData';

type EditorState = { mode: 'create' } | { mode: 'edit'; channel: Channel };

type ConversationSwitcherSheetProps = {
  visible: boolean;
  onClose: () => void;
  conversations: readonly Conversation[];
  activeId: number | null;
  agentName: string;
  modelName?: string | null;
  /** Running / needs-input work per channel for the row dots. */
  channelActivity?: Record<string, ChannelActivity>;
  /** Channel chats keep one thread, so recent history is read-only noise. */
  historyEnabled?: boolean;
  onSelectModel: () => void;
  onSelectConversation: (conversation: Conversation) => void;
};

function channelHref(id: string): Href {
  return `/channels/${encodeURIComponent(id)}` as Href;
}

export const ConversationSwitcherSheet = memo(function ConversationSwitcherSheet({
  visible,
  onClose,
  conversations,
  activeId,
  agentName,
  modelName,
  channelActivity,
  historyEnabled = true,
  onSelectModel,
  onSelectConversation,
}: ConversationSwitcherSheetProps) {
  const { colors } = useAppTheme();
  const styles = useStyles(makeStyles);
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const { layout } = useTabletLayout();
  const { setScope } = useScope();
  const { channels, createChannel, updateChannel, setChannelMuted, archiveChannel, moveChannel } =
    useChannels();
  const data = useConversationSwitcherData({
    conversations,
    activeId,
    agentName,
    modelName,
  });
  const [editor, setEditor] = useState<EditorState | null>(null);
  const [actionsId, setActionsId] = useState<string | null>(null);
  const actionsChannel = useMemo(
    () => channels.find((channel) => channel.id === actionsId) ?? null,
    [actionsId, channels]
  );
  const actionsIndex = actionsChannel
    ? channels.findIndex((channel) => channel.id === actionsChannel.id)
    : -1;

  function selectMain() {
    if (data.mainSelected) return;
    setScope({ kind: 'everything' });
    router.navigate('/chat' as Href);
    onClose();
  }

  function selectChannel(id: string) {
    const channel = data.channels.find((entry) => entry.id === id);
    if (!channel || channel.selected) return;
    setScope({ kind: 'channel', channelId: id });
    router.navigate(channelHref(id));
    onClose();
  }

  function selectHistory(id: number) {
    const conversation = conversations.find((entry) => entry.id === id);
    if (!conversation) return;
    onSelectConversation(conversation);
    onClose();
  }

  function openActions(channel: Channel) {
    setActionsId(channel.id);
  }

  function confirmArchive(channel: Channel) {
    setActionsId(null);
    Alert.alert(`Archive #${channel.name}?`, 'The conversation stays in All chats.', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Archive',
        style: 'destructive',
        onPress: () => void archiveChannel(channel.id),
      },
    ]);
  }

  return (
    <>
      <BottomSheet
        isPresented={visible}
        onDismiss={onClose}
        shouldDismissOnBackPress
        shouldDismissOnClickOutside
        snapPoints={['half', 'full']}
        showDragIndicator
        contentPadding={{ top: 0, right: 0, bottom: 0, left: 0 }}
        containerColor={colors.surface}
        contentColor={colors.text}
        testID="conversation-switcher"
      >
        <RNHostView>
          <View
            accessibilityViewIsModal
            importantForAccessibility="yes"
            testID="conversation-switcher-content"
            style={[
              styles.host,
              layout.isTablet && styles.hostTablet,
              { paddingBottom: Math.max(insets.bottom, spacing.md) },
            ]}
          >
            <View style={styles.handle} />
            <View style={styles.header}>
              <AppText accessibilityRole="header" style={styles.headerTitle} variant="title">
                Conversations
              </AppText>
              <Pressable
                accessibilityLabel="Close conversations"
                accessibilityRole="button"
                hitSlop={8}
                onPress={onClose}
                style={({ pressed }) => [styles.close, pressed && styles.pressed]}
              >
                <Ionicons name="close" size={20} color={colors.textMuted} />
              </Pressable>
            </View>

            <ScrollView
              contentContainerStyle={styles.scrollContent}
              keyboardShouldPersistTaps="handled"
              showsVerticalScrollIndicator={false}
            >
              <Pressable
                accessibilityLabel="Main thread, one continuous conversation"
                accessibilityRole="button"
                accessibilityState={{ selected: data.mainSelected }}
                onPress={selectMain}
                style={({ pressed }) => [
                  styles.row,
                  data.mainSelected && styles.rowSelected,
                  pressed && styles.pressed,
                ]}
              >
                <View style={styles.rowIcon}>
                  <Ionicons name="chatbubble-outline" size={18} color={colors.accent} />
                </View>
                <View style={styles.rowText}>
                  <AppText style={styles.rowTitle}>Main thread</AppText>
                  <AppText numberOfLines={1} style={styles.rowSubtitle}>
                    One continuous conversation
                  </AppText>
                </View>
                {data.mainSelected ? (
                  <Ionicons name="checkmark" size={18} color={colors.accent} />
                ) : null}
              </Pressable>

              <AppText style={styles.section}>Channels</AppText>
              {data.channels.map((channel) => {
                const working = channelActivity?.[channel.id];
                const dot = conversationDot({
                  needsInput: working?.needsInput,
                  running: working?.running,
                  unread: channel.unread,
                });
                const stateLabel =
                  dot === 'attention'
                    ? channel.unread
                      ? ', unread'
                      : ', needs attention'
                    : dot === 'running'
                      ? ', running'
                      : '';

                return (
                  <Pressable
                    key={channel.id}
                    accessibilityLabel={`${channel.name} channel${stateLabel}`}
                    accessibilityRole="button"
                    accessibilityState={{ selected: channel.selected }}
                    onPress={() => selectChannel(channel.id)}
                    onLongPress={() => {
                      const real = channels.find((entry) => entry.id === channel.id);
                      if (real) openActions(real);
                    }}
                    style={({ pressed }) => [
                      styles.row,
                      channel.selected && styles.rowSelected,
                      pressed && styles.pressed,
                    ]}
                  >
                    <View style={styles.rowIcon}>
                      <Ionicons
                        name={channel.icon ?? 'chatbubbles-outline'}
                        size={18}
                        color={channel.selected ? colors.accent : colors.textMuted}
                      />
                    </View>
                    <View style={styles.rowText}>
                      <AppText style={styles.rowTitle}>{channel.name}</AppText>
                      {channel.subtitle ? (
                        <AppText numberOfLines={1} style={styles.rowSubtitle}>
                          {channel.subtitle}
                        </AppText>
                      ) : null}
                    </View>
                    {dot ? (
                      <View
                        accessibilityElementsHidden
                        testID={`channel-dot-${dot}-${channel.id}`}
                        style={dot === 'attention' ? styles.unreadDot : styles.runningDot}
                      />
                    ) : null}
                    {channel.selected ? (
                      <Ionicons name="checkmark" size={18} color={colors.accent} />
                    ) : null}
                  </Pressable>
                );
              })}

              <Pressable
                accessibilityLabel="New channel"
                accessibilityRole="button"
                onPress={() => setEditor({ mode: 'create' })}
                style={({ pressed }) => [styles.row, pressed && styles.pressed]}
              >
                <View style={styles.rowIcon}>
                  <Ionicons name="add" size={20} color={colors.accent} />
                </View>
                <AppText style={[styles.rowTitle, styles.accent]}>New channel</AppText>
              </Pressable>

              {historyEnabled ? (
                <>
                  <AppText style={styles.section}>Chat history</AppText>
                  {data.history.map((entry) => (
                    <Pressable
                      key={entry.id}
                      accessibilityLabel={`Open chat ${entry.title}, ${entry.dateLabel}`}
                      accessibilityRole="button"
                      onPress={() => selectHistory(entry.id)}
                      style={({ pressed }) => [styles.row, pressed && styles.pressed]}
                    >
                      <View style={styles.rowIcon}>
                        <Ionicons name="time-outline" size={18} color={colors.textMuted} />
                      </View>
                      <View style={styles.rowText}>
                        <AppText numberOfLines={1} style={styles.rowTitle}>
                          {entry.title}
                        </AppText>
                        <AppText style={styles.rowSubtitle}>{entry.dateLabel}</AppText>
                      </View>
                    </Pressable>
                  ))}
                  <Pressable
                    accessibilityLabel="See all conversations"
                    accessibilityRole="button"
                    onPress={() => {
                      router.push('/conversations' as Href);
                      onClose();
                    }}
                    style={({ pressed }) => [styles.row, pressed && styles.pressed]}
                  >
                    <AppText style={[styles.rowTitle, styles.accent]}>See all conversations</AppText>
                    <Ionicons name="chevron-forward" size={16} color={colors.textFaint} />
                  </Pressable>
                </>
              ) : null}
            </ScrollView>

            <Pressable
              accessibilityLabel={`Agent and model, ${data.agentModelLabel}`}
              accessibilityRole="button"
              onPress={() => {
                onSelectModel();
                onClose();
              }}
              style={({ pressed }) => [styles.modelRow, pressed && styles.pressed]}
            >
              <View style={styles.modelText}>
                <AppText style={styles.modelLabel}>Agent and model</AppText>
                <AppText numberOfLines={1} style={styles.modelValue}>
                  {data.agentModelLabel}
                </AppText>
              </View>
              <Ionicons name="chevron-forward" size={16} color={colors.textFaint} />
            </Pressable>
          </View>
        </RNHostView>
      </BottomSheet>

      <ChannelActionsSheet
        channel={actionsChannel}
        canMoveUp={actionsIndex > 0}
        canMoveDown={actionsIndex >= 0 && actionsIndex < channels.length - 1}
        onClose={() => setActionsId(null)}
        onEdit={() => {
          if (!actionsChannel) return;
          const channel = actionsChannel;
          setActionsId(null);
          setEditor({ mode: 'edit', channel });
        }}
        onToggleMute={() => {
          if (!actionsChannel) return;
          const channel = actionsChannel;
          setActionsId(null);
          void setChannelMuted(channel.id, !channel.muted);
        }}
        onChangePlugin={() => {
          if (!actionsChannel) return;
          const channel = actionsChannel;
          setActionsId(null);
          setEditor({ mode: 'edit', channel });
        }}
        onMoveUp={() => {
          if (!actionsChannel || actionsIndex <= 0) return;
          void moveChannel(actionsChannel.id, actionsIndex - 1);
          setActionsId(null);
        }}
        onMoveDown={() => {
          if (!actionsChannel || actionsIndex < 0) return;
          void moveChannel(actionsChannel.id, actionsIndex + 1);
          setActionsId(null);
        }}
        onArchive={() => {
          if (actionsChannel) confirmArchive(actionsChannel);
        }}
        onNewChannel={() => {
          setActionsId(null);
          setEditor({ mode: 'create' });
        }}
      />

      {editor ? (
        <ChannelEditorSheet
          key={editor.mode === 'edit' ? `edit:${editor.channel.id}` : 'create'}
          visible
          mode={editor.mode}
          channel={editor.mode === 'edit' ? editor.channel : null}
          initialName=""
          initialPluginId={null}
          onClose={() => setEditor(null)}
          onSubmit={async (input) => {
            if (editor.mode === 'edit') {
              await updateChannel(editor.channel.id, input);
              setEditor(null);
              return;
            }

            const created = await createChannel(input);
            setEditor(null);
            router.navigate(channelHref(created.id));
            onClose();
          }}
        />
      ) : null}
    </>
  );
});
