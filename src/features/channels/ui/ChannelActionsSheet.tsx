import Ionicons from '@expo/vector-icons/Ionicons';
import { Modal, Pressable, StyleSheet, View } from 'react-native';
import { AppText } from '@/shared/ui/AppText';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useAppTheme, useStyles, type AppTheme } from '@/shared/theme/context';
import { useReducedMotion } from '@/shared/hooks/useReducedMotion';
import type { Channel } from '@/engine/channels/index';
import { layout, radius, spacing, typography } from '@/shared/theme/theme';

import { ChannelGlyph } from '@/features/channels/ui/ChannelGlyph';

type ChannelActionsSheetProps = {
  channel: Channel | null;
  pluginName?: string | null;
  pluginIcon?: keyof typeof Ionicons.glyphMap | null;
  canMoveUp: boolean;
  canMoveDown: boolean;
  onClose: () => void;
  onEdit: () => void;
  onToggleMute: () => void;
  onChangePlugin: () => void;
  onMoveUp: () => void;
  onMoveDown: () => void;
  onArchive: () => void;
  /** Optional: creates a channel from the same menu. */
  onNewChannel?: () => void;
};

type ActionRowProps = {
  icon: keyof typeof Ionicons.glyphMap;
  label: string;
  detail?: string;
  danger?: boolean;
  onPress: () => void;
};

function ActionRow({ icon, label, detail, danger = false, onPress }: ActionRowProps) {
  const { colors } = useAppTheme();
  const styles = useStyles(makeStyles);
  const tint = danger ? colors.danger : colors.text;

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={onPress}
      style={({ pressed }) => [styles.actionRow, pressed && styles.pressed]}
    >
      <View style={[styles.actionIcon, danger && styles.actionIconDanger]}>
        <Ionicons name={icon} size={19} color={danger ? colors.danger : colors.textMuted} />
      </View>
      <View style={styles.actionText}>
        <AppText style={[styles.actionLabel, { color: tint }]}>{label}</AppText>
        {detail ? (
          <AppText numberOfLines={1} style={styles.actionDetail}>
            {detail}
          </AppText>
        ) : null}
      </View>
    </Pressable>
  );
}

/** Long-press menu for a channel. Mirrors Slack's channel management actions. */
export function ChannelActionsSheet({
  channel,
  pluginName,
  pluginIcon = null,
  canMoveUp,
  canMoveDown,
  onClose,
  onEdit,
  onToggleMute,
  onChangePlugin,
  onMoveUp,
  onMoveDown,
  onArchive,
  onNewChannel,
}: ChannelActionsSheetProps) {
  const { colors } = useAppTheme();
  const styles = useStyles(makeStyles);
  const insets = useSafeAreaInsets();
  const reducedMotion = useReducedMotion();

  if (!channel) {
    return null;
  }

  return (
    <Modal
      visible
      transparent
      animationType={reducedMotion ? 'none' : 'fade'}
      onRequestClose={onClose}
      accessibilityViewIsModal
    >
      <View style={styles.overlay}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Close channel actions"
          onPress={onClose}
          style={StyleSheet.absoluteFill}
        />
        <View style={[styles.card, { paddingBottom: Math.max(insets.bottom, spacing.md) }]}>
          <View style={styles.grabber} />
          <View style={styles.header}>
            <View style={styles.stamp}>
              <ChannelGlyph
                icon={channel.icon ?? pluginIcon}
                size={21}
                color={colors.accent}
              />
            </View>
            <View style={styles.headerText}>
              <AppText accessibilityRole="header" numberOfLines={1} style={styles.title}>
                {channel.name}
              </AppText>
              <AppText numberOfLines={1} style={styles.subtitle}>
                {channel.purpose?.trim() ||
                  (pluginName ? `${pluginName} channel` : 'Plain channel')}
              </AppText>
            </View>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Close channel actions"
              hitSlop={8}
              onPress={onClose}
              style={({ pressed }) => [styles.close, pressed && styles.pressed]}
            >
              <Ionicons name="close" size={19} color={colors.textMuted} />
            </Pressable>
          </View>

          <ActionRow
            icon="pencil-outline"
            label="Edit channel"
            detail="Name, icon, and purpose"
            onPress={onEdit}
          />
          <ActionRow
            icon={channel.muted ? 'notifications-outline' : 'notifications-off-outline'}
            label={channel.muted ? 'Unmute channel' : 'Mute channel'}
            detail={channel.muted ? 'Show unread dots again' : 'Hide unread dots'}
            onPress={onToggleMute}
          />
          <ActionRow
            icon="extension-puzzle-outline"
            label="Change plugin"
            detail={pluginName ?? 'No plugin'}
            onPress={onChangePlugin}
          />
          {onNewChannel ? (
            <ActionRow icon="add-circle-outline" label="New channel" onPress={onNewChannel} />
          ) : null}
          {canMoveUp ? (
            <ActionRow icon="arrow-up-outline" label="Move up" onPress={onMoveUp} />
          ) : null}
          {canMoveDown ? (
            <ActionRow icon="arrow-down-outline" label="Move down" onPress={onMoveDown} />
          ) : null}
          <ActionRow
            icon="archive-outline"
            label="Archive channel"
            detail="Keeps the conversation in All chats"
            danger
            onPress={onArchive}
          />
        </View>
      </View>
    </Modal>
  );
}

const makeStyles = ({ colors }: AppTheme) =>
  StyleSheet.create({
    overlay: {
      flex: 1,
      justifyContent: 'flex-end',
      backgroundColor: 'rgba(0, 0, 0, 0.55)',
    },
    card: {
      backgroundColor: colors.background,
      borderTopLeftRadius: radius.xl,
      borderTopRightRadius: radius.xl,
      borderWidth: StyleSheet.hairlineWidth,
      borderBottomWidth: 0,
      borderColor: colors.border,
      paddingTop: spacing.xs,
      paddingHorizontal: spacing.md,
      gap: 2,
    },
    grabber: {
      alignSelf: 'center',
      width: 36,
      height: 4,
      borderRadius: 2,
      backgroundColor: colors.border,
      marginBottom: spacing.xs,
    },
    header: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.sm,
      paddingVertical: spacing.sm,
      paddingHorizontal: spacing.xs,
      marginBottom: spacing.xs,
    },
    stamp: {
      width: layout.iconButton,
      height: layout.iconButton,
      borderRadius: radius.md,
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: colors.accentSoft,
    },
    headerText: {
      flex: 1,
      gap: 1,
    },
    title: {
      color: colors.text,
      ...typography.section,
    },
    subtitle: {
      color: colors.textMuted,
      ...typography.caption,
    },
    close: {
      width: layout.iconButton,
      height: layout.iconButton,
      alignItems: 'center',
      justifyContent: 'center',
    },
    actionRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.sm + 2,
      minHeight: layout.touchTarget,
      paddingHorizontal: spacing.xs,
      borderRadius: radius.md,
    },
    actionIcon: {
      width: 36,
      height: 36,
      borderRadius: radius.sm,
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: colors.surface,
    },
    actionIconDanger: {
      backgroundColor: colors.dangerSoft,
    },
    actionText: {
      flex: 1,
      gap: 1,
    },
    actionLabel: {
      ...typography.body,
    },
    actionDetail: {
      color: colors.textFaint,
      ...typography.caption,
    },
    pressed: {
      opacity: 0.72,
    },
  });
