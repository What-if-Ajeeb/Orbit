import Ionicons from '@expo/vector-icons/Ionicons';
import { useRouter, type Href } from 'expo-router';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Alert,
  Animated,
  type LayoutChangeEvent,
  Pressable,
  type ScrollViewInstance,
  ScrollView,
  StyleSheet,
  Text,
} from 'react-native';

import { ChannelActionsSheet } from '@/components/channels/ChannelActionsSheet';
import { ChannelEditorSheet } from '@/components/channels/ChannelEditorSheet';
import { ChannelGlyph } from '@/components/channels/ChannelGlyph';
import { ChannelPluginSheet } from '@/components/channels/ChannelPluginSheet';
import { useChannelPlugins } from '@/components/channels/useChannelPlugins';
import { useChannels } from '@/context/channels';
import { useAppTheme, useStyles, type AppTheme } from '@/shared/theme/context';
import { useReducedMotion } from '@/shared/hooks/useReducedMotion';
import { useEntrance, usePressScale, usePulse } from '@/shared/hooks/useMotion';
import type { Channel } from '@/lib/channels';
import { haptic } from '@/platform/haptics/haptics';
import { fonts, layout, radius, spacing } from '@/shared/theme/theme';

type ChatChannelsBarProps = {
  /** The channel currently open, or null for the main continuous thread. */
  activeChannelId?: string | null;
};

type EditorState = { mode: 'create' } | { mode: 'edit'; channel: Channel };

function channelHref(channelId: string): Href {
  return `/channels/${encodeURIComponent(channelId)}` as Href;
}

function ChannelChip({
  channel,
  pluginIcon,
  active,
  onPress,
  onLongPress,
  onLayout,
}: {
  channel: Channel;
  pluginIcon?: keyof typeof Ionicons.glyphMap | null;
  active: boolean;
  onPress: () => void;
  onLongPress: () => void;
  onLayout: (event: LayoutChangeEvent) => void;
}) {
  const { colors } = useAppTheme();
  const styles = useStyles(makeStyles);
  const press = usePressScale(0.96);
  const unread = channel.unread && !channel.muted;
  const unreadPulse = usePulse(unread, 0.45, 1, 1200);
  const tint = active ? colors.accent : colors.textMuted;

  return (
    <Animated.View onLayout={onLayout} style={press.animatedStyle}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`${channel.name} channel${unread ? ', unread' : ''}`}
        accessibilityHint={
          channel.purpose
            ? `Purpose: ${channel.purpose}. Long press for channel options`
            : 'Long press for channel options'
        }
        accessibilityState={{ selected: active }}
        delayLongPress={350}
        hitSlop={4}
        onLongPress={() => {
          haptic('selection');
          onLongPress();
        }}
        onPress={onPress}
        onPressIn={press.onPressIn}
        onPressOut={press.onPressOut}
        style={[styles.chip, active && styles.chipActive]}
      >
        <ChannelGlyph icon={channel.icon ?? pluginIcon} size={15} color={tint} />
        <Text
          numberOfLines={1}
          style={[styles.chipLabel, active && styles.chipLabelActive]}
        >
          {channel.name}
        </Text>
        {unread ? (
          <Animated.View
            accessibilityElementsHidden
            importantForAccessibility="no-hide-descendants"
            style={[styles.unreadDot, { opacity: unreadPulse }]}
          />
        ) : null}
      </Pressable>
    </Animated.View>
  );
}

/**
 * Topic switcher shown inside Chats. A channel is one persistent conversation;
 * every channel uses the same master-agent memory, so switching topics does not
 * fork what Orbit remembers. Main stays the continuous thread for everything
 * that does not belong to a topic.
 */
