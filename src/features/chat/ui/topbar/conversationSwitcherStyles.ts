import { StyleSheet } from 'react-native';

import type { AppTheme } from '@/shared/theme/context';
import { layout, radius, spacing } from '@/shared/theme/theme';

export const makeStyles = ({ colors, glass }: AppTheme) =>
  StyleSheet.create({
    host: {
      alignSelf: 'stretch',
      backgroundColor: glass.fill,
      gap: spacing.xs,
      maxHeight: '92%',
      minHeight: 320,
      paddingHorizontal: spacing.md,
      paddingTop: spacing.xs,
      width: '100%',
    },
    hostTablet: {
      alignSelf: 'center',
      borderRadius: radius.xl,
      maxWidth: 520,
      width: '100%',
    },
    handle: {
      alignSelf: 'center',
      backgroundColor: colors.border,
      borderRadius: 2,
      height: 4,
      marginBottom: spacing.xs,
      width: 36,
    },
    header: {
      alignItems: 'center',
      flexDirection: 'row',
      justifyContent: 'space-between',
      paddingBottom: spacing.xs,
    },
    headerTitle: {
      color: colors.text,
    },
    close: {
      alignItems: 'center',
      height: 44,
      justifyContent: 'center',
      width: 44,
    },
    scrollContent: {
      gap: 2,
      paddingBottom: spacing.sm,
    },
    section: {
      color: colors.textFaint,
      fontWeight: '700',
      paddingHorizontal: spacing.sm,
      paddingTop: spacing.sm,
    },
    row: {
      alignItems: 'center',
      borderColor: 'transparent',
      borderRadius: radius.md,
      borderWidth: StyleSheet.hairlineWidth,
      flexDirection: 'row',
      gap: spacing.sm,
      minHeight: 56,
      paddingHorizontal: spacing.sm,
      paddingVertical: 6,
    },
    rowSelected: {
      backgroundColor: colors.accentSoft,
      borderColor: colors.accent,
    },
    rowIcon: {
      alignItems: 'center',
      height: 32,
      justifyContent: 'center',
      width: 32,
    },
    rowText: {
      flex: 1,
      gap: 1,
      minWidth: 0,
    },
    rowTitle: {
      color: colors.text,
      fontWeight: '600',
    },
    rowSubtitle: {
      color: colors.textMuted,
    },
    unreadDot: {
      backgroundColor: colors.accent,
      borderRadius: 4,
      height: 8,
      width: 8,
    },
    runningDot: {
      backgroundColor: colors.textMuted,
      borderRadius: 4,
      height: 8,
      width: 8,
    },
    accent: {
      color: colors.accent,
    },
    modelRow: {
      alignItems: 'center',
      borderTopColor: colors.border,
      borderTopWidth: StyleSheet.hairlineWidth,
      flexDirection: 'row',
      gap: spacing.sm,
      minHeight: layout.touchTarget,
      paddingHorizontal: spacing.sm,
      paddingTop: spacing.xs,
    },
    modelText: {
      flex: 1,
      gap: 1,
      minWidth: 0,
    },
    modelLabel: {
      color: colors.textMuted,
    },
    modelValue: {
      color: colors.text,
      fontWeight: '600',
    },
    pressed: {
      opacity: 0.75,
    },
  });
