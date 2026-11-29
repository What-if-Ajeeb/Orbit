import * as Clipboard from 'expo-clipboard';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { useStyles, type AppTheme } from '@/context/theme';
import { announce } from '@/lib/announcements';
import type { ChatMessage } from '@/lib/chat';
import { layout, spacing } from '@/theme';

type MessageActionsProps = {
  message: ChatMessage;
  onRegenerate?: () => void;
  onEdit?: () => void;
};

/** Actions sit under only the latest messages, so older history stays quiet. */
export function MessageActions({ message, onRegenerate, onEdit }: MessageActionsProps) {
  const styles = useStyles(makeStyles);

  async function copy() {
    try {
      await Clipboard.setStringAsync(message.content);
      announce('Copied to clipboard');
    } catch {
      announce('Could not copy message');
    }
  }

  return (
    <View style={styles.row}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Copy message"
        hitSlop={8}
        onPress={() => void copy()}
        style={({ pressed }) => [styles.button, pressed && styles.pressed]}
      >
        <Text style={styles.label}>Copy</Text>
      </Pressable>

      {onRegenerate ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Regenerate reply"
          hitSlop={8}
          onPress={onRegenerate}
          style={({ pressed }) => [styles.button, pressed && styles.pressed]}
        >
          <Text style={styles.label}>Regenerate</Text>
        </Pressable>
      ) : null}

      {onEdit ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Edit message"
          hitSlop={8}
          onPress={onEdit}
          style={({ pressed }) => [styles.button, pressed && styles.pressed]}
        >
          <Text style={styles.label}>Edit</Text>
        </Pressable>
      ) : null}
    </View>
  );
}

const makeStyles = ({ colors }: AppTheme) =>
  StyleSheet.create({
    row: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      gap: spacing.xs,
      paddingTop: 2,
    },
    button: {
      alignItems: 'center',
      justifyContent: 'center',
      minHeight: layout.touchTarget,
      minWidth: layout.touchTarget,
      paddingHorizontal: spacing.sm,
      borderRadius: layout.touchTarget / 2,
    },
    label: {
      color: colors.textMuted,
      fontSize: 12,
      fontWeight: '600',
    },
    pressed: {
      backgroundColor: colors.surfaceAlt,
    },
  });
