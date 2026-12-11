import Ionicons from '@expo/vector-icons/Ionicons';
import type { ReactNode } from 'react';
import {
  ActivityIndicator,
  Pressable,
  StyleSheet,
  View,
  type StyleProp,
  type ViewStyle,
} from 'react-native';

import { AppText } from '@/shared/ui/AppText';
import { EmptyState } from '@/shared/ui/EmptyState';
import { RiskBadge } from '@/shared/ui/RiskBadge';
import { useAppTheme, useStyles, type AppTheme } from '@/shared/theme/context';
import { layout, radius, spacing } from '@/shared/theme/theme';

import { ApprovalCardNote } from './ApprovalCardNote';

/** The two guardrail tools that pause a turn and wait for the person. */
export type ApprovalPromptKind = 'ask_user' | 'outbound_hold';

export type ApprovalPromptState = 'idle' | 'busy' | 'success' | 'error';

export type ApprovalChoice = {
  /** Stable id returned to the engine, never shown to the person. */
  id: string;
  /** Plain-language option, e.g. "Yes, send it". */
  label: string;
};

type ApprovalPromptCardProps = {
  kind: ApprovalPromptKind;
  /** Short heading, e.g. "Orbit has a question" or "Ready to send". */
  title: string;
  /** The question (`ask_user`) or the exact content that would go out (`outbound_hold`). */
  message: string;
  /** Exact effect, shown immediately before the primary button. */
  effect: string;
  /** Named primary action: say what will happen ("Answer", "Send in 10s"). */
  primaryLabel: string;
  /** Optional single-choice answers for `ask_user`. */
  choices?: readonly ApprovalChoice[];
  /** Controlled selected choice id. */
  selectedChoiceId?: string | null;
  onSelectChoice?: (choiceId: string) => void;
  /** Extra content between the message and the effect line (e.g. a free-form answer input). */
  children?: ReactNode;
  state?: ApprovalPromptState;
  /** Shown in the success state. */
  successMessage?: string;
  /** Shown in the error state. */
  errorMessage?: string;
  /** Disables the primary action while a required input is still missing. */
  primaryDisabled?: boolean;
  onPrimary: () => void;
  onNotNow: () => void;
  onUndo?: () => void;
  onRetry?: () => void;
  style?: StyleProp<ViewStyle>;
};

/**
 * Approval card for the `ask_user` and `outbound_hold` tools.
 *
 * The anatomy follows the other approval cards: a named primary action, a
 * quiet "Not now", an exact-effect line right before the button, and explicit
 * busy / success-with-Undo / error-with-Retry states. It is presentational:
 * the caller owns the tool call and passes the labels it wants.
 */
