import { Image, StyleSheet, View } from 'react-native';

const LOGO_MARK = require('../../../assets/brand/logo-mark.png');
const LOGO_ROBOT = require('../../../assets/brand/logo-robot.png');

type BrandProps = {
  size?: number;
  /** `robot` renders the bare robot mark without the orange orbit ring. */
  variant?: 'full' | 'robot';
};

/**
 * The ORBIT robot-orbit mark. It is rendered without a background tile so the
 * artwork sits directly on the current surface instead of carrying a black
 * square into light themes.
 */
export function Brand({ size = 56, variant = 'full' }: BrandProps) {
  return (
    <View
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      style={[styles.wrap, { width: size, height: size }]}
    >
      <Image
        resizeMode="contain"
        source={variant === 'robot' ? LOGO_ROBOT : LOGO_MARK}
        style={{ width: size, height: size }}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    alignItems: 'center',
    justifyContent: 'center',
  },
});
