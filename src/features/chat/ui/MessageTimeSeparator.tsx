import { memo } from 'react';
import { StyleSheet, View } from 'react-native';

import { useStyles } from '@/shared/theme/context';
import { AppText } from '@/shared/ui/AppText';
import { spacing } from '@/shared/theme/theme';

import { formatSeparator } from './messageTime';

/** Centered, muted time anchor. Renders nothing for an unknown time. */
export const MessageTimeSeparator = memo(function MessageTimeSeparator({
  createdAt,
}: {
  createdAt: number;
}) {
  const styles = useStyles(makeStyles);
  const label = formatSeparator(createdAt);

  if (!label) {
    return null;
  }

  return (
    <View accessibilityRole="text" style={styles.wrap}>
      <AppText variant="caption" tone="faint">
        {label}
      </AppText>
    </View>
  );
});

const makeStyles = () =>
  StyleSheet.create({
    wrap: {
      alignItems: 'center',
      paddingVertical: spacing.sm,
    },
  });
