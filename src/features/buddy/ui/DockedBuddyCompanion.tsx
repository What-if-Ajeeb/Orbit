import { useEffect, useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { AppText } from '@/shared/ui/AppText';

import { BuddyAvatar } from '@/features/buddy/ui/BuddyAvatar';
import { useBuddyReactions } from '@/features/buddy/state/reactions-context';
import { clampBuddyBubble } from '@/engine/buddy/reaction-reply';
import { useStyles, type AppTheme } from '@/shared/theme/context';
import { useReducedMotion } from '@/shared/hooks/useReducedMotion';
import { DOCK_REACTION_MS } from '@/engine/buddy/engine/reactionEngine';
import { layout, radius, spacing } from '@/shared/theme/theme';
import { announce } from '@/platform/observability/announcements';

const SPRITE_SIZE = layout.touchTarget;

export function DockedBuddyCompanion() {
  const styles = useStyles(makeStyles);
  const reducedMotion = useReducedMotion();
  const { reaction, mode, dismiss } = useBuddyReactions();
  const [dismissedKey, setDismissedKey] = useState<string | null>(null);
  const reactionKey = reaction ? `${reaction.eventKey}:${reaction.templateId}` : null;
  const visible = Boolean(
    reaction && reactionKey && dismissedKey !== reactionKey && mode !== 'off' && reaction.presentation === 'inline'
  );
  const comment = reaction ? clampBuddyBubble(reaction.comment) : '';

  useEffect(() => {
    if (!reactionKey || dismissedKey === reactionKey) return;

    const timer = setTimeout(() => {
      setDismissedKey(reactionKey);
      dismiss();
    }, DOCK_REACTION_MS);

    return () => clearTimeout(timer);
  }, [dismiss, dismissedKey, reactionKey]);

  useEffect(() => {
    if (!visible || !reaction || !comment) return;
    announce(`${reaction.displayName}: ${comment}`);
  }, [comment, reaction, visible]);

  if (!visible || !reaction) {
    return null;
  }

  const attention = reaction.tone === 'attention';
  const handleDismiss = () => {
    if (reactionKey) setDismissedKey(reactionKey);
    dismiss();
  };

  return (
    <Pressable
      accessibilityHint="Dismisses this Buddy reaction. Nothing is approved or changed."
      accessibilityLabel={`${reaction.displayName} reaction: ${reaction.action} ${comment} Tap to dismiss.`}
      accessibilityLiveRegion="polite"
      accessibilityRole="button"
      onPress={handleDismiss}
      style={({ pressed }) => [
        styles.dock,
        attention && styles.attention,
        pressed && styles.pressed,
      ]}
      testID="docked-buddy-companion"
    >
      <View style={styles.bubble}>
        <AppText
          allowFontScaling
          maxFontSizeMultiplier={1.5}
          numberOfLines={1}
          style={styles.eyebrow}
        >
          {reaction.displayName}
        </AppText>
        <AppText
          allowFontScaling
          maxFontSizeMultiplier={1.5}
          numberOfLines={1}
          style={styles.action}
          testID="buddy-reaction-action"
        >
          {reaction.action}
        </AppText>
        <AppText
          allowFontScaling
          maxFontSizeMultiplier={1.5}
          numberOfLines={2}
          style={styles.comment}
          testID="buddy-reaction-comment"
        >
          {comment}
        </AppText>
      </View>
      <View style={styles.sprite}>
        <BuddyAvatar
          formId={reaction.formId}
          interactive={false}
          size={SPRITE_SIZE}
          speciesId={reaction.speciesId}
          state={reaction.animate && !reducedMotion ? reaction.animation : 'idle'}
        />
      </View>
    </Pressable>
  );
}

const makeStyles = ({ colors }: AppTheme) =>
  StyleSheet.create({
    dock: {
      alignItems: 'flex-end',
      backgroundColor: colors.surfaceAlt,
      borderColor: colors.border,
      borderRadius: radius.lg,
      borderWidth: 1,
      flexDirection: 'row',
      gap: spacing.sm,
      marginBottom: spacing.sm,
      minHeight: SPRITE_SIZE,
      paddingHorizontal: spacing.sm,
      paddingVertical: spacing.xs,
    },
    attention: {
      backgroundColor: colors.warningSoft,
      borderColor: colors.warning,
    },
    pressed: { opacity: 0.82 },
    bubble: {
      flex: 1,
      paddingVertical: 2,
    },
    eyebrow: {
      color: colors.accent,
      fontSize: 10,
      fontWeight: '700',
      letterSpacing: 0.6,
      textTransform: 'uppercase',
    },
    action: {
      color: colors.text,
      fontStyle: 'italic',
      fontSize: 13,
      lineHeight: 18,
      marginTop: 1,
    },
    comment: {
      color: colors.textMuted,
      fontSize: 12,
      lineHeight: 17,
      marginTop: 1,
    },
    sprite: {
      alignItems: 'center',
      height: SPRITE_SIZE,
      justifyContent: 'center',
      width: SPRITE_SIZE,
    },
  });
