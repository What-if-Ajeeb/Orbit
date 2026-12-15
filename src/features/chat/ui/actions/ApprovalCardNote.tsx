import { StyleSheet, View } from 'react-native';
import { AppText } from '@/shared/ui/AppText';

import { useStyles, type AppTheme } from '@/shared/theme/context';
import { spacing } from '@/shared/theme/theme';

/**
 * The quiet AI disclosure that sits under an approval card. Orbit's own wording
 * and mark-free: it never borrows another product's copy.
 */
export function ApprovalCardNote() {
  const styles = useStyles(makeStyles);

  return (
    <View style={styles.row}>
      <AppText style={styles.text}>Orbit is AI and can make mistakes.</AppText>
    </View>
  );
}

const makeStyles = ({ colors }: AppTheme) =>
  StyleSheet.create({
    row: {
      flexDirection: 'row',
      alignItems: 'center',
      paddingTop: spacing.xs,
    },
    text: {
      color: colors.textFaint,
      fontSize: 11,
      lineHeight: 15,
    },
  });
