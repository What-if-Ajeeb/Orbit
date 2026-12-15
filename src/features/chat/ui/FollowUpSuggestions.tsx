import Ionicons from '@expo/vector-icons/Ionicons';
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { AppText } from '@/shared/ui/AppText';

import { useAppTheme, useStyles, type AppTheme } from '@/shared/theme/context';
import { layout, radius, spacing } from '@/shared/theme/theme';

type FollowUpSuggestionsProps = {
  suggestions: string[];
  onSuggestion: (prompt: string) => void;
};

/** Quiet, horizontal follow-up chips shown only under a completed reply. */
export function FollowUpSuggestions({ suggestions, onSuggestion }: FollowUpSuggestionsProps) {
  const { colors } = useAppTheme();
  const styles = useStyles(makeStyles);

  if (suggestions.length === 0) return null;

  return (
    <View style={styles.container}>
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        style={styles.scroll}
        testID="follow-up-suggestions"
      >
        {suggestions.map((prompt) => (
          <Pressable
            key={prompt}
            accessibilityLabel={`Suggested follow-up: ${prompt}`}
            accessibilityRole="button"
            onPress={() => onSuggestion(prompt)}
            style={({ pressed }) => [styles.chip, pressed && styles.pressed]}
          >
            <AppText allowFontScaling maxFontSizeMultiplier={1.5} style={styles.text}>
              {prompt}
            </AppText>
            <Ionicons name="arrow-up" size={12} color={colors.accent} />
          </Pressable>
        ))}
      </ScrollView>
    </View>
  );
}

const makeStyles = ({ colors }: AppTheme) =>
  StyleSheet.create({
    container: {
      maxWidth: '100%',
      minWidth: 0,
      paddingTop: 2,
    },
    scroll: {
      flexGrow: 0,
      maxWidth: '100%',
      minHeight: layout.iconButton + 4,
      minWidth: 0,
    },
    chip: {
      alignItems: 'center',
      backgroundColor: colors.surface,
      borderColor: colors.border,
      borderRadius: radius.pill,
      borderWidth: StyleSheet.hairlineWidth,
      flexDirection: 'row',
      gap: spacing.xs,
      marginRight: spacing.xs,
      minHeight: layout.iconButton,
      paddingHorizontal: spacing.sm,
    },
    text: {
      color: colors.textMuted,
      fontSize: 13,
      lineHeight: 18,
    },
    pressed: {
      opacity: 0.7,
    },
  });
