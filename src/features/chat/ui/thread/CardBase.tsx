import Ionicons from '@expo/vector-icons/Ionicons';
import { memo, type ReactNode } from 'react';
import {
  StyleSheet,
  View,
  type AccessibilityRole,
  type StyleProp,
  type ViewStyle,
} from 'react-native';

import { useAppTheme, useStyles, type AppTheme } from '@/shared/theme/context';
import { AppText } from '@/shared/ui/AppText';

import { cardRadius, space } from './layout';

export type CardVariant = 'default' | 'approval' | 'result' | 'error';

type CardHeader = {
  icon: keyof typeof Ionicons.glyphMap;
  title: string;
  subtitle?: string;
  actions?: ReactNode;
};

type CardBaseProps = {
  children: ReactNode;
  header?: CardHeader;
  footer?: ReactNode;
  variant?: CardVariant;
  testID?: string;
  style?: StyleProp<ViewStyle>;
  accessibilityLabel?: string;
  accessibilityRole?: AccessibilityRole;
  accessibilityLiveRegion?: 'none' | 'polite' | 'assertive';
  /** Outer padding; set 0 when the card content is edge-to-edge. */
  padding?: number;
  contentStyle?: StyleProp<ViewStyle>;
};

/** One surface for every card in the thread. */
export const CardBase = memo(function CardBase({
  children,
  header,
  footer,
  variant = 'default',
  testID,
  style,
  accessibilityLabel,
  accessibilityRole = 'summary',
  accessibilityLiveRegion,
  padding = space.lg,
  contentStyle,
}: CardBaseProps) {
  const { colors } = useAppTheme();
  const styles = useStyles(makeStyles);

  return (
    <View
      accessibilityLabel={accessibilityLabel}
      accessibilityLiveRegion={accessibilityLiveRegion}
      accessibilityRole={accessibilityRole}
      style={[styles.card, styles[variant], { padding }, style]}
      testID={testID}
    >
      {header ? (
        <View style={styles.header}>
          <View style={styles.icon}>
            <Ionicons name={header.icon} size={18} color={colors.accent} />
          </View>
          <View style={styles.headerCopy}>
            <AppText accessibilityRole="header" numberOfLines={2} style={styles.title} variant="bodySmall">
              {header.title}
            </AppText>
            {header.subtitle ? (
              <AppText numberOfLines={1} style={styles.subtitle} variant="caption">
                {header.subtitle}
              </AppText>
            ) : null}
          </View>
          {header.actions ? <View accessibilityRole="toolbar" style={styles.headerActions}>{header.actions}</View> : null}
        </View>
      ) : null}

      <View style={[styles.content, contentStyle]}>{children}</View>
      {footer ? <View accessibilityRole="toolbar" style={styles.footer}>{footer}</View> : null}
    </View>
  );
});

const makeStyles = ({ colors }: AppTheme) =>
  StyleSheet.create({
    card: {
      alignSelf: 'stretch',
      borderRadius: cardRadius,
      borderWidth: 1,
      gap: space.md,
      minWidth: 0,
      padding: space.lg,
    },
    default: {
      backgroundColor: colors.surface,
      borderColor: colors.border,
    },
    approval: {
      backgroundColor: colors.accentSoft,
      borderColor: colors.accent,
    },
    result: {
      backgroundColor: colors.successSoft,
      borderColor: colors.success,
    },
    error: {
      backgroundColor: colors.dangerSoft,
      borderColor: colors.danger,
    },
    header: {
      alignItems: 'center',
      flexDirection: 'row',
      gap: space.sm,
    },
    icon: {
      alignItems: 'center',
      backgroundColor: colors.surface,
      borderRadius: space.md,
      height: 34,
      justifyContent: 'center',
      width: 34,
    },
    headerCopy: {
      flex: 1,
      gap: 1,
      minWidth: 0,
    },
    title: {
      color: colors.text,
      fontWeight: '700',
    },
    subtitle: {
      color: colors.textMuted,
    },
    headerActions: {
      alignItems: 'center',
      flexDirection: 'row',
    },
    content: {
      gap: space.sm,
      minWidth: 0,
    },
    footer: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      gap: space.xs,
    },
  });
