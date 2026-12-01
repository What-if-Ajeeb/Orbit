import Ionicons from '@expo/vector-icons/Ionicons';
import { useState } from 'react';
import {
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

import { Button } from '@/components/Button';
import { useAppTheme, useStyles, type AppTheme } from '@/context/theme';
import { useReducedMotion } from '@/hooks/useReducedMotion';
import {
  CHANNEL_NAME_MAX_LENGTH,
  fitChannelName,
  normalizeChannelName,
  type Channel,
} from '@/lib/channels';
import { layout, radius, spacing, typography } from '@/theme';

import { useChannelPlugins, type ChannelPluginOption } from './useChannelPlugins';

type ChannelEditorSheetProps = {
  visible: boolean;
  mode: 'create' | 'rename';
  channel?: Channel | null;
  initialName?: string;
  initialPluginId?: string | null;
  onClose: () => void;
  onSubmit: (input: {
    name: string;
    pluginId: string | null;
  }) => Promise<void>;
};

function PluginChoice({
  option,
  selected,
  onPress,
}: {
  option: ChannelPluginOption | null;
  selected: boolean;
  onPress: () => void;
}) {
  const { colors } = useAppTheme();
  const styles = useStyles(makeStyles);

  return (
    <Pressable
      accessibilityRole="radio"
      accessibilityLabel={option ? `Use ${option.name}` : 'Do not use a plugin'}
      accessibilityState={{ selected }}
      onPress={onPress}
      style={({ pressed }) => [
        styles.pluginRow,
        selected && styles.pluginRowSelected,
        pressed && styles.pressed,
      ]}
    >
      <Ionicons
        name={option ? option.icon : 'chatbubble-ellipses-outline'}
        size={19}
        color={selected ? colors.accent : colors.textMuted}
      />
      <View style={styles.pluginText}>
        <Text numberOfLines={1} style={styles.pluginName}>
          {option ? option.name : 'No plugin'}
        </Text>
        <Text numberOfLines={1} style={styles.pluginHint}>
          {option ? option.id : 'A plain channel with no plugin icon'}
        </Text>
      </View>
      <Ionicons
        name={selected ? 'radio-button-on' : 'radio-button-off'}
        size={18}
        color={selected ? colors.accent : colors.textFaint}
      />
    </Pressable>
  );
}

/**
 * Creates a channel or renames an existing one. Names are normalized here so
 * the input matches the database constraint (1–40 characters, trimmed).
 */
export function ChannelEditorSheet({
  visible,
  mode,
  channel,
  initialName = '',
  initialPluginId = null,
  onClose,
  onSubmit,
}: ChannelEditorSheetProps) {
  const { colors } = useAppTheme();
  const styles = useStyles(makeStyles);
  const insets = useSafeAreaInsets();
  const reducedMotion = useReducedMotion();
  const plugins = useChannelPlugins();
  const [name, setName] = useState(initialName);
  const [pluginId, setPluginId] = useState<string | null>(
    mode === 'rename' ? channel?.pluginId ?? null : initialPluginId
  );
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const normalized = normalizeChannelName(name);
  const valid = normalized.length >= 1 && normalized.length <= CHANNEL_NAME_MAX_LENGTH;
  const title = mode === 'create' ? 'New channel' : 'Rename channel';

  async function submit() {
    if (!valid || saving) {
      return;
    }

    setSaving(true);
    setError(null);

    try {
      await onSubmit({
        name: fitChannelName(normalized),
        pluginId: mode === 'rename' ? channel?.pluginId ?? null : pluginId,
      });
      onClose();
    } catch (submitError) {
      setError(
        submitError instanceof Error
          ? submitError.message
          : 'The channel could not be saved.'
      );
    } finally {
      setSaving(false);
    }
  }

  return (
    <Modal
      visible={visible}
      animationType={reducedMotion ? 'none' : 'slide'}
      presentationStyle="pageSheet"
      onRequestClose={onClose}
      accessibilityViewIsModal
    >
      <KeyboardAvoidingView
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        style={styles.modal}
      >
        <View
          style={[
            styles.sheet,
            {
              paddingTop: insets.top + spacing.md,
              paddingBottom: Math.max(insets.bottom, spacing.md),
            },
          ]}
        >
          <View style={styles.header}>
            <View style={styles.headerText}>
              <Text style={styles.eyebrow}>CHANNELS</Text>
              <Text accessibilityRole="header" style={styles.title}>
                {title}
              </Text>
            </View>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Close channel editor"
              hitSlop={8}
              onPress={onClose}
              style={({ pressed }) => [styles.close, pressed && styles.pressed]}
            >
              <Ionicons name="close" size={20} color={colors.textMuted} />
            </Pressable>
          </View>

          <ScrollView
            keyboardShouldPersistTaps="handled"
            showsVerticalScrollIndicator={false}
            contentContainerStyle={styles.content}
          >
            <Text style={styles.fieldLabel}>Name</Text>
            <TextInput
              accessibilityLabel="Channel name"
              autoCapitalize="sentences"
              autoCorrect
              autoFocus={mode === 'create'}
              maxLength={CHANNEL_NAME_MAX_LENGTH}
              onChangeText={setName}
              onSubmitEditing={() => void submit()}
              placeholder="design"
              placeholderTextColor={colors.textFaint}
              returnKeyType="done"
              selectionColor={colors.accent}
              style={styles.input}
              value={name}
            />
            <Text style={styles.helper}>
              {normalized.length}/{CHANNEL_NAME_MAX_LENGTH} characters. Channel
              names are unique.
            </Text>

            {mode === 'create' ? (
              <>
                <Text style={styles.fieldLabel}>Plugin</Text>
                <Text style={styles.sectionHint}>
                  Adds the plugin icon and welcome context. It does not limit
                  which tools the agent can use.
                </Text>
                <View accessibilityRole="radiogroup" style={styles.pluginList}>
                  <PluginChoice
                    option={null}
                    selected={pluginId === null}
                    onPress={() => setPluginId(null)}
                  />
                  {plugins.map((option) => (
                    <PluginChoice
                      key={option.id}
                      option={option}
                      selected={pluginId === option.id}
                      onPress={() => setPluginId(option.id)}
                    />
                  ))}
                </View>
                {plugins.length === 0 ? (
                  <Text style={styles.emptyPlugins}>
                    No installed plugins yet. You can add one later.
                  </Text>
                ) : null}
              </>
            ) : null}

            {error ? (
              <Text accessibilityRole="alert" style={styles.error}>
                {error}
              </Text>
            ) : null}
          </ScrollView>

          <View style={styles.footer}>
            <Button label="Cancel" variant="secondary" onPress={onClose} style={styles.footerButton} />
            <Button
              label={mode === 'create' ? 'Create channel' : 'Save name'}
              loading={saving}
              disabled={!valid}
              onPress={() => void submit()}
              style={styles.footerButton}
            />
          </View>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

const makeStyles = ({ colors }: AppTheme) =>
  StyleSheet.create({
    modal: {
      flex: 1,
      backgroundColor: colors.background,
    },
    sheet: {
      flex: 1,
      paddingHorizontal: spacing.lg,
    },
    header: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.sm,
      paddingBottom: spacing.md,
    },
    headerText: {
      flex: 1,
      gap: 2,
    },
    eyebrow: {
      color: colors.textFaint,
      ...typography.overline,
    },
    title: {
      color: colors.text,
      ...typography.title,
    },
    close: {
      width: layout.iconButton,
      height: layout.iconButton,
      borderRadius: radius.pill,
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: colors.surface,
      borderWidth: StyleSheet.hairlineWidth,
      borderColor: colors.border,
    },
    content: {
      paddingBottom: spacing.lg,
    },
    fieldLabel: {
      color: colors.text,
      ...typography.bodySmall,
      fontWeight: '600',
      marginBottom: spacing.xs,
    },
    sectionHint: {
      color: colors.textMuted,
      ...typography.caption,
      marginBottom: spacing.sm,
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
    helper: {
      color: colors.textFaint,
      ...typography.caption,
      marginTop: spacing.xs,
      marginBottom: spacing.lg,
    },
    pluginList: {
      gap: 2,
      marginBottom: spacing.sm,
    },
    pluginRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.sm + 2,
      minHeight: layout.touchTarget,
      paddingHorizontal: spacing.sm + 2,
      borderRadius: radius.md,
    },
    pluginRowSelected: {
      backgroundColor: colors.accentSoft,
    },
    pluginText: {
      flex: 1,
      gap: 1,
    },
    pluginName: {
      color: colors.text,
      ...typography.body,
    },
    pluginHint: {
      color: colors.textFaint,
      ...typography.caption,
    },
    emptyPlugins: {
      color: colors.textFaint,
      ...typography.caption,
      marginBottom: spacing.sm,
    },
    error: {
      color: colors.danger,
      ...typography.bodySmall,
      marginTop: spacing.sm,
    },
    footer: {
      flexDirection: 'row',
      gap: spacing.sm,
      paddingTop: spacing.sm,
    },
    footerButton: {
      flex: 1,
    },
    pressed: {
      opacity: 0.72,
    },
  });
