import Ionicons from '@expo/vector-icons/Ionicons';
import { Animated, Pressable, StyleSheet, Text, View } from 'react-native';

import { useAppTheme, useStyles, type AppTheme } from '@/context/theme';
import { useEntrance, usePressScale } from '@/hooks/useMotion';
import { fonts, layout, radius, spacing, typography } from '@/theme';

const STARTER_SUGGESTIONS = [
  'Explain a concept in simple terms',
  'Draft a concise project update',
  'Summarize something I add to chat',
  'Help me plan my next step',
];

type ChatEmptyStateProps = {
  title: string;
  description: string;
  iconName?: keyof typeof Ionicons.glyphMap;
  showSuggestions?: boolean;
  onSuggestion: (prompt: string) => void;
};

function SuggestionRow({
  prompt,
  index,
  onPress,
}: {
  prompt: string;
  index: number;
  onPress: () => void;
}) {
  const { colors } = useAppTheme();
  const styles = useStyles(makeStyles);
  const entrance = useEntrance({ delay: 90 + Math.min(index, 5) * 36, offsetY: 6 });
  const press = usePressScale(0.98);

  return (
    <Animated.View style={entrance}>
      <Animated.View style={press.animatedStyle}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`Suggestion: ${prompt}`}
          onPress={onPress}
          onPressIn={press.onPressIn}
          onPressOut={press.onPressOut}
          style={({ pressed }) => [styles.suggestion, pressed && styles.pressed]}
        >
          <Text style={styles.suggestionText}>{prompt}</Text>
          <Ionicons name="arrow-forward" size={15} color={colors.textFaint} />
        </Pressable>
      </Animated.View>
    </Animated.View>
  );
}

/** Calm starting point for a conversation with a small set of tappable prompts. */
export function ChatEmptyState({
  title,
  description,
  iconName = 'sparkles-outline',
  showSuggestions = true,
  onSuggestion,
}: ChatEmptyStateProps) {
  const { colors } = useAppTheme();
  const styles = useStyles(makeStyles);
  const headerEntrance = useEntrance({ offsetY: 6, duration: 240 });

  return (
    <View style={styles.container}>
      <Animated.View style={[styles.intro, headerEntrance]}>
        <View style={styles.icon}>
          <Ionicons name={iconName} size={28} color={colors.accent} />
        </View>

        <Text accessibilityRole="header" style={styles.title}>
          {title}
        </Text>
        <Text style={styles.description}>{description}</Text>
      </Animated.View>

      {showSuggestions ? (
        <View style={styles.suggestions}>
          <Text style={styles.suggestionsLabel}>Try asking</Text>
          {STARTER_SUGGESTIONS.map((prompt, index) => (
            <SuggestionRow
              key={prompt}
              prompt={prompt}
              index={index}
              onPress={() => onSuggestion(prompt)}
            />
          ))}
        </View>
      ) : null}
    </View>
  );
}

const makeStyles = ({ colors }: AppTheme) =>
  StyleSheet.create({
    container: {
      alignItems: 'center',
      gap: spacing.sm,
      paddingVertical: spacing.xl,
    },
    intro: {
      alignItems: 'center',
      gap: spacing.sm,
    },
    icon: {
      alignItems: 'center',
      backgroundColor: colors.accentSoft,
      borderRadius: 28,
      height: 56,
      justifyContent: 'center',
      width: 56,
    },
    title: {
      color: colors.text,
      fontFamily: fonts.serif,
      ...typography.title,
      textAlign: 'center',
    },
    description: {
      color: colors.textMuted,
      ...typography.bodySmall,
      textAlign: 'center',
    },
    suggestions: {
      alignSelf: 'stretch',
      gap: spacing.xs,
      marginTop: spacing.md,
      maxWidth: 420,
      width: '100%',
    },
    suggestionsLabel: {
      color: colors.textFaint,
      ...typography.overline,
      textAlign: 'center',
    },
    suggestion: {
      alignItems: 'center',
      backgroundColor: colors.surface,
      borderColor: colors.border,
      borderRadius: radius.md,
      borderWidth: 1,
      flexDirection: 'row',
      gap: spacing.sm,
      justifyContent: 'space-between',
      minHeight: layout.touchTarget,
      paddingHorizontal: spacing.md,
      paddingVertical: spacing.sm,
    },
    suggestionText: {
      color: colors.text,
      flex: 1,
      fontSize: 14,
      lineHeight: 20,
    },
    pressed: {
      backgroundColor: colors.surfaceAlt,
    },
  });
