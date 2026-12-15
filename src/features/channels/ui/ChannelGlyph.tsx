import Ionicons from '@expo/vector-icons/Ionicons';
import { StyleSheet } from 'react-native';
import { AppText } from '@/shared/ui/AppText';

import { useAppTheme } from '@/shared/theme/context';
import { fonts } from '@/shared/theme/theme';

type ChannelGlyphProps = {
  /** A resolved Ionicons key. Unknown/missing icons fall back to "#". */
  icon?: keyof typeof Ionicons.glyphMap | null;
  size?: number;
  color?: string;
};

/**
 * The single channel mark used by chips, sidebar rows and sheets. Keeping the
 * fallback in one place means a channel without an icon always reads as "#",
 * never as a blank tile.
 */
export function ChannelGlyph({ icon, size = 18, color }: ChannelGlyphProps) {
  const { colors } = useAppTheme();
  const tint = color ?? colors.textMuted;

  if (icon) {
    return <Ionicons name={icon} size={size} color={tint} />;
  }

  return (
    <AppText
      accessibilityElementsHidden
      allowFontScaling={false}
      importantForAccessibility="no"
      style={[
        styles.hash,
        {
          color: tint,
          fontSize: size,
          lineHeight: size + 4,
          minWidth: size,
        },
      ]}
    >
      #
    </AppText>
  );
}

const styles = StyleSheet.create({
  hash: {
    fontFamily: fonts.serif,
    fontWeight: '600',
    textAlign: 'center',
  },
});
