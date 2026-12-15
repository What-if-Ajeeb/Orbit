import Ionicons from '@expo/vector-icons/Ionicons';
import { Modal, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { AppText } from '@/shared/ui/AppText';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import type { Scope } from '@/engine/channels';
import { useAppTheme, useStyles, type AppTheme } from '@/shared/theme/context';
import { useReducedMotion } from '@/shared/hooks/useReducedMotion';
import { layout, radius, spacing, typography } from '@/shared/theme/theme';

import type { FooterQuickSwitchOption } from './footer-navigation';

type FooterQuickSwitcherSheetProps = {
  visible: boolean;
  options: readonly FooterQuickSwitchOption[];
  scope: Scope;
  onClose: () => void;
  onSelect: (option: FooterQuickSwitchOption) => void;
  /** Long-press a channel row to pin it to the footer. */
  onPinChannel?: (channelId: string, channelName: string) => void;
};

function optionIcon(option: FooterQuickSwitchOption): keyof typeof Ionicons.glyphMap {
  if (option.kind === 'set') {
    return 'albums-outline';
  }

  if (option.kind === 'channel') {
    return 'chatbubbles-outline';
  }

  return 'globe-outline';
}

function optionDetail(option: FooterQuickSwitchOption): string {
  if (option.kind === 'set') {
    return 'Set';
  }

  if (option.kind === 'channel') {
    return 'Channel';
  }

  return 'All sets and channels';
}

function isSelected(scope: Scope, option: FooterQuickSwitchOption): boolean {
  if (option.kind === 'everything') {
    return scope.kind === 'everything';
  }

  if (option.kind === 'set') {
    return scope.kind === 'set' && scope.setId === option.id;
  }

  return scope.kind === 'channel' && scope.channelId === option.id;
}

/**
 * Long-press menu on the Chat slot: jump the app-wide scope to Everything, one
 * of the last five channels, or a set without opening the sidebar.
 */
export function FooterQuickSwitcherSheet({
  visible,
  options,
  scope,
  onClose,
  onSelect,
  onPinChannel,
}: FooterQuickSwitcherSheetProps) {
  const { colors } = useAppTheme();
  const styles = useStyles(makeStyles);
  const insets = useSafeAreaInsets();
  const reducedMotion = useReducedMotion();

  const everything = options.filter((option) => option.kind === 'everything');
  const channels = options.filter((option) => option.kind === 'channel');
  const sets = options.filter((option) => option.kind === 'set');

  const renderRow = (option: FooterQuickSwitchOption) => {
    const selected = isSelected(scope, option);
    const canPin = option.kind === 'channel' && onPinChannel;

    return (
      <Pressable
        key={`${option.kind}:${option.id}`}
        accessibilityRole="button"
        accessibilityLabel={`${option.label}, ${optionDetail(option).toLowerCase()}`}
        accessibilityHint={canPin ? 'Long press to pin to the footer' : undefined}
        accessibilityState={{ selected }}
        delayLongPress={350}
        onLongPress={
          canPin ? () => onPinChannel?.(option.id, option.label) : undefined
        }
        onPress={() => onSelect(option)}
        style={({ pressed }) => [
          styles.row,
          selected && styles.rowSelected,
          pressed && styles.pressed,
        ]}
      >
        <Ionicons
          name={optionIcon(option)}
          size={18}
          color={selected ? colors.accent : colors.textMuted}
        />
        <View style={styles.rowText}>
          <AppText numberOfLines={1} style={styles.rowLabel}>
            {option.kind === 'channel' ? `# ${option.label}` : option.label}
          </AppText>
          <AppText numberOfLines={1} style={styles.rowDetail}>
            {optionDetail(option)}
          </AppText>
        </View>
        {selected ? (
          <Ionicons name="checkmark" size={18} color={colors.accent} />
        ) : canPin ? (
          <Ionicons name="pin-outline" size={16} color={colors.textFaint} />
        ) : null}
      </Pressable>
    );
  };

  const section = (title: string, entries: readonly FooterQuickSwitchOption[]) =>
    entries.length > 0 ? (
      <View style={styles.section}>
        <AppText accessibilityRole="header" style={styles.sectionLabel}>
          {title}
        </AppText>
        {entries.map(renderRow)}
      </View>
    ) : null;

  return (
    <Modal
      animationType={reducedMotion ? 'none' : 'slide'}
      onRequestClose={onClose}
      transparent
      visible={visible}
      accessibilityViewIsModal
    >
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Dismiss quick switcher"
        onPress={onClose}
        style={styles.backdrop}
      >
        <Pressable
          accessibilityRole="menu"
          onPress={() => undefined}
          style={[styles.sheet, { paddingBottom: Math.max(insets.bottom, spacing.md) }]}
          testID="footer-quick-switcher"
        >
          <View style={styles.grabber} />

          <View style={styles.header}>
            <View style={styles.headerText}>
              <AppText accessibilityRole="header" style={styles.title}>
                Quick switch
              </AppText>
              <AppText style={styles.message}>
                Choose what Tasks, Make and Chats show.
              </AppText>
            </View>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Close quick switcher"
              hitSlop={8}
              onPress={onClose}
              style={({ pressed }) => [styles.close, pressed && styles.pressed]}
            >
              <Ionicons name="close" size={20} color={colors.textMuted} />
            </Pressable>
          </View>

          <ScrollView contentContainerStyle={styles.list} showsVerticalScrollIndicator={false}>
            {section('Everything', everything)}
            {section('Recent channels', channels)}
            {section('Sets', sets)}
            {options.length === 0 ? (
              <AppText style={styles.empty}>
                No sets or channels yet. They appear here once you create them.
              </AppText>
            ) : null}
          </ScrollView>
        </Pressable>
      </Pressable>
    </Modal>
  );
}

const makeStyles = ({ colors, glass }: AppTheme) =>
  StyleSheet.create({
    backdrop: {
      flex: 1,
      justifyContent: 'flex-end',
      backgroundColor: 'rgba(0, 0, 0, 0.45)',
    },
    sheet: {
      maxHeight: '78%',
      gap: spacing.sm,
      borderTopLeftRadius: radius.lg,
      borderTopRightRadius: radius.lg,
      borderTopWidth: StyleSheet.hairlineWidth,
      borderColor: glass.border,
      backgroundColor: colors.backgroundElevated,
      paddingTop: spacing.sm,
      paddingHorizontal: spacing.md,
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
      alignItems: 'flex-start',
      gap: spacing.sm,
    },
    headerText: {
      flex: 1,
      gap: 2,
    },
    title: {
      color: colors.text,
      ...typography.section,
    },
    message: {
      color: colors.textMuted,
      ...typography.caption,
    },
    close: {
      width: layout.iconButton,
      height: layout.iconButton,
      alignItems: 'center',
      justifyContent: 'center',
      borderRadius: radius.pill,
    },
    list: {
      gap: spacing.md,
      paddingBottom: spacing.md,
    },
    section: {
      gap: 2,
    },
    sectionLabel: {
      color: colors.textFaint,
      ...typography.overline,
      paddingHorizontal: spacing.sm,
    },
    row: {
      minHeight: layout.touchTarget,
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.sm,
      borderRadius: radius.sm,
      paddingHorizontal: spacing.sm,
      paddingVertical: spacing.xs,
    },
    rowSelected: {
      backgroundColor: colors.accentSoft,
    },
    rowText: {
      flex: 1,
      gap: 1,
    },
    rowLabel: {
      color: colors.text,
      ...typography.bodySmall,
      fontWeight: '600',
    },
    rowDetail: {
      color: colors.textFaint,
      ...typography.caption,
    },
    empty: {
      color: colors.textFaint,
      ...typography.caption,
      paddingHorizontal: spacing.sm,
    },
    pressed: {
      opacity: 0.7,
    },
  });
