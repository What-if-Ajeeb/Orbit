import { memo } from 'react';
import { Animated, Pressable } from 'react-native';

import { useEntrance, usePressScale } from '@/shared/hooks/useMotion';
import { useStyles } from '@/shared/theme/context';
import { AppText } from '@/shared/ui/AppText';

import { makeJumpToLatestStyles } from './jumpToLatestStyles';

export const JumpToLatest = memo(function JumpToLatest({ onPress }: { onPress: () => void }) {
  const styles = useStyles(makeJumpToLatestStyles);
  const entrance = useEntrance({ offsetY: 4, duration: 140 });
  const press = usePressScale(0.96);

  return (
    <Animated.View style={[styles.jumpButton, entrance]}>
      <Animated.View style={press.animatedStyle}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Jump to latest"
          onPress={onPress}
          onPressIn={press.onPressIn}
          onPressOut={press.onPressOut}
          style={styles.jumpInner}
        >
          <AppText style={styles.jumpText}>Jump to latest ↓</AppText>
        </Pressable>
      </Animated.View>
    </Animated.View>
  );
});