export function ChatChannelsBar({ activeChannelId = null }: ChatChannelsBarProps) {
  const { colors } = useAppTheme();
  const styles = useStyles(makeStyles);
  const router = useRouter();
  const reducedMotion = useReducedMotion();
  const {
    channels,
    createChannel,
    updateChannel,
    setChannelMuted,
    setChannelPlugin,
    archiveChannel,
    moveChannel,
  } = useChannels();
  const plugins = useChannelPlugins();
  const [editor, setEditor] = useState<EditorState | null>(null);
  const [actionsChannelId, setActionsChannelId] = useState<string | null>(null);
  const [pluginChannelId, setPluginChannelId] = useState<string | null>(null);
  const entrance = useEntrance({ offsetY: -4, duration: 200 });
  const mainPress = usePressScale(0.96);
  const addPress = usePressScale(0.92);
  const scrollRef = useRef<ScrollViewInstance>(null);
  const viewportWidth = useRef(0);
  const chipLayouts = useRef(new Map<string, { x: number; width: number }>());

  const pluginsById = useMemo(
    () => new Map(plugins.map((plugin) => [plugin.id, plugin])),
    [plugins]
  );
  const actionsChannel =
    channels.find((channel) => channel.id === actionsChannelId) ?? null;
  const pluginChannel =
    channels.find((channel) => channel.id === pluginChannelId) ?? null;
  const actionsIndex = actionsChannel
    ? channels.findIndex((channel) => channel.id === actionsChannel.id)
    : -1;

  const scrollChipIntoView = useCallback((channelId: string, animated: boolean) => {
    const chipLayout = chipLayouts.current.get(channelId);
    const width = viewportWidth.current;

    if (!chipLayout || width <= 0) {
      return;
    }

    const edgePadding = spacing.sm;
    const maxX = Math.max(0, chipLayout.x + chipLayout.width - width + edgePadding);
    const x = Math.min(Math.max(0, chipLayout.x - edgePadding), maxX);

    scrollRef.current?.scrollTo({ x, animated });
  }, []);

  useEffect(() => {
    if (activeChannelId === null) {
      scrollRef.current?.scrollTo({ x: 0, animated: !reducedMotion });
      return;
    }

    scrollChipIntoView(activeChannelId, !reducedMotion);
  }, [activeChannelId, channels.length, reducedMotion, scrollChipIntoView]);

  function openChannel(channelId: string) {
    haptic('selection');
    router.navigate(channelHref(channelId));
  }

  function handleChipLayout(channelId: string, event: LayoutChangeEvent) {
    const { x, width } = event.nativeEvent.layout;
    chipLayouts.current.set(channelId, { x, width });

    if (channelId === activeChannelId) {
      scrollChipIntoView(channelId, false);
    }
  }

  function handleViewportLayout(event: LayoutChangeEvent) {
    viewportWidth.current = event.nativeEvent.layout.width;

    if (activeChannelId !== null) {
      scrollChipIntoView(activeChannelId, false);
    }
  }

  const report = useCallback((action: string, actionError: unknown) => {
    Alert.alert(
      `${action} failed`,
      actionError instanceof Error ? actionError.message : 'Please try again.'
    );
  }, []);

  const reorder = useCallback(
    (channelId: string, targetIndex: number) => {
      void moveChannel(channelId, targetIndex).catch((moveError) =>
        report('Reorder', moveError)
      );
    },
    [moveChannel, report]
  );

  function confirmArchive(channel: Channel) {
    setActionsChannelId(null);
    Alert.alert(
      `Archive ${channel.name}?`,
      'The conversation stays in All chats. This only hides the channel.',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Archive',
          style: 'destructive',
          onPress: () => {
            void archiveChannel(channel.id)
              .then(() => {
                if (channel.id === activeChannelId) {
                  router.navigate('/chat' as Href);
                }
              })
              .catch((archiveError) => report('Archive', archiveError));
          },
        },
      ]
    );
  }

  return (
    <Animated.View style={[styles.root, entrance]}>
      <ScrollView
        ref={scrollRef}
        horizontal
        onLayout={handleViewportLayout}
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={styles.row}
      >
        <Animated.View style={mainPress.animatedStyle}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Main chat"
            accessibilityState={{ selected: activeChannelId === null }}
            hitSlop={4}
            onPress={() => {
              if (activeChannelId !== null) {
                haptic('selection');
              }

              router.navigate('/chat' as Href);
            }}
            onPressIn={mainPress.onPressIn}
            onPressOut={mainPress.onPressOut}
            style={[styles.chip, activeChannelId === null && styles.chipActive]}
          >
            <Ionicons
              name="chatbubbles-outline"
              size={15}
              color={activeChannelId === null ? colors.accent : colors.textMuted}
            />
            <Text
              style={[
                styles.chipLabel,
                activeChannelId === null && styles.chipLabelActive,
              ]}
            >
              Main
            </Text>
          </Pressable>
        </Animated.View>

        {channels.map((channel) => (
          <ChannelChip
            key={channel.id}
            channel={channel}
            pluginIcon={
              channel.pluginId ? pluginsById.get(channel.pluginId)?.icon ?? null : null
            }
            active={channel.id === activeChannelId}
            onPress={() => openChannel(channel.id)}
            onLongPress={() => setActionsChannelId(channel.id)}
            onLayout={(event) => handleChipLayout(channel.id, event)}
          />
        ))}

        <Animated.View style={addPress.animatedStyle}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="New channel"
            accessibilityHint="Creates a topic channel, not a new main chat"
            hitSlop={4}
            onPress={() => {
              haptic('selection');
              setEditor({ mode: 'create' });
            }}
            onPressIn={addPress.onPressIn}
            onPressOut={addPress.onPressOut}
            style={styles.addChip}
          >
            <Ionicons name="add" size={17} color={colors.accent} />
          </Pressable>
        </Animated.View>
      </ScrollView>

      {editor ? (
        <ChannelEditorSheet
          key={editor.mode === 'edit' ? `edit:${editor.channel.id}` : 'create'}
          visible
          mode={editor.mode}
          channel={editor.mode === 'edit' ? editor.channel : null}
          initialName={editor.mode === 'edit' ? editor.channel.name : ''}
          initialPluginId={null}
          onClose={() => setEditor(null)}
          onSubmit={async ({ name, icon, purpose, pluginId, ownerAgentId, onlyBoundPluginTools }) => {
            if (editor.mode === 'edit') {
              await updateChannel(editor.channel.id, {
                name,
                icon,
                purpose,
                pluginId,
                ownerAgentId,
                onlyBoundPluginTools,
              });
              return;
            }

            const created = await createChannel({ name, icon, purpose, pluginId, ownerAgentId, onlyBoundPluginTools });
            haptic('success');
            router.navigate(channelHref(created.id));
          }}
        />
      ) : null}

      <ChannelActionsSheet
        channel={actionsChannel}
        pluginName={
          actionsChannel?.pluginId
            ? pluginsById.get(actionsChannel.pluginId)?.name ?? actionsChannel.pluginId
            : null
        }
        pluginIcon={
          actionsChannel?.pluginId
            ? pluginsById.get(actionsChannel.pluginId)?.icon ?? null
            : null
        }
        canMoveUp={actionsIndex > 0}
        canMoveDown={actionsIndex >= 0 && actionsIndex < channels.length - 1}
        onClose={() => setActionsChannelId(null)}
        onEdit={() => {
          if (!actionsChannel) return;
          const channel = actionsChannel;
          setActionsChannelId(null);
          setEditor({ mode: 'edit', channel });
        }}
        onToggleMute={() => {
          if (!actionsChannel) return;
          const channel = actionsChannel;
          setActionsChannelId(null);
          void setChannelMuted(channel.id, !channel.muted).catch((muteError) =>
            report(channel.muted ? 'Unmute' : 'Mute', muteError)
          );
        }}
        onChangePlugin={() => {
          if (!actionsChannel) return;
          const channel = actionsChannel;
          setActionsChannelId(null);
          setPluginChannelId(channel.id);
        }}
        onMoveUp={() => {
          if (!actionsChannel || actionsIndex <= 0) return;
          setActionsChannelId(null);
          reorder(actionsChannel.id, actionsIndex - 1);
        }}
        onMoveDown={() => {
          if (!actionsChannel || actionsIndex < 0) return;
          setActionsChannelId(null);
          reorder(actionsChannel.id, actionsIndex + 1);
        }}
        onArchive={() => {
          if (!actionsChannel) return;
          confirmArchive(actionsChannel);
        }}
      />

      {pluginChannel ? (
        <ChannelPluginSheet
          key={pluginChannel.id}
          visible
          channelName={pluginChannel.name}
          currentPluginId={pluginChannel.pluginId}
          onClose={() => setPluginChannelId(null)}
          onSelect={async (pluginId) => {
            await setChannelPlugin(pluginChannel.id, pluginId);
          }}
        />
      ) : null}
    </Animated.View>
  );
}

