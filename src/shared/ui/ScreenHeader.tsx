import { useStyles, type AppTheme } from '@/shared/theme/context';
import type { ReactNode } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { spacing, typography } from '@/shared/theme/theme';

type ScreenHeaderProps = {
  eyebrow?: string;
  title: string;
  subtitle?: string;
  right?: ReactNode;
};

/**
 * In-content page title for root screens. The floating app top bar owns the
 * menu/account controls; this block sits inside the scroll content like the
 * Claude Duet screen title.
 */
export function ScreenHeader({ eyebrow, title, subtitle, right }: ScreenHeaderProps) {
  const styles = useStyles(makeStyles);
  return (
    <View style={styles.row}>
      <View style={styles.textBlock}>
        {eyebrow ? <Text style={styles.eyebrow}>{eyebrow}</Text> : null}
        <Text accessibilityRole="header" style={styles.title}>
          {title}
        </Text>
        {subtitle ? <Text style={styles.subtitle}>{subtitle}</Text> : null}
      </View>
      {right ? <View style={styles.right}>{right}</View> : null}
    </View>
  );
}

const makeStyles = ({ colors }: AppTheme) =>
  StyleSheet.create({
    row: {
      flexDirection: 'row',
      alignItems: 'flex-start',
      justifyContent: 'space-between',
      gap: spacing.md,
    },
    right: {
      flexShrink: 0,
      paddingTop: spacing.xs,
    },
    textBlock: {
      flex: 1,
      gap: 4,
    },
    eyebrow: {
      color: colors.textMuted,
      fontFamily: typography.bodySmall.fontFamily,
      fontSize: 13,
      lineHeight: 18,
      fontWeight: '600',
    },
    title: {
      color: colors.text,
      ...typography.title,
    },
    subtitle: {
      color: colors.textMuted,
      ...typography.bodySmall,
    },
  });
