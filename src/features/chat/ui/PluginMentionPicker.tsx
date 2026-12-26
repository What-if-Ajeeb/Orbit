import Ionicons from '@expo/vector-icons/Ionicons';
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';

import { pluginIcon } from '@/features/channels';
import type { PluginMentionCandidate } from '@/engine/plugins/mentions';
import { useAppTheme, useStyles, type AppTheme } from '@/shared/theme/context';
import { AppText } from '@/shared/ui/AppText';
import { radius, spacing } from '@/shared/theme/theme';

type PluginMentionPickerProps = {
  options: readonly PluginMentionCandidate[];
  onSelect: (option: PluginMentionCandidate) => void;
};

/** @ picker rows: plugin purpose plus whether the turn gets callable tools or guidance. */
export function PluginMentionPicker({
  options,
  onSelect,
}: PluginMentionPickerProps) {
  const { colors } = useAppTheme();
  const styles = useStyles(makeStyles);

  return (
    <View style={styles.container} testID="plugin-mention-picker">
      <AppText
        accessibilityRole="button"
        numberOfLines={1}
        style={styles.heading}
      >
        Tap a plugin to focus this turn with its @mention
      </AppText>
      <ScrollView
        accessibilityLabel="Plugins to mention"
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
        style={styles.list}
      >
        {options.map((option) => (
          <Pressable
            accessibilityHint={
              option.callableTools
                ? 'Focuses this turn on this plugin and its tools'
                : 'Adds this plugin description and guidance to this turn'
            }
            accessibilityLabel={`Use ${option.name}`}
            accessibilityRole="button"
            key={option.id}
            onPress={() => onSelect(option)}
            style={({ pressed }) => [styles.option, pressed && styles.pressed]}
          >
            <View style={styles.iconWrap}>
              <Ionicons
                name={pluginIcon(option.icon)}
                size={17}
                color={colors.accent}
              />
            </View>
            <View style={styles.copy}>
              <View style={styles.titleRow}>
                <AppText
                  allowFontScaling
                  maxFontSizeMultiplier={1.5}
                  numberOfLines={1}
                  style={styles.name}
                >
                  {option.name}
                </AppText>
                <AppText style={styles.kind}>
                  {option.callableTools ? 'Tools + focus' : 'Guidance'}
                </AppText>
              </View>
              <AppText
                allowFontScaling
                maxFontSizeMultiplier={1.5}
                numberOfLines={2}
                style={styles.description}
              >
                {option.description ||
                  (option.callableTools
                    ? 'Provides callable tools in chat.'
                    : 'Adds plugin metadata as guidance in chat.')}
              </AppText>
            </View>
          </Pressable>
        ))}
      </ScrollView>
      <AppText style={styles.footer}>
        @mention focuses the turn on a plugin. Guidance-only plugins never run code or
        claim an action happened.
      </AppText>
    </View>
  );
}

const makeStyles = ({ colors }: AppTheme) =>
  StyleSheet.create({
    container: {
      backgroundColor: colors.surface,
      borderColor: colors.border,
      borderRadius: radius.lg,
      borderWidth: StyleSheet.hairlineWidth,
      marginBottom: spacing.xs,
      padding: spacing.xs,
    },
    heading: {
      color: colors.textMuted,
      fontSize: 11,
      fontWeight: '600',
      paddingHorizontal: spacing.xs,
      paddingVertical: 2,
    },
    list: {
      maxHeight: 188,
    },
    option: {
      alignItems: 'center',
      borderRadius: radius.md,
      flexDirection: 'row',
      gap: spacing.sm,
      minHeight: 48,
      paddingHorizontal: spacing.xs,
      paddingVertical: 6,
    },
    iconWrap: {
      alignItems: 'center',
      backgroundColor: colors.accentSoft,
      borderRadius: radius.md,
      height: 32,
      justifyContent: 'center',
      width: 32,
    },
    copy: {
      flex: 1,
      gap: 2,
      minWidth: 0,
    },
    titleRow: {
      alignItems: 'center',
      flexDirection: 'row',
      gap: spacing.xs,
    },
    name: {
      color: colors.text,
      flexShrink: 1,
      fontSize: 13,
      fontWeight: '600',
    },
    kind: {
      color: colors.accent,
      fontSize: 10,
      fontWeight: '700',
      marginLeft: 'auto',
    },
    description: {
      color: colors.textMuted,
      fontSize: 11,
      lineHeight: 15,
    },
    footer: {
      color: colors.textFaint,
      fontSize: 10,
      lineHeight: 14,
      paddingHorizontal: spacing.xs,
      paddingTop: 2,
    },
    pressed: {
      opacity: 0.78,
    },
  });
