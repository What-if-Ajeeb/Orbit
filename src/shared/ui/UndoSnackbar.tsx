import { Pressable, StyleSheet, View } from 'react-native';

import { AppText } from './AppText';
import { useStyles, type AppTheme } from '@/shared/theme/context';
import { radius, spacing } from '@/shared/theme/theme';

type Props = {
  message: string;
  onUndo: () => void;
  /** Distance from the bottom edge, including the screen's safe area. */
  bottom: number;
  undoAccessibilityLabel?: string;
};

/** One-line confirmation with a single Undo action, shared by Home and Tasks. */
export function UndoSnackbar({
  message,
  onUndo,
  bottom,
  undoAccessibilityLabel = 'Undo',
}: Props) {
  const styles = useStyles(makeStyles);

  return (
    <View accessibilityLiveRegion="polite" style={[styles.snackbar, { bottom }]}>
      <AppText numberOfLines={1} variant="bodySmall" style={styles.message}>
        {message}
      </AppText>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={undoAccessibilityLabel}
        hitSlop={6}
        onPress={onUndo}
        style={styles.actionButton}
      >
        <AppText variant="button" tone="accent">
          Undo
        </AppText>
      </Pressable>
    </View>
  );
}

const makeStyles = ({ colors }: AppTheme) =>
  StyleSheet.create({
    snackbar: {
      position: 'absolute',
      left: spacing.md,
      right: spacing.md,
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      gap: spacing.md,
      minHeight: 48,
      paddingHorizontal: spacing.md,
      borderRadius: radius.md,
      backgroundColor: colors.surfaceAlt,
      borderWidth: StyleSheet.hairlineWidth,
      borderColor: colors.border,
    },
    message: {
      flex: 1,
      color: colors.text,
    },
    actionButton: {
      minWidth: 48,
      minHeight: 48,
      alignItems: 'center',
      justifyContent: 'center',
    },
  });
