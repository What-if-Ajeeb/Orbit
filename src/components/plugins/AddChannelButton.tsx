import Ionicons from '@expo/vector-icons/Ionicons';
import { useState } from 'react';
import { Alert, Pressable, StyleSheet } from 'react-native';

import { useChannels } from '@/context/channels';
import { useAppTheme, useStyles, type AppTheme } from '@/shared/theme/context';
import { layout, radius } from '@/shared/theme/theme';

type AddChannelButtonProps = {
  pluginId: string;
  label: string;
};

/**
 * Adds an installed plugin as a channel from the plugin list. The channel gets
 * the plugin icon and welcome context; it does not scope the agent toolset.
 */
export function AddChannelButton({ pluginId, label }: AddChannelButtonProps) {
  const { colors } = useAppTheme();
  const styles = useStyles(makeStyles);
  const { channels, createChannelForPlugin } = useChannels();
  const [busy, setBusy] = useState(false);
  const existing = channels.find((channel) => channel.pluginId === pluginId);

  async function addChannel() {
    if (busy) {
      return;
    }

    if (existing) {
      Alert.alert(
        'Channel already exists',
        `#${existing.name} already uses ${label}. Open it from the sidebar.`
      );
      return;
    }

    setBusy(true);

    try {
      await createChannelForPlugin(pluginId, label);
    } catch (error) {
      Alert.alert(
        'Could not add channel',
        error instanceof Error ? error.message : 'Please try again.'
      );
    } finally {
      setBusy(false);
    }
  }

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={
        existing ? `${label} is already a channel` : `Add ${label} as a channel`
      }
      accessibilityState={{ selected: Boolean(existing), busy, disabled: busy }}
      disabled={busy}
      hitSlop={8}
      onPress={() => void addChannel()}
      style={({ pressed }) => [
        styles.button,
        existing && styles.buttonAdded,
        pressed && styles.pressed,
        busy && styles.busy,
      ]}
    >
      <Ionicons
        name={
          existing
            ? 'checkmark-circle'
            : busy
              ? 'ellipsis-horizontal-circle-outline'
              : 'add-circle-outline'
        }
        size={18}
        color={existing ? colors.accent : colors.textMuted}
      />
    </Pressable>
  );
}

const makeStyles = ({ colors }: AppTheme) =>
  StyleSheet.create({
    button: {
      width: layout.iconButton,
      height: layout.iconButton,
      borderRadius: radius.pill,
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: colors.surfaceAlt,
      borderWidth: StyleSheet.hairlineWidth,
      borderColor: colors.border,
    },
    buttonAdded: {
      backgroundColor: colors.accentSoft,
      borderColor: colors.accentSoft,
    },
    pressed: {
      opacity: 0.72,
    },
    busy: {
      opacity: 0.6,
    },
  });
