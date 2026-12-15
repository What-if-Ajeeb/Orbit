import { memo } from 'react';
import { StyleSheet, View } from 'react-native';

const BARS = [0.45, 0.8, 1, 0.65, 0.35];

/** Five vertical bars; the voice-mode mark, not a heartbeat. */
export const WaveformIcon = memo(function WaveformIcon({
  color,
  size = 20,
}: {
  color: string;
  size?: number;
}) {
  return (
    <View style={[styles.row, { height: size }]} testID="waveform-icon">
      {BARS.map((ratio, index) => (
        <View
          key={index}
          style={[
            styles.bar,
            { backgroundColor: color, height: Math.max(3, size * ratio) },
          ]}
          testID="waveform-bar"
        />
      ))}
    </View>
  );
});

const styles = StyleSheet.create({
  row: {
    alignItems: 'center',
    flexDirection: 'row',
    gap: 2,
  },
  bar: {
    borderRadius: 2,
    width: 2,
  },
});
