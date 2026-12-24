import { useEffect, useState } from 'react';
import { Animated, Easing, Image, View } from 'react-native';

import { palette } from '@/shared/theme/theme';
import { useReducedMotion } from '@/shared/hooks/useReducedMotion';

const BODY = require('../../../assets/brand/robot-body.png');
const EAR_LEFT = require('../../../assets/brand/robot-ear-left.png');
const EAR_RIGHT = require('../../../assets/brand/robot-ear-right.png');
const FOOT_LEFT = require('../../../assets/brand/robot-foot-left.png');
const FOOT_RIGHT = require('../../../assets/brand/robot-foot-right.png');
const DOT = require('../../../assets/brand/robot-dot.png');

const CANVAS = 338;
// Ear stems pivot where they meet the top of the head.
const EAR_LEFT_ORIGIN = `${((137 / CANVAS) * 100).toFixed(2)}% ${((108 / CANVAS) * 100).toFixed(2)}%`;
const EAR_RIGHT_ORIGIN = `${((193 / CANVAS) * 100).toFixed(2)}% ${((108 / CANVAS) * 100).toFixed(2)}%`;

const DOT_CORAL = palette.coral;
const DOT_AMBER = palette.warning;
const DOT_ROSE = palette.danger;

export type RobotMarkProps = {
  size?: number;
  /** Speeds up the micro-motion while the agent is working. */
  active?: boolean;
};

/**
 * Bare ORBIT robot mark composed from independent layers so the ears, feet and
 * center dot can animate while keeping the original artwork pixel-identical.
 */
