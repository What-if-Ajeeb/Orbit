import Ionicons from '@expo/vector-icons/Ionicons';
import { useRouter, type Href } from 'expo-router';
import { useState } from 'react';
import { Animated, Pressable, ScrollView, StyleSheet, Text } from 'react-native';

import { ChannelEditorSheet } from '@/components/channels/ChannelEditorSheet';
import { useChannels } from '@/context/channels';
import { useAppTheme, useStyles, type AppTheme } from '@/context/theme';
import { useEntrance, usePressScale, usePulse } from '@/hooks/useMotion';
import type { Channel } from '@/lib/channels';
import { haptic } from '@/lib/haptics';
import { radius, spacing } from '@/theme';

type ChatChannelsBarProps = {
  /** The channel currently open, or null for the main continuous thread. */
  activeChannelId?: string | null;
};

function channelHref(channelId: string): Href {
  return `/channels/${encodeURIComponent(channelId)}` as Href;
}

function ChannelChip({
  channel,
  active,
  onPress,
}: {
  channel: Channel;
  active: boolean;
  onPress: () => void;
}) {
  const styles = useStyles(makeStyles);
  const press = usePressScale(0.96);
  const unread = channel.unread && !channel.muted;
  const unreadPulse = usePulse(unread, 0.45, 1, 1200);

  return (
    <Animated.View style={press.animatedStyle}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`${channel.name} channel${unread ? ', unread' : ''}`}
        accessibilityState={{ selected: active }}
        hitSlop={4}
        onPress={onPress}
        onPressIn={press.onPressIn}
        onPressOut={press.onPressOut}
        style={[styles.chip, active && styles.chipActive]}
      >
        <Text style={[styles.hash, active && styles.hashActive]}>#</Text>
        <Text numberOfLines={1} style={[styles.chipLabel, active && styles.chipLabelActive]}>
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
 * fork what Orbit remembers. Nothing is shared with other users.
 */
export function ChatChannelsBar({ activeChannelId = null }: ChatChannelsBarProps) {
  const { colors } = useAppTheme();
  const styles = useStyles(makeStyles);
  const router = useRouter();
  const { channels, createChannel } = useChannels();
  const [creating, setCreating] = useState(false);
  const entrance = useEntrance({ offsetY: -4, duration: 200 });
  const mainPress = usePressScale(0.96);
  const addPress = usePressScale(0.92);

  function openChannel(channelId: string) {
    haptic('selection');
    router.navigate(channelHref(channelId));
  }

  return (
    <Animated.View style={[styles.root, entrance]}>
      <ScrollView
        horizontal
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
            active={channel.id === activeChannelId}
            onPress={() => openChannel(channel.id)}
          />
        ))}

        <Animated.View style={addPress.animatedStyle}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="New channel"
            hitSlop={4}
            onPress={() => setCreating(true)}
            onPressIn={addPress.onPressIn}
            onPressOut={addPress.onPressOut}
            style={styles.addChip}
          >
            <Ionicons name="add" size={17} color={colors.accent} />
          </Pressable>
        </Animated.View>
      </ScrollView>

      {creating ? (
        <ChannelEditorSheet
          visible
          mode="create"
          initialName=""
          initialPluginId={null}
          onClose={() => setCreating(false)}
          onSubmit={async ({ name, icon, purpose, pluginId }) => {
            const created = await createChannel({ name, icon, purpose, pluginId });
            setCreating(false);
            haptic('success');
            router.navigate(channelHref(created.id));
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
      paddingBottom: 2,
    },
    chip: {
      minHeight: 40,
      maxWidth: 190,
      flexDirection: 'row',
      alignItems: 'center',
      gap: 5,
      borderRadius: radius.pill,
      borderWidth: StyleSheet.hairlineWidth,
      borderColor: colors.border,
      backgroundColor: colors.surfaceAlt,
      paddingHorizontal: spacing.sm,
    },
    chipActive: {
      borderColor: colors.accent,
      backgroundColor: colors.accentSoft,
    },
    chipLabel: {
      color: colors.textMuted,
      fontSize: 13,
      fontWeight: '600',
    },
    chipLabelActive: {
      color: colors.accent,
    },
    hash: {
      color: colors.textFaint,
      fontSize: 14,
      fontWeight: '700',
    },
    hashActive: {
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
      width: 40,
      height: 40,
      alignItems: 'center',
      justifyContent: 'center',
      borderRadius: radius.pill,
      borderWidth: StyleSheet.hairlineWidth,
      borderColor: colors.border,
      backgroundColor: colors.surface,
    },
    pressed: {
      opacity: 0.72,
    },
  });
