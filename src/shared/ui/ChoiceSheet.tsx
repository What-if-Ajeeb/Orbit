import Ionicons from '@expo/vector-icons/Ionicons';
import { Modal, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useAppTheme, useStyles, type AppTheme } from '@/shared/theme/context';
import { useReducedMotion } from '@/shared/hooks/useReducedMotion';
import { layout, radius, spacing, typography } from '@/shared/theme/theme';

export type ChoiceSheetOption = {
  id: string;
  label: string;
  detail?: string;
  icon?: keyof typeof Ionicons.glyphMap;
  /** Spoken label; defaults to the visible label. */
  accessibilityLabel?: string;
  selected?: boolean;
  disabled?: boolean;
  danger?: boolean;
};

type ChoiceSheetProps = {
  visible: boolean;
  title: string;
  message?: string;
  options: readonly ChoiceSheetOption[];
  onSelect: (id: string) => void;
  onClose: () => void;
  dismissLabel?: string;
  testID?: string;
};

/**
 * Generic bottom sheet with one-tap choices. Kept in shared UI so navigation,
 * settings and channel menus can all ask a "which one?" question with the same
 * accessible row behavior instead of copying a modal each time.
 */
export function ChoiceSheet({
  visible,
  title,
  message,
  options,
  onSelect,
  onClose,
  dismissLabel = 'Dismiss choices',
  testID,
}: ChoiceSheetProps) {
  const { colors } = useAppTheme();
  const styles = useStyles(makeStyles);
  const insets = useSafeAreaInsets();
  const reducedMotion = useReducedMotion();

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
        accessibilityLabel={dismissLabel}
        onPress={onClose}
        style={styles.backdrop}
      >
        <Pressable
          accessibilityRole="menu"
          onPress={() => undefined}
          style={[styles.sheet, { paddingBottom: Math.max(insets.bottom, spacing.md) }]}
          testID={testID}
        >
          <View style={styles.grabber} />

          <View style={styles.header}>
            <View style={styles.headerText}>
              <Text accessibilityRole="header" numberOfLines={2} style={styles.title}>
                {title}
              </Text>
              {message ? (
                <Text numberOfLines={2} style={styles.message}>
                  {message}
                </Text>
              ) : null}
            </View>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={dismissLabel}
              hitSlop={8}
              onPress={onClose}
              style={({ pressed }) => [styles.close, pressed && styles.pressed]}
            >
              <Ionicons name="close" size={20} color={colors.textMuted} />
            </Pressable>
          </View>

          <ScrollView
            contentContainerStyle={styles.list}
            showsVerticalScrollIndicator={false}
          >
            {options.map((option) => {
              const tint = option.danger ? colors.danger : colors.text;

              return (
                <Pressable
                  key={option.id}
                  accessibilityRole="button"
                  accessibilityLabel={option.accessibilityLabel ?? option.label}
                  accessibilityState={{
                    selected: option.selected ?? false,
                    disabled: option.disabled ?? false,
                  }}
                  android_ripple={{ color: colors.accentSoft }}
                  disabled={option.disabled}
                  onPress={() => onSelect(option.id)}
                  style={({ pressed }) => [
                    styles.row,
                    option.selected && styles.rowSelected,
                    option.disabled && styles.rowDisabled,
                    pressed && styles.pressed,
                  ]}
                >
                  {option.icon ? (
                    <Ionicons name={option.icon} size={19} color={tint} />
                  ) : null}
                  <View style={styles.rowText}>
                    <Text numberOfLines={1} style={[styles.rowLabel, { color: tint }]}>
                      {option.label}
                    </Text>
                    {option.detail ? (
                      <Text numberOfLines={1} style={styles.rowDetail}>
                        {option.detail}
                      </Text>
                    ) : null}
                  </View>
                  {option.selected ? (
                    <Ionicons name="checkmark" size={18} color={colors.accent} />
                  ) : null}
                </Pressable>
              );
            })}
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
      gap: 2,
      paddingBottom: spacing.md,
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
    rowDisabled: {
      opacity: 0.45,
    },
    rowText: {
      flex: 1,
      gap: 1,
    },
    rowLabel: {
      ...typography.body,
    },
    rowDetail: {
      color: colors.textMuted,
      ...typography.caption,
    },
    pressed: {
      opacity: 0.72,
    },
  });
