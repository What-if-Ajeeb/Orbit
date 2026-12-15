import type { ReactNode } from 'react';
import { StyleSheet, View, useWindowDimensions } from 'react-native';
import { AppText } from '@/shared/ui/AppText';

import { useStyles, type AppTheme } from '@/shared/theme/context';
import { fonts, spacing, typography } from '@/shared/theme/theme';

type OnboardingPageProps = {
  eyebrow?: string;
  title: string;
  description: string;
  visual?: ReactNode;
  children?: ReactNode;
  /** Center the copy for the welcome and ready pages. */
  centered?: boolean;
  /** Use a two-column layout on landscape tablets. */
  wide?: boolean;
};

/**
 * Shared page rhythm: illustration, eyebrow, serif headline, body copy, then
 * any page-specific preview. Content stays in one scroll area above the fixed
 * navigation.
 */
export function OnboardingPage({
  eyebrow,
  title,
  description,
  visual,
  children,
  centered = false,
  wide = false,
}: OnboardingPageProps) {
  const styles = useStyles(makeStyles);
  const { width, height } = useWindowDimensions();
  const compact = height < 720;
  const isWide = wide && width >= 760 && width > height;
  const titleSize = isWide ? 40 : compact ? 30 : 34;

  const copy = (
    <View style={[styles.copy, isWide && styles.copyWide, centered && styles.copyCentered]}>
      {eyebrow ? <AppText style={styles.eyebrow}>{eyebrow}</AppText> : null}
      <AppText
        accessibilityRole="header"
        style={[
          styles.title,
          { fontSize: titleSize, lineHeight: titleSize + 6 },
          centered && styles.centeredText,
        ]}
      >
        {title}
      </AppText>
      <AppText style={[styles.description, centered && styles.centeredText]}>{description}</AppText>
      {children ? <View style={styles.extra}>{children}</View> : null}
    </View>
  );

  if (isWide) {
    return (
      <View style={styles.wideRow}>
        {visual ? <View style={styles.wideVisual}>{visual}</View> : null}
        {copy}
      </View>
    );
  }

  return (
    <View style={[styles.column, centered && styles.columnCentered]}>
      {visual ? <View style={styles.visual}>{visual}</View> : null}
      {copy}
    </View>
  );
}

const makeStyles = ({ colors }: AppTheme) =>
  StyleSheet.create({
    column: {
      gap: spacing.lg,
      width: '100%',
    },
    columnCentered: {
      alignItems: 'center',
    },
    wideRow: {
      alignItems: 'center',
      flexDirection: 'row',
      gap: spacing.xl,
      width: '100%',
    },
    wideVisual: {
      flex: 0.9,
      minWidth: 0,
    },
    visual: {
      alignItems: 'center',
      width: '100%',
    },
    copy: {
      gap: spacing.sm,
      maxWidth: 480,
      width: '100%',
    },
    copyWide: {
      flex: 1,
    },
    copyCentered: {
      alignItems: 'center',
    },
    eyebrow: {
      color: colors.accent,
      ...typography.overline,
      textTransform: 'uppercase',
    },
    title: {
      color: colors.text,
      fontFamily: fonts.serif,
      fontWeight: '600',
      letterSpacing: -0.8,
    },
    description: {
      color: colors.textMuted,
      fontFamily: fonts.sans,
      fontSize: 15,
      lineHeight: 23,
      maxWidth: 460,
    },
    centeredText: {
      textAlign: 'center',
    },
    extra: {
      marginTop: spacing.md,
      width: '100%',
    },
  });
