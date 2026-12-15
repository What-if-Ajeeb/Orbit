import { memo } from 'react';
import { StyleSheet, View } from 'react-native';

import { useStyles, type AppTheme } from '@/shared/theme/context';
import { spacing } from '@/shared/theme/theme';
import { AppText } from '@/shared/ui/AppText';

import { voiceStatusLine, type VoiceTurnPhase } from '../model/voiceStatusLine';

type VoiceStatusLineProps = {
  phase: VoiceTurnPhase;
  toolName?: string | null;
};

/** One live line: Listening, Thinking, Speaking, Paused, or a friendly step. */
export const VoiceStatusLine = memo(function VoiceStatusLine({
  phase,
  toolName = null,
}: VoiceStatusLineProps) {
  const styles = useStyles(makeStyles);
  const line = voiceStatusLine(phase, toolName);

  return (
    <View
      accessibilityLiveRegion="polite"
      accessibilityRole="text"
      style={styles.row}
      testID="voice-status-line"
    >
      <View style={styles.dot} />
      <AppText numberOfLines={2} style={styles.text} tone="muted" variant="caption">
        {line}
      </AppText>
    </View>
  );
});

const makeStyles = ({ colors }: AppTheme) =>
  StyleSheet.create({
    row: {
      alignItems: 'center',
      alignSelf: 'center',
      flexDirection: 'row',
      gap: spacing.xs,
      maxWidth: '90%',
      minHeight: 28,
      paddingHorizontal: spacing.sm,
    },
    dot: {
      backgroundColor: colors.accent,
      borderRadius: 3,
      height: 6,
      width: 6,
    },
    text: {
      flexShrink: 1,
      textAlign: 'center',
    },
  });
