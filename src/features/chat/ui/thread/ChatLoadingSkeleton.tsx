import { memo } from 'react';
import { StyleSheet, View } from 'react-native';

import { Skeleton } from '@/shared/ui/Skeleton';

import { space } from './layout';

export const ChatLoadingSkeleton = memo(function ChatLoadingSkeleton() {
  return (
    <View style={styles.wrap} testID="chat-loading-skeleton">
      <Skeleton height={44} radius={20} />
      <Skeleton height={72} radius={20} />
      <Skeleton height={44} radius={20} />
    </View>
  );
});

const styles = StyleSheet.create({
  wrap: {
    gap: space.md,
    paddingHorizontal: space.lg,
    paddingTop: space.lg,
  },
});
