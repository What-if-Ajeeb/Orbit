import { memo } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import { STARTER_SUGGESTIONS } from '@/features/chat/ui/ChatEmptyState';
import { useStyles, type AppTheme } from '@/shared/theme/context';
import { AppText } from '@/shared/ui/AppText';

import { space } from './layout';

type ChatStarterEmptyProps = {
  agentName: string;
  onSuggestion: (prompt: string) => void;
};

/** Centered new-chat greeting with three single-line starter chips. */
export const ChatStarterEmpty = memo(function ChatStarterEmpty({
  agentName,
  onSuggestion,
}: ChatStarterEmptyProps) {
  const styles = useStyles(makeStyles);

  return (
    <View style={styles.wrap} testID="chat-starter-empty">
      <AppText accessibilityRole="header" style={styles.title} variant="title">
        Chat with {agentName}
      </AppText>
      <View style={styles.chips}>
        {STARTER_SUGGESTIONS.slice(0, 3).map((prompt) => (
          <Pressable
            key={prompt}
            accessibilityLabel={`Suggestion: ${prompt}`}
            accessibilityRole="button"
            onPress={() => onSuggestion(prompt)}
            style={({ pressed }) => [styles.chip, pressed && styles.pressed]}
          >
            <AppText numberOfLines={1} style={styles.chipText} variant="bodySmall">
              {prompt}
            </AppText>
          </Pressable>
        ))}
      </View>
    </View>
  );
});

const makeStyles = ({ colors }: AppTheme) =>
  StyleSheet.create({
    wrap: {
      alignItems: 'center',
      flex: 1,
      gap: space.lg,
      justifyContent: 'center',
      paddingHorizontal: space.lg,
      paddingVertical: space.xl,
    },
    title: {
      color: colors.text,
      textAlign: 'center',
    },
    chips: {
      alignItems: 'center',
      gap: space.sm,
      maxWidth: 460,
      width: '100%',
    },
    chip: {
      alignItems: 'center',
      backgroundColor: colors.surface,
      borderColor: colors.border,
      borderRadius: 999,
      borderWidth: StyleSheet.hairlineWidth,
      flexDirection: 'row',
      justifyContent: 'center',
      minHeight: 44,
      paddingHorizontal: space.lg,
      width: '100%',
    },
    chipText: {
      color: colors.text,
      textAlign: 'center',
    },
    pressed: {
      opacity: 0.75,
    },
  });
