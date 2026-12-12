import Ionicons from '@expo/vector-icons/Ionicons';
import { ActivityIndicator, Pressable, StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';

import { AppText } from '@/shared/ui/AppText';
import { EmptyState } from '@/shared/ui/EmptyState';
import { RiskBadge } from '@/shared/ui/RiskBadge';
import { useAppTheme, useStyles, type AppTheme } from '@/shared/theme/context';
import { layout, radius, spacing } from '@/shared/theme/theme';

import type { DataToolkitTool } from './DataToolkitTools';

/** The lifecycle of one Data Toolkit run. */
export type DataToolkitRunState = 'idle' | 'busy' | 'success' | 'error';

type DataToolkitRunCardProps = {
  tool: DataToolkitTool;
  /** Exact effect, shown right before the action, e.g. "Reads the JSON you paste. Nothing is saved or sent." */
  effect: string;
  state?: DataToolkitRunState;
  /** The tool's short result, shown on success. */
  result?: string;
  /** Shown in the success state; defaults to "Done." */
  successMessage?: string;
  /** Shown in the error state. */
  errorMessage?: string;
  onRun: () => void;
  /** Retry handler for the error state; falls back to `onRun`. */
  onRetry?: () => void;
  /** Optional dismiss action for the idle, error and success states. */
  onClose?: () => void;
  style?: StyleProp<ViewStyle>;
};

/**
 * Result card for a Data Toolkit tool. It follows the same anatomy as the
 * approval cards: a named action, an exact-effect line, and explicit busy /
 * success / error-with-Retry states. The tools are read-only, so the badge
 * always says so and the primary action runs the tool instead of approving a
 * side effect.
 */
export function DataToolkitRunCard({
  tool,
  effect,
  state = 'idle',
  result,
  successMessage,
  errorMessage,
  onRun,
  onRetry,
  onClose,
  style,
}: DataToolkitRunCardProps) {
  const { colors } = useAppTheme();
  const styles = useStyles(makeStyles);
  const isBusy = state === 'busy';
  const isSuccess = state === 'success';
  const isError = state === 'error';
  const primaryLabel = isError ? 'Retry' : 'Run';
  const primaryAction = isError ? onRetry ?? onRun : onRun;
  const spokenState = isSuccess
    ? 'finished'
    : isBusy
      ? 'working'
      : isError
        ? 'needs attention'
        : 'ready';

  return (
    <View
      accessibilityRole="summary"
      accessibilityLabel={`${tool.name}: ${spokenState}`}
      style={[styles.card, style]}
    >
      <View style={styles.header}>
        <View style={styles.iconWrap}>
          <Ionicons name={tool.icon} size={18} color={colors.accent} />
        </View>
        <View style={styles.headerCopy}>
          <AppText variant="overline" tone="muted">
            Data tool
          </AppText>
          <AppText variant="body" style={styles.title} numberOfLines={2}>
            {tool.name}
          </AppText>
        </View>
        <RiskBadge level="read-only" />
      </View>

      <AppText variant="bodySmall" tone="muted">
        {tool.description}
      </AppText>

      {isSuccess ? (
        <View accessibilityLiveRegion="polite" style={styles.successBox}>
          <Ionicons name="checkmark-circle" size={17} color={colors.success} />
          <View style={styles.successCopy}>
            <AppText variant="bodySmall" style={styles.successText}>
              {successMessage ?? 'Done.'}
            </AppText>
            {result ? (
              <AppText variant="code" tone="muted" selectable style={styles.result}>
                {result}
              </AppText>
            ) : null}
          </View>
          {onClose ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Close"
              onPress={onClose}
              style={({ pressed }) => [styles.stateAction, pressed && styles.pressed]}
            >
              <AppText variant="caption" tone="accent" style={styles.stateActionText}>
                Close
              </AppText>
            </Pressable>
          ) : null}
        </View>
      ) : (
        <>
          <View style={styles.effectRow}>
            <AppText variant="caption" tone="muted" style={styles.effect}>
              {effect}
            </AppText>
          </View>

          {isBusy ? (
            <View
              accessibilityLiveRegion="polite"
              accessibilityLabel="Working through your data"
              style={styles.busyRow}
            >
              <ActivityIndicator size="small" color={colors.accent} />
              <AppText variant="caption" tone="muted">
                Working through your data…
              </AppText>
            </View>
          ) : null}

          {isError ? (
            <View
              accessibilityRole="alert"
              accessibilityLiveRegion="polite"
              style={styles.errorBox}
            >
              <Ionicons name="alert-circle-outline" size={17} color={colors.danger} />
              <AppText variant="bodySmall" style={styles.errorText}>
                {errorMessage ?? 'That did not work.'}
              </AppText>
            </View>
          ) : null}

          <View style={styles.actions}>
            {onClose ? (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Close"
                accessibilityState={{ disabled: isBusy }}
                disabled={isBusy}
                onPress={onClose}
                style={({ pressed }) => [
                  styles.secondaryButton,
                  pressed && styles.pressed,
                  isBusy && styles.disabled,
                ]}
              >
                <AppText variant="button" style={styles.secondaryText}>
                  Close
                </AppText>
              </Pressable>
            ) : null}

            <Pressable
              accessibilityRole="button"
              accessibilityLabel={primaryLabel}
              accessibilityHint={isError ? errorMessage ?? 'Try again.' : effect}
              accessibilityState={{ busy: isBusy, disabled: isBusy }}
              disabled={isBusy}
              onPress={primaryAction}
              style={({ pressed }) => [
                styles.primaryButton,
                pressed && styles.pressed,
                isBusy && styles.disabled,
              ]}
            >
              {isBusy ? (
                <ActivityIndicator color={colors.onInverse} size="small" />
              ) : (
                <AppText variant="button" style={styles.primaryText} numberOfLines={1}>
                  {primaryLabel}
                </AppText>
              )}
            </Pressable>
          </View>
        </>
      )}
    </View>
  );
}

