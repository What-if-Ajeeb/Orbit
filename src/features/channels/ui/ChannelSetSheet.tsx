import Ionicons from '@expo/vector-icons/Ionicons';
import { useState } from 'react';
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useAppTheme, useStyles, type AppTheme } from '@/shared/theme/context';
import { useReducedMotion } from '@/shared/hooks/useReducedMotion';
import {
  CHANNEL_ICON_KEYS,
  CHANNEL_SET_NAME_MAX_LENGTH,
  channelNameKey,
  isReservedSetName,
  normalizeSetName,
  RESERVED_CHANNEL_SET_NAME,
  type ChannelIcon,
  type ChannelSet,
} from '@/engine/channels/index';
import { layout, radius, spacing, typography } from '@/shared/theme/theme';

export type ChannelSetEditorInput = {
  name: string;
  icon: ChannelIcon | null;
};

type ChannelSetSheetProps = {
  visible: boolean;
  mode: 'create' | 'edit';
  /** The set being renamed; omitted when creating. */
  channelSet?: ChannelSet | null;
  /** Active sets, used for the duplicate-name check. */
  sets?: readonly ChannelSet[];
  onClose: () => void;
  onSubmit: (input: ChannelSetEditorInput) => Promise<void>;
};

function SetGlyph({
  icon,
  size,
  color,
}: {
  icon: ChannelIcon | null;
  size: number;
  color: string;
}) {
  return (
    <Ionicons name={icon ?? 'albums-outline'} size={size} color={color} />
  );
}

function IconChoice({
  icon,
  selected,
  onPress,
}: {
  icon: ChannelIcon | null;
  selected: boolean;
  onPress: () => void;
}) {
  const { colors } = useAppTheme();
  const styles = useStyles(makeStyles);
  const label = icon
    ? `Use ${icon.replace('-outline', '').replace(/-/g, ' ')} icon`
    : 'Use no set icon';

  return (
    <Pressable
      accessibilityRole="radio"
      accessibilityLabel={label}
      accessibilityState={{ selected }}
      onPress={onPress}
      style={({ pressed }) => [
        styles.iconCell,
        selected && styles.iconCellSelected,
        pressed && styles.pressed,
      ]}
    >
      <SetGlyph
        icon={icon}
        size={20}
        color={selected ? colors.accent : colors.textMuted}
      />
    </Pressable>
  );
}

/**
 * Creates a set or renames an existing one. Kept as a sheet (never a route) so
 * the sidebar stays the single place where channel groups are managed.
 */
