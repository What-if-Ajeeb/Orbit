import { StyleSheet, View } from 'react-native';

import type { ChatMessage } from '@/engine/chat/chat-store';
import { BuddyAvatar } from '@/features/buddy';
import { useStyles, type AppTheme } from '@/shared/theme/context';
import { radius, spacing } from '@/shared/theme/theme';
import { AppText } from '@/shared/ui/AppText';

/** Small identity row above a Buddy reply; never shown for the user's own line. */
export function BuddyReplyHeader({ buddy }: { buddy: NonNullable<ChatMessage['buddy']> }) {
  const styles = useStyles(makeStyles);
  if (buddy.source === 'user') return null;

  const online = buddy.source === 'ai';
  return (
    <View
      accessibilityLabel={online ? 'Buddy AI reply' : 'Buddy offline reply'}
      accessibilityRole="text"
      style={styles.buddyReplyHeader}
      testID="buddy-reply-header"
    >
      <View style={styles.buddySprite}>
        <BuddyAvatar
          formId={buddy.formId}
          interactive={false}
          size={28}
          speciesId={buddy.speciesId ?? 'fox'}
          state="idle"
        />
      </View>
      <AppText
        style={[styles.buddyBadge, online ? styles.buddyBadgeAi : styles.buddyBadgeOffline]}
        variant="caption"
      >
        {online ? 'AI reply' : 'Offline reply'}
      </AppText>
    </View>
  );
}

const makeStyles = ({ colors }: AppTheme) =>
  StyleSheet.create({
    buddyReplyHeader: {
      alignItems: 'center',
      flexDirection: 'row',
      gap: spacing.xs,
    },
    buddySprite: {
      height: 28,
      width: 28,
    },
    buddyBadge: {
      borderRadius: radius.sm,
      fontSize: 11,
      fontWeight: '700',
      letterSpacing: 0.4,
      overflow: 'hidden',
      paddingHorizontal: spacing.xs,
      paddingVertical: 2,
      textTransform: 'uppercase',
    },
    buddyBadgeAi: {
      backgroundColor: colors.accentSoft,
      color: colors.accent,
    },
    buddyBadgeOffline: {
      backgroundColor: colors.surfaceAlt,
      color: colors.textMuted,
    },
  });
