import Ionicons from '@expo/vector-icons/Ionicons';
import { Modal, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import type { Scope } from '@/engine/channels';
import type { ScopeOption } from '@/features/navigation';
import { AppText } from '@/shared/ui/AppText';
import { useAppTheme, useStyles, type AppTheme } from '@/shared/theme/context';
import { radius, spacing } from '@/shared/theme/theme';

type ScopeSheetProps = {
  visible: boolean;
  onClose: () => void;
  options: readonly ScopeOption[];
  scope: Scope;
  notice?: string | null;
  onSelect: (scope: Scope) => void;
};

function optionScope(option: ScopeOption): Scope {
  if (option.kind === 'set') {
    return { kind: 'set', setId: option.id };
  }

  if (option.kind === 'channel') {
    return { kind: 'channel', channelId: option.id };
  }

  return { kind: 'everything' };
}

function isSelected(scope: Scope, option: ScopeOption): boolean {
  if (option.kind === 'everything') {
    return scope.kind === 'everything';
  }

  if (option.kind === 'set') {
    return scope.kind === 'set' && scope.setId === option.id;
  }

  return scope.kind === 'channel' && scope.channelId === option.id;
}

function optionIcon(option: ScopeOption): keyof typeof Ionicons.glyphMap {
  if (option.kind === 'set') {
    return 'albums-outline';
  }

  if (option.kind === 'channel') {
    return 'chatbubbles-outline';
  }

  return 'globe-outline';
}

function optionDetail(option: ScopeOption): string {
  if (option.kind === 'set') {
    return 'Set';
  }

  if (option.kind === 'channel') {
    return 'Channel';
  }

  return 'All sets and channels';
}

function ScopeRow({
  option,
  selected,
  onPress,
}: {
  option: ScopeOption;
  selected: boolean;
  onPress: () => void;
}) {
  const { colors } = useAppTheme();
  const styles = useStyles(makeStyles);
  const label = option.kind === 'channel' ? `# ${option.label}` : option.label;

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${label}, ${optionDetail(option).toLowerCase()}`}
      accessibilityState={{ selected }}
      onPress={onPress}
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
        <AppText numberOfLines={1} variant="bodySmall" style={styles.rowLabel}>
          {label}
        </AppText>
        <AppText numberOfLines={1} tone="faint" variant="caption">
          {optionDetail(option)}
        </AppText>
      </View>
      {selected ? (
        <Ionicons name="checkmark" size={18} color={colors.accent} />
      ) : null}
    </Pressable>
  );
}

function Section({
  title,
  options,
  scope,
  onSelect,
}: {
  title: string;
  options: readonly ScopeOption[];
  scope: Scope;
  onSelect: (scope: Scope) => void;
}) {
  const styles = useStyles(makeStyles);

  if (options.length === 0) {
    return null;
  }

  return (
    <View style={styles.section}>
      <AppText accessibilityRole="header" tone="faint" variant="overline">
        {title}
      </AppText>
      {options.map((option) => (
        <ScopeRow
          key={`${option.kind}:${option.id}`}
          option={option}
          selected={isSelected(scope, option)}
          onPress={() => onSelect(optionScope(option))}
        />
      ))}
    </View>
  );
}

/**
 * Bottom sheet for the app-wide Sets/Scope choice. Options are grouped in the
 * order the provider builds them: Everything, sets, then channels. Selecting
 * one closes the sheet through the caller's `onSelect`.
 */
export function ScopeSheet({
  visible,
  onClose,
  options,
  scope,
  notice = null,
  onSelect,
}: ScopeSheetProps) {
  const { colors } = useAppTheme();
  const styles = useStyles(makeStyles);
  const insets = useSafeAreaInsets();

  const everything = options.filter((option) => option.kind === 'everything');
  const sets = options.filter((option) => option.kind === 'set');
  const channels = options.filter((option) => option.kind === 'channel');

  return (
    <Modal
      animationType="slide"
      onRequestClose={onClose}
      transparent
      visible={visible}
      accessibilityViewIsModal
    >
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Dismiss scope picker"
        onPress={onClose}
        style={styles.backdrop}
      >
        <Pressable
          accessibilityRole="menu"
          onPress={() => undefined}
          style={[styles.sheet, { paddingBottom: Math.max(insets.bottom, spacing.md) }]}
        >
          <View style={styles.handle} />

          <View style={styles.header}>
            <View style={styles.headerText}>
              <AppText accessibilityRole="header" variant="section">
                Scope
              </AppText>
              <AppText tone="muted" variant="caption">
                Choose what Tasks, Make and Chats show.
              </AppText>
            </View>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Close scope picker"
              hitSlop={8}
              onPress={onClose}
              style={({ pressed }) => [styles.close, pressed && styles.pressed]}
            >
              <Ionicons name="close" size={20} color={colors.textMuted} />
            </Pressable>
          </View>

          {notice ? (
            <View accessibilityLiveRegion="polite" style={styles.notice}>
              <Ionicons
                name="information-circle-outline"
                size={16}
                color={colors.warning}
              />
              <AppText tone="muted" variant="caption" style={styles.noticeText}>
                {notice}
              </AppText>
            </View>
          ) : null}

          <ScrollView
            contentContainerStyle={styles.list}
            showsVerticalScrollIndicator={false}
          >
            <Section title="Everything" options={everything} scope={scope} onSelect={onSelect} />
            <Section title="Sets" options={sets} scope={scope} onSelect={onSelect} />
            <Section title="Channels" options={channels} scope={scope} onSelect={onSelect} />
            {sets.length === 0 && channels.length === 0 ? (
              <AppText tone="faint" variant="caption" style={styles.empty}>
                No sets or channels yet. They appear here once you create them.
              </AppText>
            ) : null}
          </ScrollView>
        </Pressable>
      </Pressable>
    </Modal>
  );
}

const makeStyles = ({ colors }: AppTheme) =>
  StyleSheet.create({
    backdrop: {
      flex: 1,
      justifyContent: 'flex-end',
      backgroundColor: 'rgba(0, 0, 0, 0.4)',
    },
    sheet: {
      maxHeight: '78%',
      gap: spacing.sm,
      borderTopLeftRadius: radius.lg,
      borderTopRightRadius: radius.lg,
      borderTopWidth: StyleSheet.hairlineWidth,
      borderColor: colors.border,
      backgroundColor: colors.backgroundElevated,
      paddingTop: spacing.sm,
      paddingHorizontal: spacing.md,
    },
    handle: {
      width: 36,
      height: 4,
      alignSelf: 'center',
      borderRadius: radius.pill,
      backgroundColor: colors.border,
      marginBottom: spacing.xs,
    },
    header: {
      flexDirection: 'row',
      alignItems: 'flex-start',
      justifyContent: 'space-between',
      gap: spacing.sm,
    },
    headerText: {
      flex: 1,
      gap: 2,
    },
    close: {
      width: 44,
      height: 44,
      alignItems: 'center',
      justifyContent: 'center',
      borderRadius: radius.pill,
    },
    notice: {
      flexDirection: 'row',
      alignItems: 'flex-start',
      gap: spacing.xs,
      borderRadius: radius.sm,
      backgroundColor: colors.warningSoft,
      paddingHorizontal: spacing.sm,
      paddingVertical: spacing.xs,
    },
    noticeText: {
      flex: 1,
    },
    list: {
      gap: spacing.md,
      paddingBottom: spacing.md,
    },
    section: {
      gap: 2,
    },
    row: {
      minHeight: 48,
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
      fontWeight: '600',
    },
    empty: {
      paddingHorizontal: spacing.sm,
    },
    pressed: {
      opacity: 0.7,
    },
  });