export function ChannelSetSheet({
  visible,
  mode,
  channelSet = null,
  sets = [],
  onClose,
  onSubmit,
}: ChannelSetSheetProps) {
  const { colors } = useAppTheme();
  const styles = useStyles(makeStyles);
  const insets = useSafeAreaInsets();
  const reducedMotion = useReducedMotion();
  const isEdit = mode === 'edit';

  const [name, setName] = useState(isEdit ? channelSet?.name ?? '' : '');
  const [icon, setIcon] = useState<ChannelIcon | null>(
    isEdit ? channelSet?.icon ?? null : null
  );
  const [focused, setFocused] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const normalizedName = normalizeSetName(name);
  const nameLength = Array.from(normalizedName).length;
  const lengthValid =
    nameLength >= 1 && nameLength <= CHANNEL_SET_NAME_MAX_LENGTH;
  const reserved = lengthValid && isReservedSetName(normalizedName);
  const duplicate =
    lengthValid &&
    sets.some(
      (entry) =>
        entry.id !== channelSet?.id &&
        channelNameKey(entry.name) === channelNameKey(normalizedName)
    );
  const canSubmit = lengthValid && !reserved && !duplicate && !saving;
  const title = isEdit ? 'Rename set' : 'New set';
  const actionLabel = isEdit ? 'Save' : 'Create';

  async function submit() {
    if (!canSubmit) {
      return;
    }

    setSaving(true);
    setError(null);

    try {
      await onSubmit({ name: normalizedName, icon: isEdit ? channelSet?.icon ?? null : icon });
      onClose();
    } catch (submitError) {
      setError(
        submitError instanceof Error
          ? submitError.message
          : 'The set could not be saved.'
      );
    } finally {
      setSaving(false);
    }
  }

  return (
    <Modal
      visible={visible}
      transparent
      animationType={reducedMotion ? 'none' : 'slide'}
      onRequestClose={onClose}
      accessibilityViewIsModal
    >
      <KeyboardAvoidingView
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        style={styles.overlay}
      >
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Dismiss set editor"
          onPress={onClose}
          style={StyleSheet.absoluteFill}
        />
        <View
          style={[
            styles.sheet,
            { paddingBottom: Math.max(insets.bottom, spacing.md) },
          ]}
        >
          <View style={styles.grabber} />

          <View style={styles.header}>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Cancel set editor"
              accessibilityState={{ disabled: saving }}
              disabled={saving}
              hitSlop={8}
              onPress={onClose}
              style={({ pressed }) => [styles.headerSide, pressed && styles.pressed]}
            >
              <Text style={styles.cancelLabel}>Cancel</Text>
            </Pressable>
            <Text accessibilityRole="header" numberOfLines={1} style={styles.title}>
              {title}
            </Text>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={isEdit ? 'Save set' : 'Create set'}
              accessibilityState={{ disabled: !canSubmit, busy: saving }}
              disabled={!canSubmit}
              hitSlop={8}
              onPress={() => void submit()}
              style={({ pressed }) => [
                styles.headerSide,
                styles.headerSideEnd,
                pressed && styles.pressed,
              ]}
            >
              {saving ? (
                <ActivityIndicator size="small" color={colors.accent} />
              ) : (
                <Text
                  style={[
                    styles.actionLabel,
                    !canSubmit && styles.actionLabelDisabled,
                  ]}
                >
                  {actionLabel}
                </Text>
              )}
            </Pressable>
          </View>

          <ScrollView
            keyboardShouldPersistTaps="handled"
            showsVerticalScrollIndicator={false}
            contentContainerStyle={styles.content}
          >
            <View style={styles.identity}>
              <View style={styles.heroTile}>
                <SetGlyph icon={icon} size={26} color={colors.accent} />
              </View>
              <Text style={styles.hint}>
                Sets group channels in the sidebar. Channels keep their own
                conversations when a set is renamed or removed.
              </Text>
            </View>

            <View>
              <View style={styles.labelRow}>
                <Text style={styles.fieldLabel}>Name</Text>
                <Text style={styles.counter}>
                  {nameLength}/{CHANNEL_SET_NAME_MAX_LENGTH}
                </Text>
              </View>
              <TextInput
                accessibilityLabel="Set name"
                autoCapitalize="sentences"
                autoCorrect
                autoFocus
                maxLength={CHANNEL_SET_NAME_MAX_LENGTH}
                onChangeText={(value) => {
                  setName(value);
                  setError(null);
                }}
                onFocus={() => setFocused(true)}
                onBlur={() => setFocused(false)}
                onSubmitEditing={() => void submit()}
                placeholder="Work"
                placeholderTextColor={colors.textFaint}
                returnKeyType="done"
                selectionColor={colors.accent}
                style={[
                  styles.input,
                  focused && styles.inputFocused,
                  (reserved || duplicate) && styles.inputInvalid,
                ]}
                value={name}
              />
              {reserved ? (
                <Text accessibilityRole="alert" style={styles.fieldError}>
                  “{RESERVED_CHANNEL_SET_NAME}” is reserved for all channels.
                </Text>
              ) : duplicate ? (
                <Text accessibilityRole="alert" style={styles.fieldError}>
                  A set named “{normalizedName}” already exists.
                </Text>
              ) : (
                <Text style={styles.fieldHint}>
                  1–{CHANNEL_SET_NAME_MAX_LENGTH} characters. Names are unique.
                </Text>
              )}
            </View>

            {isEdit ? null : (
              <View>
                <Text style={styles.fieldLabel}>Icon</Text>
                <Text style={styles.fieldHint}>
                  Optional. Sets without an icon use the stack mark.
                </Text>
                <View accessibilityRole="radiogroup" style={styles.iconGrid}>
                  <IconChoice
                    icon={null}
                    selected={icon === null}
                    onPress={() => setIcon(null)}
                  />
                  {CHANNEL_ICON_KEYS.map((key) => (
                    <IconChoice
                      key={key}
                      icon={key}
                      selected={icon === key}
                      onPress={() => setIcon(key)}
                    />
                  ))}
                </View>
              </View>
            )}

            {error ? (
              <Text accessibilityRole="alert" style={styles.error}>
                {error}
              </Text>
            ) : null}
          </ScrollView>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

const makeStyles = ({ colors }: AppTheme) =>
  StyleSheet.create({
    overlay: {
      flex: 1,
      justifyContent: 'flex-end',
      backgroundColor: 'rgba(0, 0, 0, 0.5)',
    },
    sheet: {
      maxHeight: '82%',
      gap: spacing.sm,
      borderTopLeftRadius: radius.xl,
      borderTopRightRadius: radius.xl,
      borderTopWidth: StyleSheet.hairlineWidth,
      borderColor: colors.border,
      backgroundColor: colors.background,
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
      minHeight: 48,
    },
    headerSide: {
      minWidth: 64,
      minHeight: layout.iconButton,
      justifyContent: 'center',
    },
    headerSideEnd: {
      alignItems: 'flex-end',
    },
    cancelLabel: {
      color: colors.textMuted,
      ...typography.body,
    },
    actionLabel: {
      color: colors.accent,
      ...typography.button,
    },
    actionLabelDisabled: {
      color: colors.textFaint,
    },
    title: {
      flex: 1,
      color: colors.text,
      ...typography.section,
      textAlign: 'center',
    },
    content: {
      gap: spacing.lg,
      paddingTop: spacing.sm,
      paddingBottom: spacing.md,
    },
    identity: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.md,
    },
    heroTile: {
      width: 56,
      height: 56,
      borderRadius: radius.lg,
      borderWidth: StyleSheet.hairlineWidth,
      borderColor: colors.border,
      backgroundColor: colors.accentSoft,
      alignItems: 'center',
      justifyContent: 'center',
    },
    hint: {
      flex: 1,
      color: colors.textFaint,
      ...typography.caption,
    },
    labelRow: {
      flexDirection: 'row',
      alignItems: 'baseline',
      justifyContent: 'space-between',
      marginBottom: spacing.xs,
    },
    fieldLabel: {
      color: colors.text,
      ...typography.bodySmall,
      fontWeight: '600',
    },
    counter: {
      color: colors.textFaint,
      ...typography.caption,
      fontVariant: ['tabular-nums'],
    },
    input: {
      minHeight: layout.touchTarget + 4,
      borderRadius: radius.md,
      borderWidth: StyleSheet.hairlineWidth,
      borderColor: colors.border,
      backgroundColor: colors.surface,
      color: colors.text,
      paddingHorizontal: spacing.md,
      ...typography.body,
    },
    inputFocused: {
      borderColor: colors.accent,
    },
    inputInvalid: {
      borderColor: colors.danger,
    },
    fieldHint: {
      color: colors.textFaint,
      ...typography.caption,
      marginTop: spacing.xs,
    },
    fieldError: {
      color: colors.danger,
      ...typography.caption,
      marginTop: spacing.xs,
    },
    iconGrid: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      gap: spacing.xs,
      marginTop: spacing.sm,
    },
    iconCell: {
      width: layout.iconButton,
      height: layout.iconButton,
      borderRadius: radius.md,
      borderWidth: StyleSheet.hairlineWidth,
      borderColor: colors.border,
      backgroundColor: colors.surface,
      alignItems: 'center',
      justifyContent: 'center',
    },
    iconCellSelected: {
      borderColor: colors.accent,
      backgroundColor: colors.accentSoft,
    },
    error: {
      color: colors.danger,
      ...typography.bodySmall,
    },
    pressed: {
      opacity: 0.72,
    },
  });
