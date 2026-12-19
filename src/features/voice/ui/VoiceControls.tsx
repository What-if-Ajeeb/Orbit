import Ionicons from '@expo/vector-icons/Ionicons';
import { memo } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import { useAppTheme, useStyles, type AppTheme } from '@/shared/theme/context';
import { radius, spacing } from '@/shared/theme/theme';
import { AppText } from '@/shared/ui/AppText';

import type { VoiceSessionStatus } from '../model/voiceSessionReducer';

type VoiceControlsProps = {
  status: VoiceSessionStatus;
  spokenReplies: boolean;
  modelLabel: string;
  onAdd: () => void;
  onModel: () => void;
  onMic: () => void;
  onSpeaker: () => void;
  onClose: () => void;
  micDisabled?: boolean;
  languageLabel: string;
  onLanguage: () => void;
};

function micLabel(status: VoiceSessionStatus, micDisabled = false): string {
  if (micDisabled) return 'Loading conversation';
  if (status === 'listening') return 'Pause listening';
  if (status === 'thinking') return 'Orbit is thinking';
  if (status === 'speaking') return 'Interrupt Orbit';
  if (status === 'paused') return 'Resume listening';
  return 'Start listening';
}

export const VoiceControls = memo(function VoiceControls({
  status,
  spokenReplies,
  modelLabel,
  onAdd,
  onModel,
  onMic,
  onSpeaker,
  onClose,
  micDisabled = false,
  languageLabel,
  onLanguage,
}: VoiceControlsProps) {
  const { colors } = useAppTheme();
  const styles = useStyles(makeStyles);
  const thinking = status === 'thinking';
  const micUnavailable = thinking || micDisabled;
  const speaking = status === 'speaking';

  return (
    <View style={styles.row} testID="voice-controls">
      <Pressable
        accessibilityLabel="Add attachment"
        accessibilityRole="button"
        onPress={onAdd}
        style={({ pressed }) => [styles.small, pressed && styles.pressed]}
        testID="voice-add"
      >
        <Ionicons name="add" size={22} color={colors.text} />
      </Pressable>

      <Pressable
        accessibilityLabel={`Model: ${modelLabel}`}
        accessibilityRole="button"
        onPress={onModel}
        style={({ pressed }) => [styles.model, pressed && styles.pressed]}
        testID="voice-model"
      >
        <AppText numberOfLines={1} style={styles.modelText} variant="caption">
          {modelLabel}
        </AppText>
      </Pressable>

      <Pressable
        accessibilityLabel={micLabel(status, micDisabled)}
        accessibilityRole="button"
        accessibilityState={{ disabled: micUnavailable }}
        disabled={micUnavailable}
        onPress={onMic}
        style={({ pressed }) => [
          styles.mic,
          speaking && styles.micSpeaking,
          pressed && styles.pressed,
        ]}
        testID="voice-mic"
      >
        {thinking ? (
          <View style={styles.dots}>
            <View style={styles.dot} />
            <View style={styles.dot} />
            <View style={styles.dot} />
          </View>
        ) : (
          <Ionicons
            name={speaking ? 'stop' : status === 'listening' ? 'pause' : 'mic'}
            size={30}
            color={colors.onInverse}
          />
        )}
      </Pressable>

      <Pressable
        accessibilityLabel={`Recognition language: ${languageLabel}`}
        accessibilityRole="button"
        onPress={onLanguage}
        style={({ pressed }) => [styles.small, pressed && styles.pressed]}
        testID="voice-language"
      >
        <Ionicons name="globe-outline" size={20} color={colors.text} />
      </Pressable>

      <Pressable
        accessibilityLabel={spokenReplies ? 'Mute replies' : 'Unmute replies'}
        accessibilityRole="button"
        accessibilityState={{ selected: spokenReplies }}
        onPress={onSpeaker}
        style={({ pressed }) => [styles.small, pressed && styles.pressed]}
        testID="voice-speaker"
      >
        <Ionicons
          name={spokenReplies ? 'volume-high-outline' : 'volume-mute-outline'}
          size={20}
          color={spokenReplies ? colors.accent : colors.textMuted}
        />
      </Pressable>

      <Pressable
        accessibilityLabel="End voice mode"
        accessibilityRole="button"
        onPress={onClose}
        style={({ pressed }) => [styles.small, styles.close, pressed && styles.pressed]}
        testID="voice-close"
      >
        <Ionicons name="close" size={20} color={colors.onInverse} />
      </Pressable>
    </View>
  );
});

const makeStyles = ({ colors }: AppTheme) =>
  StyleSheet.create({
    row: {
      alignItems: 'center',
      flexDirection: 'row',
      gap: spacing.xs,
      justifyContent: 'center',
      paddingHorizontal: spacing.md,
      paddingVertical: spacing.sm,
      width: '100%',
    },
    small: {
      alignItems: 'center',
      backgroundColor: colors.surfaceAlt,
      borderColor: colors.border,
      borderRadius: radius.pill,
      borderWidth: StyleSheet.hairlineWidth,
      height: 44,
      justifyContent: 'center',
      width: 44,
    },
    close: {
      backgroundColor: colors.inverse,
      borderColor: colors.inverse,
    },
    model: {
      backgroundColor: colors.surface,
      borderColor: colors.border,
      borderRadius: radius.pill,
      borderWidth: StyleSheet.hairlineWidth,
      flexShrink: 1,
      justifyContent: 'center',
      maxWidth: 112,
      minHeight: 44,
      minWidth: 64,
      paddingHorizontal: spacing.sm,
    },
    modelText: {
      color: colors.text,
      textAlign: 'center',
    },
    mic: {
      alignItems: 'center',
      backgroundColor: colors.inverse,
      borderRadius: radius.pill,
      height: 72,
      justifyContent: 'center',
      width: 72,
    },
    micSpeaking: {
      backgroundColor: colors.accent,
    },
    dots: {
      flexDirection: 'row',
      gap: 4,
    },
    dot: {
      backgroundColor: colors.onInverse,
      borderRadius: 3,
      height: 6,
      opacity: 0.7,
      width: 6,
    },
    pressed: {
      opacity: 0.75,
    },
  });
