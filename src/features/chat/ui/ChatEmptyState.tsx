import Ionicons from '@expo/vector-icons/Ionicons';
import { Animated, Pressable, StyleSheet, View } from 'react-native';
import { AppText } from '@/shared/ui/AppText';

import { Brand } from '@/shared/ui/Brand';
import { useAppTheme, useStyles, type AppTheme } from '@/shared/theme/context';
import { useEntrance, usePressScale } from '@/shared/hooks/useMotion';
import { fonts, radius, spacing, typography } from '@/shared/theme/theme';

export const STARTER_SUGGESTIONS = [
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
  last,
  onPress,
}: {
  prompt: string;
  index: number;
  last: boolean;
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
          style={({ pressed }) => [
            styles.suggestion,
            !last && styles.suggestionDivider,
            pressed && styles.suggestionPressed,
          ]}
        >
          <AppText style={styles.suggestionIndex}>{String(index + 1).padStart(2, '0')}</AppText>
          <AppText style={styles.suggestionText}>{prompt}</AppText>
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
  iconName,
  showSuggestions = true,
  onSuggestion,
}: ChatEmptyStateProps) {
  const { colors } = useAppTheme();
  const styles = useStyles(makeStyles);
  const headerEntrance = useEntrance({ offsetY: 6, duration: 240 });

  return (
    <View style={styles.container}>
      <Animated.View style={[styles.intro, headerEntrance]}>
        {iconName ? (
          <View
            accessibilityElementsHidden
            importantForAccessibility="no-hide-descendants"
            style={styles.iconRing}
          >
            <View style={styles.icon}>
              <Ionicons name={iconName} size={26} color={colors.accent} />
            </View>
          </View>
        ) : (
          <View style={styles.brandMark}>
            <Brand size={68} />
          </View>
        )}

        <AppText style={styles.eyebrow}>NEW CONVERSATION</AppText>

        <AppText accessibilityRole="header" style={styles.title}>
          {title}
        </AppText>
        <AppText style={styles.description}>{description}</AppText>
      </Animated.View>

      {showSuggestions ? (
        <View style={styles.suggestions}>
          <AppText style={styles.suggestionsLabel}>START WITH A PROMPT</AppText>
          <View style={styles.deck}>
            {STARTER_SUGGESTIONS.map((prompt, index) => (
              <SuggestionRow
                key={prompt}
                prompt={prompt}
                index={index}
                last={index === STARTER_SUGGESTIONS.length - 1}
                onPress={() => onSuggestion(prompt)}
              />
            ))}
          </View>
          <AppText style={styles.suggestionsFoot}>Or write your own message below.</AppText>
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
      gap: spacing.xs,
    },
    iconRing: {
      alignItems: 'center',
      borderColor: colors.border,
      borderRadius: 39,
      borderWidth: StyleSheet.hairlineWidth,
      height: 78,
      justifyContent: 'center',
      marginBottom: spacing.xs,
      width: 78,
    },
    brandMark: {
      marginBottom: spacing.xs,
    },
    icon: {
      alignItems: 'center',
      backgroundColor: colors.surfaceAlt,
      borderRadius: 29,
      height: 58,
      justifyContent: 'center',
      width: 58,
    },
    eyebrow: {
      color: colors.textMuted,
      ...typography.overline,
      fontSize: 11,
      letterSpacing: 0.8,
      marginTop: 2,
    },
    title: {
      color: colors.text,
      fontFamily: fonts.serif,
      fontSize: 26,
      fontWeight: '600',
      letterSpacing: -0.4,
      lineHeight: 32,
      marginTop: 2,
      textAlign: 'center',
    },
    description: {
      color: colors.textMuted,
      ...typography.bodySmall,
      lineHeight: 20,
      maxWidth: 400,
      textAlign: 'center',
    },
    suggestions: {
      alignSelf: 'stretch',
      gap: spacing.xs,
      marginTop: spacing.md,
      maxWidth: 460,
      width: '100%',
    },
    suggestionsLabel: {
      color: colors.textFaint,
      ...typography.overline,
      paddingHorizontal: spacing.xs,
    },
    deck: {
      backgroundColor: colors.surface,
      borderColor: colors.border,
      borderRadius: radius.lg,
      borderWidth: StyleSheet.hairlineWidth,
      overflow: 'hidden',
    },
    suggestion: {
      alignItems: 'center',
      flexDirection: 'row',
      gap: spacing.sm,
      minHeight: 52,
      paddingHorizontal: spacing.md,
      paddingVertical: spacing.sm,
    },
    suggestionDivider: {
      borderBottomColor: colors.border,
      borderBottomWidth: StyleSheet.hairlineWidth,
    },
    suggestionPressed: {
      backgroundColor: colors.surfaceAlt,
    },
    suggestionIndex: {
      color: colors.textFaint,
      fontFamily: fonts.mono,
      fontSize: 11,
      letterSpacing: 0.6,
      width: 22,
    },
    suggestionText: {
      color: colors.text,
      flex: 1,
      fontSize: 14,
      lineHeight: 20,
    },
    suggestionsFoot: {
      color: colors.textFaint,
      ...typography.caption,
      marginTop: 2,
      textAlign: 'center',
    },
  });
