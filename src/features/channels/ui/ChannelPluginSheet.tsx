import Ionicons from '@expo/vector-icons/Ionicons';
import { useState } from 'react';
import { ActivityIndicator, Modal, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { AppText } from '@/shared/ui/AppText';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useAppTheme, useStyles, type AppTheme } from '@/shared/theme/context';
import { useReducedMotion } from '@/shared/hooks/useReducedMotion';
import { layout, radius, spacing, typography } from '@/shared/theme/theme';

import { useChannelPlugins, type ChannelPluginOption } from '@/features/channels/ui/useChannelPlugins';

type ChannelPluginSheetProps = {
  visible: boolean;
  channelName: string;
  currentPluginId: string | null;
  onClose: () => void;
  onSelect: (pluginId: string | null) => Promise<void>;
};

function OptionRow({
  option,
  selected,
  busy,
  onPress,
}: {
  option: ChannelPluginOption | null;
  selected: boolean;
  busy: boolean;
  onPress: () => void;
}) {
  const { colors } = useAppTheme();
  const styles = useStyles(makeStyles);

  return (
    <Pressable
      accessibilityRole="radio"
      accessibilityLabel={option ? `Use ${option.name}` : 'Use no plugin'}
      accessibilityState={{ selected, disabled: busy }}
      disabled={busy}
      onPress={onPress}
      style={({ pressed }) => [
        styles.option,
        selected && styles.optionSelected,
        pressed && styles.pressed,
      ]}
    >
      <Ionicons
        name={option ? option.icon : 'chatbubble-ellipses-outline'}
        size={19}
        color={selected ? colors.accent : colors.textMuted}
      />
      <View style={styles.optionText}>
        <AppText numberOfLines={1} style={styles.optionName}>
          {option ? option.name : 'No plugin'}
        </AppText>
        <AppText numberOfLines={1} style={styles.optionHint}>
          {option ? option.id : 'A plain channel'}
        </AppText>
      </View>
      {busy && selected ? (
        <ActivityIndicator size="small" color={colors.accent} />
      ) : (
        <Ionicons
          name={selected ? 'checkmark-circle' : 'ellipse-outline'}
          size={19}
          color={selected ? colors.accent : colors.textFaint}
        />
      )}
    </Pressable>
  );
}

/** Picks the plugin label/icon/welcome context for an existing channel. */
export function ChannelPluginSheet({
  visible,
  channelName,
  currentPluginId,
  onClose,
  onSelect,
}: ChannelPluginSheetProps) {
  const { colors } = useAppTheme();
  const styles = useStyles(makeStyles);
  const insets = useSafeAreaInsets();
  const reducedMotion = useReducedMotion();
  const plugins = useChannelPlugins();
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function select(pluginId: string | null) {
    if (busyId !== null) {
      return;
    }

    setBusyId(pluginId ?? 'none');
    setError(null);

    try {
      await onSelect(pluginId);
      onClose();
    } catch (selectError) {
      setError(
        selectError instanceof Error
          ? selectError.message
          : 'The plugin could not be changed.'
      );
    } finally {
      setBusyId(null);
    }
  }

  return (
    <Modal
      visible={visible}
      transparent
      animationType={reducedMotion ? 'none' : 'fade'}
      onRequestClose={onClose}
      accessibilityViewIsModal
    >
      <View style={styles.overlay}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Close plugin picker"
          onPress={onClose}
          style={StyleSheet.absoluteFill}
        />
        <View
          style={[
            styles.card,
            { paddingBottom: Math.max(insets.bottom, spacing.md) },
          ]}
        >
          <View style={styles.grabber} />
          <View style={styles.header}>
            <View style={styles.headerText}>
              <AppText style={styles.eyebrow}>CHANGE PLUGIN</AppText>
              <AppText accessibilityRole="header" numberOfLines={1} style={styles.title}>
                {channelName}
              </AppText>
            </View>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Close plugin picker"
              hitSlop={8}
              onPress={onClose}
              style={({ pressed }) => [styles.close, pressed && styles.pressed]}
            >
              <Ionicons name="close" size={19} color={colors.textMuted} />
            </Pressable>
          </View>

          {error ? (
            <AppText accessibilityRole="alert" style={styles.error}>
              {error}
            </AppText>
          ) : null}

          <ScrollView
            style={styles.list}
            contentContainerStyle={styles.listContent}
            showsVerticalScrollIndicator={false}
          >
            <OptionRow
              option={null}
              selected={currentPluginId === null}
              busy={busyId !== null}
              onPress={() => void select(null)}
            />
            {plugins.map((option) => (
              <OptionRow
                key={option.id}
                option={option}
                selected={currentPluginId === option.id}
                busy={busyId !== null}
                onPress={() => void select(option.id)}
              />
            ))}
            {plugins.length === 0 ? (
              <AppText style={styles.empty}>No installed plugins available.</AppText>
            ) : null}
          </ScrollView>
        </View>
      </View>
    </Modal>
  );
}

const makeStyles = ({ colors }: AppTheme) =>
  StyleSheet.create({
    overlay: {
      flex: 1,
      justifyContent: 'flex-end',
      backgroundColor: 'rgba(0, 0, 0, 0.55)',
    },
    card: {
      maxHeight: '78%',
      backgroundColor: colors.background,
      borderTopLeftRadius: radius.xl,
      borderTopRightRadius: radius.xl,
      borderWidth: StyleSheet.hairlineWidth,
      borderBottomWidth: 0,
      borderColor: colors.border,
      paddingTop: spacing.xs,
      paddingHorizontal: spacing.md,
    },
    grabber: {
      alignSelf: 'center',
      width: 36,
      height: 4,
      borderRadius: 2,
      backgroundColor: colors.border,
      marginBottom: spacing.xs,
    },
    header: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.sm,
      paddingHorizontal: spacing.xs,
      paddingVertical: spacing.sm,
    },
    headerText: {
      flex: 1,
      gap: 1,
    },
    eyebrow: {
      color: colors.textFaint,
      ...typography.overline,
    },
    title: {
      color: colors.text,
      ...typography.section,
    },
    close: {
      width: layout.iconButton,
      height: layout.iconButton,
      alignItems: 'center',
      justifyContent: 'center',
    },
    list: {
      flexGrow: 0,
    },
    listContent: {
      paddingBottom: spacing.sm,
      gap: 2,
    },
    option: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.sm + 2,
      minHeight: layout.touchTarget,
      paddingHorizontal: spacing.sm + 2,
      borderRadius: radius.md,
    },
    optionSelected: {
      backgroundColor: colors.accentSoft,
    },
    optionText: {
      flex: 1,
      gap: 1,
    },
    optionName: {
      color: colors.text,
      ...typography.body,
    },
    optionHint: {
      color: colors.textFaint,
      ...typography.caption,
    },
    empty: {
      color: colors.textFaint,
      ...typography.bodySmall,
      padding: spacing.sm,
    },
    error: {
      color: colors.danger,
      ...typography.bodySmall,
      paddingHorizontal: spacing.sm + 2,
      paddingVertical: spacing.xs,
    },
    pressed: {
      opacity: 0.72,
    },
  });
