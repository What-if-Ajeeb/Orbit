import { memo } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';

import type { ChatMessage } from '@/engine/chat/chat';
import { useStyles, type AppTheme } from '@/shared/theme/context';
import { radius, spacing } from '@/shared/theme/theme';
import { AppText } from '@/shared/ui/AppText';

type VoiceTranscriptProps = {
  messages: ChatMessage[];
  interim: string;
  streamedText: string;
  speaking: boolean;
};

function visible(message: ChatMessage): boolean {
  return (
    message.kind !== 'welcome' &&
    message.kind !== 'plugin_post' &&
    (message.role === 'user' || message.role === 'assistant') &&
    message.content.trim().length > 0
  );
}

/** Captions are always on; the assistant reply is plain text on the left. */
export const VoiceTranscript = memo(function VoiceTranscript({
  messages,
  interim,
  streamedText,
  speaking,
}: VoiceTranscriptProps) {
  const styles = useStyles(makeStyles);
  const rows = messages.filter(visible);

  return (
    <ScrollView
      contentContainerStyle={styles.content}
      keyboardShouldPersistTaps="handled"
      showsVerticalScrollIndicator={false}
      style={styles.scroll}
      testID="voice-transcript"
    >
      {rows.map((message) =>
        message.role === 'user' ? (
          <View key={message.id} style={styles.userRow}>
            <View style={styles.userBubble}>
              <AppText style={styles.userText} variant="bodySmall">
                {message.content}
              </AppText>
            </View>
          </View>
        ) : (
          <AppText key={message.id} style={styles.assistantText} variant="body">
            {message.content}
          </AppText>
        )
      )}

      {streamedText.trim() ? (
        <View style={styles.assistantRow}>
          <AppText style={styles.assistantText} variant="body">
            {streamedText}
          </AppText>
          {speaking ? (
            <AppText style={styles.caption} tone="faint" variant="caption">
              Speaking…
            </AppText>
          ) : null}
        </View>
      ) : null}

      {interim.trim() ? (
        <View style={styles.userRow}>
          <View style={[styles.userBubble, styles.interimBubble]}>
            <AppText style={styles.interimText} variant="bodySmall">
              {interim}
            </AppText>
          </View>
        </View>
      ) : null}
    </ScrollView>
  );
});

const makeStyles = ({ colors }: AppTheme) =>
  StyleSheet.create({
    scroll: {
      flex: 1,
      width: '100%',
    },
    content: {
      gap: spacing.sm,
      paddingBottom: spacing.md,
      paddingHorizontal: spacing.lg,
      paddingTop: spacing.sm,
    },
    userRow: {
      alignItems: 'flex-end',
    },
    userBubble: {
      backgroundColor: colors.accentSoft,
      borderRadius: radius.lg,
      borderBottomRightRadius: radius.sm,
      maxWidth: '82%',
      paddingHorizontal: spacing.md,
      paddingVertical: spacing.xs + 3,
    },
    interimBubble: {
      opacity: 0.7,
    },
    userText: {
      color: colors.text,
    },
    interimText: {
      color: colors.textMuted,
      fontStyle: 'italic',
    },
    assistantRow: {
      gap: 2,
      maxWidth: '92%',
    },
    assistantText: {
      color: colors.text,
    },
    caption: {
      paddingLeft: 1,
    },
  });
