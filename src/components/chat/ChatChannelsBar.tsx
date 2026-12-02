import Ionicons from '@expo/vector-icons/Ionicons';
import { useRouter, type Href } from 'expo-router';
import { useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import { ChannelEditorSheet } from '@/components/channels/ChannelEditorSheet';
import { useChannels } from '@/context/channels';
import { useAppTheme, useStyles, type AppTheme } from '@/context/theme';
import { radius, spacing } from '@/theme';

type ChatChannelsBarProps = {
  /** The channel currently open, or null for the main continuous thread. */
  activeChannelId?: string | null;
};

function channelHref(channelId: string): Href {
  return `/channels/${encodeURIComponent(channelId)}` as Href;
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

  return (
    <View style={styles.root}>
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={styles.row}
      >
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Main chat"
          accessibilityState={{ selected: activeChannelId === null }}
          onPress={() => router.navigate('/chat' as Href)}
          style={({ pressed }) => [
            styles.chip,
            activeChannelId === null && styles.chipActive,
            pressed && styles.pressed,
          ]}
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

        {channels.map((channel) => {
          const active = channel.id === activeChannelId;

          return (
            <Pressable
              key={channel.id}
              accessibilityRole="button"
              accessibilityLabel={`${channel.name} channel${
                channel.unread && !channel.muted ? ', unread' : ''
              }`}
              accessibilityState={{ selected: active }}
              onPress={() => router.navigate(channelHref(channel.id))}
              style={({ pressed }) => [
                styles.chip,
                active && styles.chipActive,
                pressed && styles.pressed,
              ]}
            >
              <Text style={[styles.hash, active && styles.hashActive]}>#</Text>
              <Text
                numberOfLines={1}
                style={[styles.chipLabel, active && styles.chipLabelActive]}
              >
                {channel.name}
              </Text>
              {channel.unread && !channel.muted ? (
                <View accessibilityElementsHidden style={styles.unreadDot} />
              ) : null}
            </Pressable>
          );
        })}

        <Pressable
          accessibilityRole="button"
          accessibilityLabel="New channel"
          onPress={() => setCreating(true)}
          style={({ pressed }) => [styles.addChip, pressed && styles.pressed]}
        >
          <Ionicons name="add" size={17} color={colors.accent} />
        </Pressable>
      </ScrollView>

      {creating ? (
        <ChannelEditorSheet
          visible
          mode="create"
          initialName=""
          initialPluginId={null}
          onClose={() => setCreating(false)}
          onSubmit={async ({ name, pluginId }) => {
            const created = await createChannel({ name, pluginId });
            setCreating(false);
            router.navigate(channelHref(created.id));
          }}
        />
      ) : null}
    </View>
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
      minHeight: 38,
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
      width: 38,
      height: 38,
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