export function ApprovalPromptCard({
  kind,
  title,
  message,
  effect,
  primaryLabel,
  choices,
  selectedChoiceId,
  onSelectChoice,
  children,
  state = 'idle',
  successMessage,
  errorMessage,
  primaryDisabled = false,
  onPrimary,
  onNotNow,
  onUndo,
  onRetry,
  style,
}: ApprovalPromptCardProps) {
  const { colors } = useAppTheme();
  const styles = useStyles(makeStyles);
  const isBusy = state === 'busy';
  const isSuccess = state === 'success';
  const isError = state === 'error';
  const isAsk = kind === 'ask_user';
  const hasChoices = isAsk && choices !== undefined && choices.length > 0;
  const needsChoice = hasChoices && selectedChoiceId == null;
  const canPressPrimary = !isBusy && !primaryDisabled && !needsChoice;
  const showRetry = isError && onRetry !== undefined;

  return (
    <View
      accessibilityRole="summary"
      accessibilityLabel={`${isAsk ? 'Question' : 'Ready to send'}: ${title}`}
      style={[styles.card, style]}
    >
      <View style={styles.header}>
        <View style={styles.icon}>
          <Ionicons
            name={isAsk ? 'help-circle-outline' : 'send-outline'}
            size={18}
            color={colors.accent}
          />
        </View>
        <View style={styles.headerCopy}>
          <AppText variant="overline" tone="muted">
            {isAsk ? 'Question' : 'Ready to send'}
          </AppText>
          <AppText variant="body" style={styles.title} numberOfLines={2}>
            {title}
          </AppText>
        </View>
      </View>

      <View style={styles.messageBox}>
        <AppText variant="bodySmall" style={styles.message} selectable>
          {message}
        </AppText>
      </View>

      {hasChoices ? (
        <View accessibilityRole="radiogroup" accessibilityLabel="Answer choices" style={styles.choices}>
          {choices.map((choice) => {
            const selected = selectedChoiceId === choice.id;

            return (
              <Pressable
                key={choice.id}
                accessibilityRole="radio"
                accessibilityLabel={choice.label}
                accessibilityState={{ checked: selected, disabled: isBusy }}
                disabled={isBusy}
                onPress={() => onSelectChoice?.(choice.id)}
                style={({ pressed }) => [
                  styles.choice,
                  selected && styles.choiceSelected,
                  pressed && styles.pressed,
                  isBusy && styles.disabled,
                ]}
              >
                <View style={[styles.radio, selected && styles.radioSelected]}>
                  {selected ? <View style={styles.radioDot} /> : null}
                </View>
                <AppText variant="bodySmall" style={styles.choiceLabel}>
                  {choice.label}
                </AppText>
              </Pressable>
            );
          })}
        </View>
      ) : null}

      {children}

      {isSuccess ? (
        <View accessibilityLiveRegion="polite" style={styles.successBox}>
          <Ionicons name="checkmark-circle" size={17} color={colors.success} />
          <AppText variant="bodySmall" style={styles.successText}>
            {successMessage ?? 'Done.'}
          </AppText>
          {onUndo ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Undo"
              onPress={onUndo}
              style={({ pressed }) => [styles.stateAction, pressed && styles.pressed]}
            >
              <AppText variant="caption" tone="accent" style={styles.stateActionText}>
                Undo
              </AppText>
            </Pressable>
          ) : null}
        </View>
      ) : (
        <>
          <View style={styles.effectRow}>
            <RiskBadge level={isAsk ? 'read-only' : 'asks-first'} />
            <AppText variant="caption" tone="muted" style={styles.effect}>
              {effect}
            </AppText>
          </View>

          {isError ? (
            <View accessibilityRole="alert" accessibilityLiveRegion="polite" style={styles.errorBox}>
              <Ionicons name="alert-circle-outline" size={17} color={colors.danger} />
              <AppText variant="bodySmall" style={styles.errorText}>
                {errorMessage ?? 'That did not work.'}
              </AppText>
            </View>
          ) : null}

          <View style={styles.actions}>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Not now"
              accessibilityState={{ disabled: isBusy }}
              disabled={isBusy}
              onPress={onNotNow}
              style={({ pressed }) => [
                styles.secondaryButton,
                pressed && styles.pressed,
                isBusy && styles.disabled,
              ]}
            >
              <AppText variant="button" style={styles.secondaryText}>
                Not now
              </AppText>
            </Pressable>

            <Pressable
              accessibilityRole="button"
              accessibilityLabel={showRetry ? 'Retry' : primaryLabel}
              accessibilityHint={showRetry ? errorMessage ?? 'Try again.' : effect}
              accessibilityState={{ busy: isBusy, disabled: showRetry ? false : !canPressPrimary }}
              disabled={showRetry ? false : !canPressPrimary}
              onPress={showRetry ? onRetry : onPrimary}
              style={({ pressed }) => [
                styles.primaryButton,
                pressed && styles.pressed,
                !showRetry && !canPressPrimary && styles.disabled,
              ]}
            >
              {isBusy ? (
                <ActivityIndicator color={colors.onInverse} size="small" />
              ) : (
                <AppText variant="button" style={styles.primaryText} numberOfLines={1}>
                  {showRetry ? 'Retry' : primaryLabel}
                </AppText>
              )}
            </Pressable>
          </View>
        </>
      )}

      <ApprovalCardNote />
    </View>
  );
}

/**
 * Quiet placeholder for when no prompt is pending. Reuses the shared empty
 * state so the chat surface stays calm instead of showing an empty card shell.
 */
export function ApprovalPromptEmpty() {
  return (
    <EmptyState
      icon="checkmark-done-outline"
      title="Nothing needs you"
      message="When Orbit needs an answer or wants to send something, it waits here."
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
    icon: {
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
    messageBox: {
      borderRadius: radius.sm,
      backgroundColor: colors.surfaceAlt,
      padding: spacing.sm,
    },
    message: {
      lineHeight: 19,
    },
    choices: {
      gap: spacing.xs,
    },
    choice: {
      minHeight: layout.touchTarget,
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.sm,
      borderWidth: StyleSheet.hairlineWidth,
      borderColor: colors.border,
      borderRadius: radius.sm,
      backgroundColor: colors.surface,
      paddingHorizontal: spacing.sm,
      paddingVertical: spacing.xs,
    },
    choiceSelected: {
      borderColor: colors.accent,
      backgroundColor: colors.accentSoft,
    },
    radio: {
      width: 18,
      height: 18,
      alignItems: 'center',
      justifyContent: 'center',
      borderRadius: 9,
      borderWidth: 1.5,
      borderColor: colors.textFaint,
    },
    radioSelected: {
      borderColor: colors.accent,
    },
    radioDot: {
      width: 8,
      height: 8,
      borderRadius: 4,
      backgroundColor: colors.accent,
    },
    choiceLabel: {
      flex: 1,
    },
    effectRow: {
      flexDirection: 'row',
      alignItems: 'flex-start',
      gap: spacing.xs,
      paddingTop: 2,
    },
    effect: {
      flex: 1,
      paddingTop: 3,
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
      alignItems: 'center',
      gap: spacing.xs,
      borderRadius: radius.sm,
      backgroundColor: colors.successSoft,
      padding: spacing.sm,
    },
    successText: {
      flex: 1,
      color: colors.text,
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