export function RobotMark({ size = 44, active = false }: RobotMarkProps) {
  const reducedMotion = useReducedMotion();
  const [earLeft] = useState(() => new Animated.Value(0));
  const [earRight] = useState(() => new Animated.Value(0));
  const [footLeft] = useState(() => new Animated.Value(0));
  const [footRight] = useState(() => new Animated.Value(0));
  const [dotAmber] = useState(() => new Animated.Value(0));
  const [dotRose] = useState(() => new Animated.Value(0));

  useEffect(() => {
    if (reducedMotion) {
      earLeft.setValue(0);
      earRight.setValue(0);
      return;
    }

    const twitch = (value: Animated.Value) =>
      Animated.sequence([
        Animated.timing(value, {
          toValue: 1,
          duration: 150,
          easing: Easing.out(Easing.quad),
          useNativeDriver: true,
        }),
        Animated.timing(value, {
          toValue: -0.4,
          duration: 190,
          easing: Easing.inOut(Easing.ease),
          useNativeDriver: true,
        }),
        Animated.timing(value, {
          toValue: 0,
          duration: 160,
          easing: Easing.out(Easing.quad),
          useNativeDriver: true,
        }),
      ]);

    const loop = Animated.loop(
      Animated.sequence([
        Animated.delay(active ? 900 : 2300),
        twitch(earLeft),
        Animated.delay(active ? 450 : 900),
        twitch(earRight),
        Animated.delay(active ? 800 : 1700),
      ])
    );

    loop.start();

    return () => {
      loop.stop();
      earLeft.setValue(0);
      earRight.setValue(0);
    };
  }, [active, earLeft, earRight, reducedMotion]);

  useEffect(() => {
    if (reducedMotion) {
      footLeft.setValue(0);
      footRight.setValue(0);
      return;
    }

    const tap = (value: Animated.Value) =>
      Animated.sequence([
        Animated.timing(value, {
          toValue: 1,
          duration: 140,
          easing: Easing.out(Easing.quad),
          useNativeDriver: true,
        }),
        Animated.timing(value, {
          toValue: 0,
          duration: 180,
          easing: Easing.in(Easing.quad),
          useNativeDriver: true,
        }),
      ]);

    const loop = Animated.loop(
      Animated.sequence([
        Animated.delay(active ? 500 : 1500),
        tap(footLeft),
        Animated.delay(140),
        tap(footRight),
        Animated.delay(active ? 700 : 1900),
      ])
    );

    loop.start();

    return () => {
      loop.stop();
      footLeft.setValue(0);
      footRight.setValue(0);
    };
  }, [active, footLeft, footRight, reducedMotion]);

  useEffect(() => {
    if (reducedMotion) {
      dotAmber.setValue(0);
      dotRose.setValue(0);
      return;
    }

    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(dotAmber, {
          toValue: 1,
          duration: 900,
          easing: Easing.inOut(Easing.ease),
          useNativeDriver: true,
        }),
        Animated.delay(active ? 900 : 1700),
        Animated.timing(dotRose, {
          toValue: 1,
          duration: 900,
          easing: Easing.inOut(Easing.ease),
          useNativeDriver: true,
        }),
        Animated.delay(active ? 900 : 1700),
        // Hidden under the fully opaque rose layer; no visible jump.
        Animated.timing(dotAmber, {
          toValue: 0,
          duration: 1,
          useNativeDriver: true,
        }),
        Animated.delay(250),
        Animated.timing(dotRose, {
          toValue: 0,
          duration: 900,
          easing: Easing.inOut(Easing.ease),
          useNativeDriver: true,
        }),
        Animated.delay(active ? 700 : 1400),
      ])
    );

    loop.start();

    return () => {
      loop.stop();
      dotAmber.setValue(0);
      dotRose.setValue(0);
    };
  }, [active, dotAmber, dotRose, reducedMotion]);

  const earLeftRotate = earLeft.interpolate({
    inputRange: [-1, 1],
    outputRange: ['4deg', '-4deg'],
  });
  const earRightRotate = earRight.interpolate({
    inputRange: [-1, 1],
    outputRange: ['-4deg', '4deg'],
  });
  const footLift = Math.max(1.2, size * 0.032);
  const leftFootLift = footLeft.interpolate({
    inputRange: [0, 1],
    outputRange: [0, -footLift],
  });
  const rightFootLift = footRight.interpolate({
    inputRange: [0, 1],
    outputRange: [0, -footLift],
  });

  const layer = { position: 'absolute' as const, top: 0, left: 0, width: size, height: size };

  return (
    <View
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      style={{ width: size, height: size }}
      testID="robot-mark"
    >
      <Animated.Image
        resizeMode="contain"
        source={FOOT_LEFT}
        style={[layer, { transform: [{ translateY: leftFootLift }] }]}
        testID="robot-foot-left"
      />
      <Animated.Image
        resizeMode="contain"
        source={FOOT_RIGHT}
        style={[layer, { transform: [{ translateY: rightFootLift }] }]}
        testID="robot-foot-right"
      />
      <Image resizeMode="contain" source={BODY} style={layer} testID="robot-body" />
      <Image
        resizeMode="contain"
        source={DOT}
        style={layer}
        testID="robot-dot-coral"
        tintColor={DOT_CORAL}
      />
      <Animated.Image
        resizeMode="contain"
        source={DOT}
        style={[layer, { opacity: dotAmber }]}
        testID="robot-dot-amber"
        tintColor={DOT_AMBER}
      />
      <Animated.Image
        resizeMode="contain"
        source={DOT}
        style={[layer, { opacity: dotRose }]}
        testID="robot-dot-rose"
        tintColor={DOT_ROSE}
      />
      <Animated.Image
        resizeMode="contain"
        source={EAR_LEFT}
        style={[
          layer,
          {
            transformOrigin: EAR_LEFT_ORIGIN,
            transform: [{ rotate: earLeftRotate }],
          },
        ]}
        testID="robot-ear-left"
      />
      <Animated.Image
        resizeMode="contain"
        source={EAR_RIGHT}
        style={[
          layer,
          {
            transformOrigin: EAR_RIGHT_ORIGIN,
            transform: [{ rotate: earRightRotate }],
          },
        ]}
        testID="robot-ear-right"
      />
    </View>
  );
}