/** Calm placeholder for when no Data Toolkit tool is open. */
export function DataToolkitRunEmpty() {
  return (
    <EmptyState
      icon="flask-outline"
      title="Pick a data tool"
      message="Choose a tool to work through your data. Nothing runs until you tap Run."
    />
  );
}

const makeStyles = ({ colors }: AppTheme) =>
  StyleSheet.create({
    card: {
      alignSelf: 'stretch',
      maxWidth: 440,
      gap: spacing.sm,
      borderWidth: StyleSheet.hairlineWidth,
      borderColor: colors.border,
      borderRadius: radius.md,
      backgroundColor: colors.surface,
      padding: spacing.md,
    },
    header: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.sm,
    },
    iconWrap: {
      width: 34,
      height: 34,
      alignItems: 'center',
      justifyContent: 'center',
      borderRadius: radius.sm,
      backgroundColor: colors.accentSoft,
    },
    headerCopy: {
      flex: 1,
      gap: 1,
    },
    title: {
      fontWeight: '700',
      lineHeight: 20,
    },
    effectRow: {
      borderRadius: radius.sm,
      backgroundColor: colors.surfaceAlt,
      padding: spacing.sm,
    },
    effect: {
      lineHeight: 17,
    },
    busyRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.xs,
    },
    errorBox: {
      flexDirection: 'row',
      alignItems: 'flex-start',
      gap: spacing.xs,
      borderRadius: radius.sm,
      backgroundColor: colors.dangerSoft,
      padding: spacing.sm,
    },
    errorText: {
      flex: 1,
      color: colors.danger,
    },
    actions: {
      flexDirection: 'row',
      gap: spacing.xs,
      paddingTop: 2,
    },
    secondaryButton: {
      minHeight: layout.touchTarget,
      flex: 1,
      alignItems: 'center',
      justifyContent: 'center',
      borderWidth: StyleSheet.hairlineWidth,
      borderColor: colors.border,
      borderRadius: radius.sm,
      backgroundColor: colors.surfaceAlt,
      paddingHorizontal: spacing.sm,
    },
    secondaryText: {
      color: colors.text,
    },
    primaryButton: {
      minHeight: layout.touchTarget,
      flex: 1,
      alignItems: 'center',
      justifyContent: 'center',
      borderRadius: radius.sm,
      backgroundColor: colors.inverse,
      paddingHorizontal: spacing.sm,
    },
    primaryText: {
      color: colors.onInverse,
      fontWeight: '700',
    },
    successBox: {
      flexDirection: 'row',
      alignItems: 'flex-start',
      gap: spacing.xs,
      borderRadius: radius.sm,
      backgroundColor: colors.successSoft,
      padding: spacing.sm,
    },
    successCopy: {
      flex: 1,
      gap: 4,
    },
    successText: {
      color: colors.text,
    },
    result: {
      lineHeight: 18,
    },
    stateAction: {
      minWidth: layout.iconButton,
      minHeight: layout.iconButton,
      alignItems: 'center',
      justifyContent: 'center',
    },
    stateActionText: {
      fontWeight: '700',
    },
    pressed: {
      opacity: 0.78,
    },
    disabled: {
      opacity: 0.5,
    },
  });
