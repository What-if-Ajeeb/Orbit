import Ionicons from '@expo/vector-icons/Ionicons';
import * as Clipboard from 'expo-clipboard';
import * as Speech from 'expo-speech';
import { useEffect, useRef, useState } from 'react';
import { Pressable, Share, StyleSheet, View } from 'react-native';

import { useAppTheme, useStyles, type AppTheme } from '@/shared/theme/context';
import { announce } from '@/platform/observability/announcements';
import type { ChatMessage } from '@/engine/chat/chat';
import { radius, spacing } from '@/shared/theme/theme';

type MessageActionsProps = {
  message: ChatMessage;
  /** Latest reply: keep Copy and Retry inline, tuck the rest behind "...". */
  compact?: boolean;
  onRegenerate?: () => void;
  onEdit?: () => void;
  onFeedback?: (feedback: 'like' | 'dislike') => void;
};

type ActionButtonProps = {
  accessibilityLabel: string;
  icon: keyof typeof Ionicons.glyphMap;
  active?: boolean;
  onPress: () => void;
};

function ActionButton({
  accessibilityLabel,
  icon,
  active = false,
  onPress,
}: ActionButtonProps) {
  const { colors } = useAppTheme();
  const styles = useStyles(makeStyles);

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      accessibilityState={{ selected: active }}
      hitSlop={8}
      onPress={onPress}
      style={({ pressed }) => [styles.button, active && styles.active, pressed && styles.pressed]}
    >
      <Ionicons name={icon} size={16} color={active ? colors.accent : colors.textMuted} />
    </Pressable>
  );
}

/** Compact icon row attached to the latest completed user or assistant message. */
export function MessageActions({
  message,
  compact = false,
  onRegenerate,
  onEdit,
  onFeedback,
}: MessageActionsProps) {
  const styles = useStyles(makeStyles);
  const [expanded, setExpanded] = useState(false);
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

  const liked = message.feedback === 'like';
  const disliked = message.feedback === 'dislike';
  const showAll = !compact || expanded;

  return (
    <View style={styles.row} testID="message-actions">
      <ActionButton
        accessibilityLabel="Copy message"
        icon="copy-outline"
        onPress={() => void copy()}
      />

      {isAssistant && compact ? (
        <>
          {onRegenerate ? (
            <ActionButton
              accessibilityLabel="Regenerate reply"
              icon="refresh-outline"
              onPress={onRegenerate}
            />
          ) : null}
          <ActionButton
            accessibilityLabel={expanded ? 'Hide message actions' : 'More message actions'}
            icon={expanded ? 'chevron-up-outline' : 'ellipsis-horizontal'}
            onPress={() => setExpanded((value) => !value)}
          />
        </>
      ) : null}

      {isAssistant && showAll ? (
        <>
          <ActionButton
            accessibilityLabel="Share message"
            icon="share-outline"
            onPress={() => void share()}
          />

          {onFeedback ? (
            <>
              <ActionButton
                accessibilityLabel={liked ? 'Remove like' : 'Like reply'}
                active={liked}
                icon={liked ? 'thumbs-up' : 'thumbs-up-outline'}
                onPress={() => onFeedback('like')}
              />
              <ActionButton
                accessibilityLabel={disliked ? 'Remove dislike' : 'Dislike reply'}
                active={disliked}
                icon={disliked ? 'thumbs-down' : 'thumbs-down-outline'}
                onPress={() => onFeedback('dislike')}
              />
            </>
          ) : null}

          <ActionButton
            accessibilityLabel={listening ? 'Stop listening' : 'Listen to message'}
            active={listening}
            icon={listening ? 'stop-circle-outline' : 'volume-high-outline'}
            onPress={listen}
          />

          {!compact && onRegenerate ? (
            <ActionButton
              accessibilityLabel="Regenerate reply"
              icon="refresh-outline"
              onPress={onRegenerate}
            />
          ) : null}
        </>
      ) : null}

      {onEdit ? (
        <ActionButton
          accessibilityLabel="Edit message"
          icon="create-outline"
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
      gap: 6,
      paddingTop: 2,
    },
    button: {
      alignItems: 'center',
      backgroundColor: colors.surface,
      borderColor: colors.border,
      borderRadius: radius.pill,
      borderWidth: StyleSheet.hairlineWidth,
      height: 30,
      justifyContent: 'center',
      minWidth: 34,
      paddingHorizontal: spacing.xs,
    },
    active: {
      backgroundColor: colors.accentSoft,
      borderColor: colors.accent,
    },
    pressed: {
      opacity: 0.7,
    },
  });
