import { Image, StyleSheet, View } from 'react-native';

import { useAppTheme } from '@/context/theme';
import { palette } from '@/theme';

const LOGO_MARK = require('../../assets/brand/logo-mark.png');

type BrandProps = {
  size?: number;
};

/**
 * The ORBIT robot-orbit mark on a dark, app-icon-like tile. The tile keeps the
 * logo's black interior intact on light surfaces and blends into the dark
 * theme, so the same artwork works everywhere.
 */
export function Brand({ size = 56 }: BrandProps) {
  const { colors } = useAppTheme();

  return (
    <View
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      style={[
        styles.tile,
        {
          width: size,
          height: size,
          borderRadius: Math.round(size * 0.24),
          borderColor: colors.border,
        },
      ]}
    >
      <Image
        resizeMode="contain"
        source={LOGO_MARK}
        style={{ width: size * 0.86, height: size * 0.86 }}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  tile: {
    alignItems: 'center',
    backgroundColor: palette.background,
    borderWidth: StyleSheet.hairlineWidth,
    justifyContent: 'center',
    overflow: 'hidden',
  },
});
