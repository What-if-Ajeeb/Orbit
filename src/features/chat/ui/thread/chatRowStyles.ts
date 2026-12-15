import { StyleSheet } from 'react-native';

import { spacing } from '@/shared/theme/theme';

export const makeChatRowStyles = () =>
  StyleSheet.create({
    row: {
      width: '100%',
      maxWidth: '100%',
      minWidth: 0,
      gap: spacing.sm,
    },
    // The list gap is 16; a same-sender run pulls the next row to a 4dp gap.
    rowTight: {
      marginTop: 4 - spacing.md,
    },
  });
