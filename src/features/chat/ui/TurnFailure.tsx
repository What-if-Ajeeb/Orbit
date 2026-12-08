import { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { useStyles, type AppTheme } from '@/shared/theme/context';
import type { ChatTurnFailure } from '@/engine/chat/chat-turn';
import { layout, radius, spacing } from '@/shared/theme/theme';

type TurnFailureProps = {
  failure: ChatTurnFailure;
  onRetry: () => void;
  onDismiss?: () => void;
};

export function TurnFailure({ failure, onRetry, onDismiss }: TurnFailureProps) {
  const styles = useStyles(makeStyles);
  const [detailsOpen, setDetailsOpen] = useState(false);

  return (
    <View
      accessibilityLiveRegion="polite"
      accessibilityRole="alert"
      style={styles.container}
    >
      <View style={styles.copy}>
        <Text style={styles.message}>{failure.message}</Text>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Retry failed message"
          onPress={onRetry}
          style={({ pressed }) => [styles.retry, pressed && styles.pressed]}
        >
          <Text style={styles.retryText}>Retry</Text>
        </Pressable>
      </View>

      {failure.details ? (
        <View style={styles.detailsSection}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={detailsOpen ? 'Hide error details' : 'Show error details'}
            accessibilityState={{ expanded: detailsOpen }}
            onPress={() => setDetailsOpen((open) => !open)}
            style={({ pressed }) => [styles.detailsToggle, pressed && styles.pressed]}
          >
            <Text style={styles.detailsToggleText}>{detailsOpen ? 'Hide details' : 'Details'}</Text>
          </Pressable>
          {detailsOpen ? <Text style={styles.details}>{failure.details}</Text> : null}
        </View>
      ) : null}

      {onDismiss ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Dismiss error"
          hitSlop={8}
          onPress={onDismiss}
          style={styles.dismiss}
        >
          <Text style={styles.dismissText}>×</Text>
        </Pressable>
      ) : null}
    </View>
  );
}

const makeStyles = ({ colors }: AppTheme) =>
  StyleSheet.create({
    container: {
      alignSelf: 'stretch',
      backgroundColor: colors.dangerSoft,
      borderColor: colors.danger,
      borderRadius: radius.md,
      borderWidth: 1,
      flexDirection: 'row',
      gap: spacing.sm,
      marginTop: spacing.sm,
      padding: spacing.sm,
    },
    copy: {
      flex: 1,
      gap: spacing.sm,
    },
    message: {
      color: colors.text,
      fontSize: 14,
      lineHeight: 20,
    },
    retry: {
      alignItems: 'center',
      alignSelf: 'flex-start',
      backgroundColor: colors.danger,
      borderRadius: radius.pill,
      justifyContent: 'center',
      minHeight: layout.touchTarget,
      paddingHorizontal: spacing.md,
    },
    retryText: {
      color: colors.inverse,
      fontSize: 14,
      fontWeight: '600',
    },
    detailsSection: {
      gap: spacing.xs,
      maxWidth: 140,
    },
    detailsToggle: {
      alignItems: 'center',
      justifyContent: 'center',
      minHeight: layout.touchTarget,
      paddingHorizontal: spacing.xs,
    },
    detailsToggleText: {
      color: colors.textMuted,
      fontSize: 12,
      textDecorationLine: 'underline',
    },
    details: {
      color: colors.textMuted,
      fontSize: 11,
      lineHeight: 16,
    },
    dismiss: {
      alignItems: 'center',
      justifyContent: 'center',
      minHeight: layout.touchTarget,
      minWidth: layout.touchTarget,
    },
    dismissText: {
      color: colors.textMuted,
      fontSize: 20,
      lineHeight: 20,
    },
    pressed: {
      opacity: 0.7,
    },
  });
