import Ionicons from '@expo/vector-icons/Ionicons';
import * as Clipboard from 'expo-clipboard';
import * as Speech from 'expo-speech';
import { useEffect, useRef, useState } from 'react';
import { Pressable, Share, StyleSheet, Text, View } from 'react-native';

import { useAppTheme, useStyles, type AppTheme } from '@/context/theme';
import { announce } from '@/lib/announcements';
import type { ChatMessage } from '@/lib/chat';
import { layout, radius, spacing } from '@/theme';

type MessageActionsProps = {
  message: ChatMessage;
  onRegenerate?: () => void;
  onEdit?: () => void;
};

type ActionButtonProps = {
  accessibilityLabel: string;
  icon: keyof typeof Ionicons.glyphMap;
  label: string;
  active?: boolean;
  onPress: () => void;
};

function ActionButton({ accessibilityLabel, icon, label, active = false, onPress }: ActionButtonProps) {
  const { colors } = useAppTheme();
  const styles = useStyles(makeStyles);

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      accessibilityState={{ selected: active }}
      hitSlop={6}
      onPress={onPress}
      style={({ pressed }) => [styles.button, active && styles.active, pressed && styles.pressed]}
    >
      <Ionicons name={icon} size={15} color={active ? colors.accent : colors.textMuted} />
      <Text style={[styles.label, active && styles.activeLabel]}>{label}</Text>
    </Pressable>
  );
}

/** Real actions only, attached to the latest completed user or assistant message. */
export function MessageActions({ message, onRegenerate, onEdit }: MessageActionsProps) {
  const styles = useStyles(makeStyles);
  const [listening, setListening] = useState(false);
  const speakingRef = useRef(false);
  const isAssistant = message.role === 'assistant';
  const text = message.content;

  useEffect(
    () => () => {
      if (speakingRef.current) {
        void Speech.stop();
      }
    },
    []
  );

  async function copy() {
    try {
      await Clipboard.setStringAsync(text);
      announce('Copied to clipboard');
    } catch {
      announce('Could not copy message');
    }
  }

  async function share() {
    try {
      await Share.share({ message: text }, { dialogTitle: 'Share reply' });
    } catch {
      announce('Could not share reply');
    }
  }

  function listen() {
    if (listening) {
      speakingRef.current = false;
      setListening(false);
      void Speech.stop();
      return;
    }

    const limit = Speech.maxSpeechInputLength > 0 ? Speech.maxSpeechInputLength : text.length;
    const spoken = text.slice(0, limit).trim();
    if (!spoken) return;

    speakingRef.current = true;
    setListening(true);

    const finish = () => {
      speakingRef.current = false;
      setListening(false);
    };

    Speech.speak(spoken, {
      onDone: finish,
      onStopped: finish,
      onError: () => {
        finish();
        announce('Could not read reply aloud');
      },
    });
  }

  return (
    <View style={styles.row} testID="message-actions">
      <ActionButton
        accessibilityLabel="Copy message"
        icon="copy-outline"
        label="Copy"
        onPress={() => void copy()}
      />

      {isAssistant ? (
        <>
          <ActionButton
            accessibilityLabel="Share message"
            icon="share-outline"
            label="Share"
            onPress={() => void share()}
          />
          <ActionButton
            accessibilityLabel={listening ? 'Stop listening' : 'Listen to message'}
            icon={listening ? 'stop-circle-outline' : 'volume-high-outline'}
            label={listening ? 'Stop' : 'Listen'}
            active={listening}
            onPress={listen}
          />
          {onRegenerate ? (
            <ActionButton
              accessibilityLabel="Regenerate reply"
              icon="refresh-outline"
              label="Regenerate"
              onPress={onRegenerate}
            />
          ) : null}
        </>
      ) : null}

      {onEdit ? (
        <ActionButton
          accessibilityLabel="Edit message"
          icon="create-outline"
          label="Edit"
          onPress={onEdit}
        />
      ) : null}
    </View>
  );
}

const makeStyles = ({ colors }: AppTheme) =>
  StyleSheet.create({
    row: {
      alignItems: 'center',
      flexDirection: 'row',
      flexWrap: 'wrap',
      gap: spacing.xs,
      paddingTop: 2,
    },
    button: {
      alignItems: 'center',
      backgroundColor: colors.surface,
      borderColor: colors.border,
      borderRadius: radius.pill,
      borderWidth: StyleSheet.hairlineWidth,
      flexDirection: 'row',
      gap: 5,
      justifyContent: 'center',
      minHeight: layout.touchTarget - 4,
      paddingHorizontal: spacing.sm,
    },
    label: {
      color: colors.textMuted,
      fontSize: 12,
      fontWeight: '600',
    },
    active: {
      backgroundColor: colors.accentSoft,
      borderColor: colors.accent,
    },
    activeLabel: {
      color: colors.accent,
    },
    pressed: {
      opacity: 0.7,
    },
  });
