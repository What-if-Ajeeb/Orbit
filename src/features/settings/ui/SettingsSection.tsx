import type { PropsWithChildren, ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';
import { AppText } from '@/shared/ui/AppText';

import { useStyles, type AppTheme } from '@/shared/theme/context';
import { spacing, typography } from '@/shared/theme/theme';

type SettingsSectionProps = PropsWithChildren<{
  title: string;
  description?: string;
  action?: ReactNode;
}>;

/** Consistent section heading + body spacing for settings-style screens. */
export function SettingsSection({
  title,
  description,
  action,
  children,
}: SettingsSectionProps) {
  const styles = useStyles(makeStyles);

  return (
    <View style={styles.section}>
      <View style={styles.header}>
        <AppText accessibilityRole="header" style={styles.title}>
          {title}
        </AppText>
        {action}
      </View>
      {description ? <AppText style={styles.description}>{description}</AppText> : null}
      <View style={styles.body}>{children}</View>
    </View>
  );
}

const makeStyles = ({ colors }: AppTheme) =>
  StyleSheet.create({
    section: {
      gap: spacing.sm,
    },
    header: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      gap: spacing.md,
      minHeight: 28,
    },
    title: {
      flexShrink: 1,
      color: colors.text,
      ...typography.section,
    },
    description: {
      color: colors.textMuted,
      ...typography.bodySmall,
    },
    body: {
      gap: spacing.md,
    },
  });
