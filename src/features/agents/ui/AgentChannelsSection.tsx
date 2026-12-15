import Ionicons from '@expo/vector-icons/Ionicons';
import { useRouter, type Href } from 'expo-router';
import { useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { AppText } from '@/shared/ui/AppText';

import { useChannelDigests , useChannels } from '@/features/channels';
import { useAppTheme, useStyles, type AppTheme } from '@/shared/theme/context';
import { layout, radius, spacing, typography } from '@/shared/theme/theme';

/**
 * Collapsible "N channels" section for an agent's chat header. Collapsed by
 * default with a count; expanding lists the channels this agent owns with
 * their one-line digests. The chat underneath stays fully usable.
 */
export function AgentChannelsSection({ agentId }: { agentId: string }) {
  const { colors } = useAppTheme();
  const styles = useStyles(makeStyles);
  const router = useRouter();
  const { channels } = useChannels();
  const [expanded, setExpanded] = useState(false);

  const owned = channels.filter((channel) =>
    agentId === 'master'
      ? channel.ownerAgentId === null
      : channel.ownerAgentId === agentId
  );
  const digests = useChannelDigests(owned);
  const label = `${owned.length} channel${owned.length === 1 ? '' : 's'}`;

  return (
    <View style={styles.container}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={expanded ? `Hide ${label}` : `Show ${label}`}
        accessibilityState={{ expanded }}
        hitSlop={6}
        onPress={() => setExpanded((value) => !value)}
        style={({ pressed }) => [styles.headerRow, pressed && styles.pressed]}
      >
        <Ionicons name="albums-outline" size={17} color={colors.accent} />
        <AppText style={styles.headerLabel}>{label}</AppText>
        <Ionicons
          name={expanded ? 'chevron-up' : 'chevron-down'}
          size={15}
          color={colors.textMuted}
        />
      </Pressable>

      {expanded ? (
        owned.length === 0 ? (
          <AppText style={styles.empty}>No channels are owned by this agent yet.</AppText>
        ) : (
          <View style={styles.list}>
            {owned.map((channel) => (
              <Pressable
                key={channel.id}
                accessibilityRole="button"
                accessibilityLabel={`Open #${channel.name}`}
                hitSlop={4}
                onPress={() =>
                  router.push(`/channels/${encodeURIComponent(channel.id)}` as Href)
                }
                style={({ pressed }) => [styles.row, pressed && styles.pressed]}
              >
                <View style={styles.rowText}>
                  <AppText numberOfLines={1} style={styles.rowName}>
                    {`#${channel.name}`}
                  </AppText>
                  {digests[channel.id] ? (
                    <AppText numberOfLines={1} style={styles.rowDigest}>
                      {digests[channel.id]}
                    </AppText>
                  ) : null}
                </View>
                <Ionicons name="chevron-forward" size={15} color={colors.textFaint} />
              </Pressable>
            ))}
          </View>
        )
      ) : null}
    </View>
  );
}

const makeStyles = ({ colors }: AppTheme) =>
  StyleSheet.create({
    container: {
      borderRadius: radius.md,
      backgroundColor: colors.surfaceAlt,
      borderWidth: StyleSheet.hairlineWidth,
      borderColor: colors.border,
      paddingHorizontal: spacing.sm,
    },
    headerRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.sm,
      minHeight: layout.touchTarget,
    },
    headerLabel: {
      flex: 1,
      color: colors.text,
      ...typography.bodySmall,
      fontWeight: '600',
    },
    empty: {
      color: colors.textMuted,
      ...typography.caption,
      paddingVertical: spacing.sm,
    },
    list: {
      paddingBottom: spacing.xs,
    },
    row: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.sm,
      minHeight: layout.touchTarget,
      paddingHorizontal: spacing.xs,
    },
    rowText: {
      flex: 1,
      minWidth: 0,
      gap: 1,
    },
    rowName: {
      color: colors.text,
      ...typography.body,
      fontWeight: '600',
    },
    rowDigest: {
      color: colors.textMuted,
      ...typography.caption,
    },
    pressed: {
      opacity: 0.72,
    },
  });
