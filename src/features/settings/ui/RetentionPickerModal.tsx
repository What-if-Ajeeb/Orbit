import { Check } from 'lucide-react-native';
import { Modal, Pressable, StyleSheet } from 'react-native';

import { AppText } from '@/shared/ui/AppText';
import { useAppTheme, useStyles, type AppTheme } from '@/shared/theme/context';
import { radius, spacing, typography } from '@/shared/theme/theme';

import {
  EVENT_RETENTION_OPTIONS,
  eventRetentionLabel,
  type EventRetentionDays,
} from '@/platform/database/retention';

type Props = {
  visible: boolean;
  current: EventRetentionDays;
  busy: boolean;
  onClose: () => void;
  onSelect: (days: EventRetentionDays) => void;
};

/** Bottom sheet that lets the user choose automatic activity retention. */
export function RetentionPickerModal({
  visible,
  current,
  busy,
  onClose,
  onSelect,
}: Props) {
  const { colors } = useAppTheme();
  const styles = useStyles(makeStyles);

  return (
    <Modal
      animationType="slide"
      transparent
      visible={visible}
      onRequestClose={onClose}
    >
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Close retention options"
        onPress={onClose}
        style={styles.backdrop}
      >
        <Pressable style={styles.card} onPress={() => undefined}>
          <AppText accessibilityRole="header" style={styles.title}>
            Activity retention
          </AppText>
          <AppText style={styles.description}>
            Old agent and tool events are removed automatically at startup. Chats, tasks and reminders are never auto-deleted.
          </AppText>

          {EVENT_RETENTION_OPTIONS.map((days) => {
            const selected = days === current;

            return (
              <Pressable
                key={days}
                accessibilityRole="button"
                accessibilityLabel={`Keep activity for ${eventRetentionLabel(days)}`}
                accessibilityState={{ selected, disabled: busy }}
                disabled={busy}
                onPress={() => onSelect(days)}
                android_ripple={{ color: colors.accentSoft }}
                style={[styles.row, selected && styles.rowSelected]}
              >
                <AppText style={styles.rowTitle}>
                  {eventRetentionLabel(days)}
                </AppText>
                {selected ? (
                  <Check size={18} color={colors.accent} strokeWidth={2.5} />
                ) : null}
              </Pressable>
            );
          })}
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
      backgroundColor: 'rgba(0,0,0,0.55)',
    },
    card: {
      gap: spacing.sm,
      backgroundColor: colors.background,
      borderTopLeftRadius: radius.lg,
      borderTopRightRadius: radius.lg,
      paddingHorizontal: spacing.lg,
      paddingTop: spacing.lg,
      paddingBottom: spacing.xl,
    },
    title: {
      color: colors.text,
      ...typography.title,
    },
    description: {
      color: colors.textMuted,
      ...typography.bodySmall,
      marginBottom: spacing.xs,
    },
    row: {
      minHeight: 52,
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      borderRadius: radius.md,
      paddingHorizontal: spacing.md,
    },
    rowSelected: {
      backgroundColor: colors.accentSoft,
    },
    rowTitle: {
      color: colors.text,
      ...typography.body,
    },
  });
