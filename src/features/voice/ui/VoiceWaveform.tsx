import { memo } from 'react';
import { StyleSheet, View } from 'react-native';

import { useAppTheme } from '@/shared/theme/context';

const SHAPE = [0.4, 0.75, 1, 0.6, 0.32];

/** Five live bars for the listening state; no animation loop of its own. */
export const VoiceWaveform = memo(function VoiceWaveform({
  level,
  active,
}: {
  level: number;
  active: boolean;
}) {
  const { colors } = useAppTheme();
  const strength = active ? Math.max(0.08, Math.min(1, level)) : 0.08;

  return (
    <View
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      style={styles.row}
      testID="voice-waveform"
    >
      {SHAPE.map((shape, index) => (
        <View
          key={index}
          style={[
            styles.bar,
            {
              backgroundColor: active ? colors.accent : colors.textFaint,
              height: 4 + strength * shape * 24,
            },
          ]}
        />
      ))}
    </View>
  );
});

const styles = StyleSheet.create({
  row: {
    alignItems: 'center',
    alignSelf: 'center',
    flexDirection: 'row',
    gap: 4,
    height: 32,
  },
  bar: {
    borderRadius: 2,
    width: 3,
  },
});
