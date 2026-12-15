import { StyleSheet } from 'react-native';

import type { AppTheme } from '@/shared/theme/context';
import { layout, radius, spacing } from '@/shared/theme/theme';

export const makeJumpToLatestStyles = ({ colors }: AppTheme) =>
  StyleSheet.create({
    jumpButton: {
      alignSelf: 'center',
      backgroundColor: colors.surface,
      borderColor: colors.border,
      borderRadius: radius.pill,
      borderWidth: 1,
      bottom: spacing.md,
      position: 'absolute',
    },
    jumpInner: {
      minHeight: layout.touchTarget,
      justifyContent: 'center',
      paddingHorizontal: spacing.md,
    },
    jumpText: {
      color: colors.accent,
      fontSize: 13,
      fontWeight: '600',
    },
  });
