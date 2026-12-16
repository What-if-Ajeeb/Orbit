import { memo } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import { FollowUpSuggestions } from '@/features/chat/ui/FollowUpSuggestions';
import { useStyles, type AppTheme } from '@/shared/theme/context';
import { AppText } from '@/shared/ui/AppText';

import { chatDockKind } from './chatDockModel';
import { space } from './layout';

type ChatDockProps = {
  needsInputCount: number;
  onReview: () => void;
  suggestions: string[];
  onSuggestion: (prompt: string) => void;
  voiceHintVisible: boolean;
  onDismissVoiceHint: () => void;
  /** Keyboard open or the user is typing. */
  hidden: boolean;
};

/** One row above the composer: approval banner, suggestion rail, or voice hint. */
export const ChatDock = memo(function ChatDock({
  needsInputCount,
  onReview,
  suggestions,
  onSuggestion,
  voiceHintVisible,
  onDismissVoiceHint,
  hidden,
}: ChatDockProps) {
  const styles = useStyles(makeStyles);
  const kind = chatDockKind({
    hidden,
    needsInputCount,
    suggestionCount: suggestions.length,
    voiceHintVisible,
  });

  if (kind === 'none') {
    return null;
  }

  if (kind === 'approval') {
    return (
      <View style={styles.dock} testID="chat-dock-approval">
        <Pressable
          accessibilityLabel={`${needsInputCount} ${
            needsInputCount === 1 ? 'needs' : 'need'
          } your approval. Review.`}
          accessibilityRole="button"
          onPress={onReview}
          style={({ pressed }) => [styles.approval, pressed && styles.pressed]}
        >
          <View style={styles.approvalText}>
            <AppText numberOfLines={1} style={styles.approvalTitle} variant="caption">
              {needsInputCount} {needsInputCount === 1 ? 'needs' : 'need'} your approval
            </AppText>
            <AppText numberOfLines={1} tone="muted" variant="caption">
              Tap to review the approval card
            </AppText>
          </View>
          <AppText style={styles.review} variant="caption">
            Review
          </AppText>
        </Pressable>
      </View>
    );
  }

  if (kind === 'suggestions') {
    return (
      <View style={styles.dock} testID="chat-dock-suggestions">
        <FollowUpSuggestions suggestions={suggestions} onSuggestion={onSuggestion} />
      </View>
    );
  }

  if (kind === 'voice-hint') {
    return (
      <View style={styles.dock} testID="chat-dock-voice-hint">
        <View style={styles.hint}>
          <AppText style={styles.hintText} tone="faint" variant="caption">
            Tap the waveform for Voice mode
          </AppText>
          <Pressable
            accessibilityLabel="Dismiss voice hint"
            accessibilityRole="button"
            onPress={onDismissVoiceHint}
            style={styles.dismiss}
          >
            <AppText tone="faint" variant="caption">
              ×
            </AppText>
          </Pressable>
        </View>
      </View>
    );
  }

  return null;
});

const makeStyles = ({ colors }: AppTheme) =>
  StyleSheet.create({
    dock: {
      gap: space.xs,
      paddingBottom: space.xs,
      paddingHorizontal: space.lg,
      width: '100%',
    },
    approval: {
      alignItems: 'center',
      backgroundColor: colors.warningSoft,
      borderColor: colors.warning,
      borderRadius: space.md,
      borderWidth: StyleSheet.hairlineWidth,
      flexDirection: 'row',
      gap: space.sm,
      minHeight: 52,
      paddingHorizontal: space.md,
    },
    approvalText: {
      flex: 1,
      gap: 1,
      minWidth: 0,
    },
    approvalTitle: {
      color: colors.text,
      fontWeight: '700',
    },
    review: {
      color: colors.accent,
      fontWeight: '700',
    },
    hint: {
      alignItems: 'center',
      alignSelf: 'center',
      backgroundColor: colors.surfaceAlt,
      borderColor: colors.border,
      borderRadius: 999,
      borderWidth: StyleSheet.hairlineWidth,
      flexDirection: 'row',
      minHeight: 44,
      paddingLeft: space.md,
    },
    hintText: {
      flexShrink: 1,
    },
    dismiss: {
      alignItems: 'center',
      height: 44,
      justifyContent: 'center',
      width: 44,
    },
    pressed: {
      opacity: 0.75,
    },
  });