const makeStyles = ({ colors }: AppTheme) =>
  StyleSheet.create({
    root: {
      marginTop: spacing.xs,
    },
    row: {
      alignItems: 'center',
      gap: spacing.xs,
      paddingRight: spacing.xs,
      paddingBottom: 2,
    },
    chip: {
      minHeight: layout.iconButton,
      maxWidth: 180,
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6,
      borderRadius: radius.pill,
      backgroundColor: colors.surfaceAlt,
      paddingHorizontal: spacing.sm,
    },
    chipActive: {
      backgroundColor: colors.accentSoft,
    },
    chipLabel: {
      maxWidth: 116,
      color: colors.textMuted,
      fontFamily: fonts.medium,
      fontSize: 13,
      lineHeight: 18,
    },
    chipLabelActive: {
      color: colors.accent,
    },
    unreadDot: {
      width: 6,
      height: 6,
      borderRadius: 3,
      backgroundColor: colors.accent,
      marginLeft: 1,
    },
    addChip: {
      width: layout.iconButton,
      height: layout.iconButton,
      alignItems: 'center',
      justifyContent: 'center',
      borderRadius: radius.pill,
      borderWidth: StyleSheet.hairlineWidth,
      borderColor: colors.border,
      backgroundColor: colors.surface,
    },
  });
