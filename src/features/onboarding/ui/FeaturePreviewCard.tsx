import type { LucideIcon } from 'lucide-react-native';
import { StyleSheet, View } from 'react-native';
import { AppText } from '@/shared/ui/AppText';

import { useAppTheme, useStyles, type AppTheme } from '@/shared/theme/context';
import { radius, spacing } from '@/shared/theme/theme';

type FeaturePreviewCardProps = {
  icon: LucideIcon;
  title: string;
  description?: string;
  accent?: boolean;
};

/** A compact icon + title + detail row used by the action and control pages. */
export function FeaturePreviewCard({
  icon: Icon,
  title,
  description,
  accent = false,
}: FeaturePreviewCardProps) {
  const { colors } = useAppTheme();
  const styles = useStyles(makeStyles);

  return (
    <View style={styles.row}>
      <View style={[styles.icon, accent && styles.iconAccent]}>
        <Icon
          size={17}
          color={accent ? colors.accent : colors.textMuted}
          strokeWidth={2}
        />
      </View>
      <View style={styles.copy}>
        <AppText style={styles.title}>{title}</AppText>
        {description ? <AppText style={styles.description}>{description}</AppText> : null}
      </View>
    </View>
  );
}

const makeStyles = ({ colors }: AppTheme) =>
  StyleSheet.create({
    row: {
      alignItems: 'flex-start',
      flexDirection: 'row',
      gap: spacing.sm + 2,
    },
    icon: {
      alignItems: 'center',
      backgroundColor: colors.surfaceAlt,
      borderRadius: radius.sm,
      height: 34,
      justifyContent: 'center',
      width: 34,
    },
    iconAccent: {
      backgroundColor: colors.accentSoft,
    },
    copy: {
      flex: 1,
      gap: 2,
      paddingTop: 1,
    },
    title: {
      color: colors.text,
      fontSize: 14,
      fontWeight: '600',
      lineHeight: 19,
    },
    description: {
      color: colors.textMuted,
      fontSize: 12,
      lineHeight: 17,
    },
  });
