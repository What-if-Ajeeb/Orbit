import Ionicons from '@expo/vector-icons/Ionicons';
import { useState } from 'react';
import { ActivityIndicator, KeyboardAvoidingView, Modal, Platform, Pressable, ScrollView, StyleSheet, Switch, View } from 'react-native';
import { AppText } from '@/shared/ui/AppText';
import { AppTextInput } from '@/shared/ui/AppTextInput';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useChannels } from '@/features/channels/state/context';
import { useAppTheme, useStyles, type AppTheme } from '@/shared/theme/context';
import { useReducedMotion } from '@/shared/hooks/useReducedMotion';
import {
  CHANNEL_ICON_KEYS,
  CHANNEL_NAME_MAX_LENGTH,
  CHANNEL_PURPOSE_MAX_LENGTH,
  ChannelError,
  channelNameKey,
  fitChannelName,
  normalizeChannelName,
  normalizeChannelOwnerAgentId,
  normalizeChannelPurpose,
  type Channel,
  type ChannelIcon,
} from '@/engine/channels/index';
import { BUILT_IN_AGENTS, channelOwnerAgent } from '@/engine/permissions/agents';
import { fonts, layout, radius, spacing, typography } from '@/shared/theme/theme';

import {
  isMcpPluginId,
  mcpServerLabel,
} from '@/features/channels/ui/channelBinding';
import {
  pluginIcon,
  useChannelPlugins,
} from '@/features/channels/ui/useChannelPlugins';

type ChannelEditorInput = {
  name: string;
  icon: ChannelIcon | null;
  purpose: string | null;
  pluginId: string | null;
  ownerAgentId: string | null;
  onlyBoundPluginTools: boolean;
};

type ChannelEditorSheetProps = {
  visible: boolean;
  mode: 'create' | 'edit';
  channel?: Channel | null;
  initialName?: string;
  initialPluginId?: string | null;
  initialOwnerAgentId?: string | null;
  /** Opens the plugin picker immediately, e.g. from "Change plugin". */
  initialMoreOpen?: boolean;
  onClose: () => void;
  onSubmit: (input: ChannelEditorInput) => Promise<void>;
};

/**
 * The editor's single connection choice. It maps onto the two stored columns:
 * `agent` writes `owner_agent_id`, `plugin`/`mcp` write `plugin_id`.
 */
type ChannelBindingSelection =
  | { kind: 'none' }
  | { kind: 'agent'; id: string }
  | { kind: 'plugin'; id: string }
  | { kind: 'mcp'; id: string };

function ChannelGlyph({
  icon,
  size,
  color,
}: {
  icon: ChannelIcon | keyof typeof Ionicons.glyphMap | null;
  size: number;
  color: string;
}) {
  if (!icon) {
    return (
      <AppText
        allowFontScaling={false}
        style={{
          color,
          fontFamily: fonts.serif,
          fontSize: Math.round(size * 0.62),
          fontWeight: '600',
          lineHeight: Math.round(size * 0.8),
        }}
      >
        #
      </AppText>
    );
  }

  return <Ionicons name={icon} size={size} color={color} />;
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
    : 'Use no channel icon';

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
      <ChannelGlyph
        icon={icon}
        size={20}
        color={selected ? colors.accent : colors.textMuted}
      />
    </Pressable>
  );
}

function BindingChoice({
  icon,
  name,
  hint,
  accessibilityLabel,
  selected,
  onPress,
}: {
  icon: keyof typeof Ionicons.glyphMap;
  name: string;
  hint: string;
  accessibilityLabel: string;
  selected: boolean;
  onPress: () => void;
}) {
  const { colors } = useAppTheme();
  const styles = useStyles(makeStyles);

  return (
    <Pressable
      accessibilityRole="radio"
      accessibilityLabel={accessibilityLabel}
      accessibilityState={{ selected }}
      onPress={onPress}
      style={({ pressed }) => [
        styles.pluginRow,
        selected && styles.pluginRowSelected,
        pressed && styles.pressed,
      ]}
    >
      <Ionicons
        name={icon}
        size={19}
        color={selected ? colors.accent : colors.textMuted}
      />
      <View style={styles.pluginText}>
        <AppText numberOfLines={1} style={styles.pluginName}>
          {name}
        </AppText>
        <AppText numberOfLines={1} style={styles.pluginHint}>
          {hint}
        </AppText>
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
 * Creates or edits a channel. The sheet owns local validation for a fast
 * disabled state; the SQLite store remains the final guard for uniqueness.
 */
export function ChannelEditorSheet({
  visible,
  mode,
  channel = null,
  initialName = '',
  initialPluginId = null,
  initialOwnerAgentId = null,
  initialMoreOpen = false,
  onClose,
  onSubmit,
}: ChannelEditorSheetProps) {
  const { colors } = useAppTheme();
  const styles = useStyles(makeStyles);
  const insets = useSafeAreaInsets();
  const reducedMotion = useReducedMotion();
  const plugins = useChannelPlugins();
  const { channels } = useChannels();

  const [name, setName] = useState(
    mode === 'edit' ? channel?.name ?? '' : initialName
  );
  const [icon, setIcon] = useState<ChannelIcon | null>(
    mode === 'edit' ? channel?.icon ?? null : null
  );
  const [purpose, setPurpose] = useState(
    mode === 'edit' ? channel?.purpose ?? '' : ''
  );
  const [binding, setBinding] = useState<ChannelBindingSelection>(() => {
    const ownerAgentId = normalizeChannelOwnerAgentId(
      mode === 'edit' ? channel?.ownerAgentId : initialOwnerAgentId
    );

    if (ownerAgentId) {
      return { kind: 'agent', id: ownerAgentId };
    }

    const pluginId = mode === 'edit' ? channel?.pluginId ?? null : initialPluginId;

    if (pluginId) {
      return { kind: isMcpPluginId(pluginId) ? 'mcp' : 'plugin', id: pluginId };
    }

    return { kind: 'none' };
  });
  const [onlyBoundPluginTools, setOnlyBoundPluginTools] = useState(
    mode === 'edit' ? channel?.onlyBoundPluginTools === true : false
  );
  const [iconsOpen, setIconsOpen] = useState(false);
  const [moreOpen, setMoreOpen] = useState(initialMoreOpen);
  const [focused, setFocused] = useState<'name' | 'purpose' | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [nameError, setNameError] = useState<string | null>(null);

  const isEdit = mode === 'edit';
  const normalizedName = normalizeChannelName(name);
  const nameLength = Array.from(normalizedName).length;
  const lengthValid =
    nameLength >= 1 && nameLength <= CHANNEL_NAME_MAX_LENGTH;
  const duplicate =
    lengthValid &&
    channels.some(
      (entry) =>
        entry.id !== channel?.id &&
        channelNameKey(entry.name) === channelNameKey(normalizedName)
    );
  const canSubmit = lengthValid && !duplicate && !saving;
  const pluginId =
    binding.kind === 'plugin' || binding.kind === 'mcp' ? binding.id : null;
  const ownerAgentId = binding.kind === 'agent' ? binding.id : null;
  const selectedPlugin =
    plugins.find((option) => option.id === pluginId) ?? null;
  const selectedOwnerAgent = ownerAgentId
    ? channelOwnerAgent(ownerAgentId)
    : null;
  const selectedBindingName =
    selectedOwnerAgent?.name ??
    selectedPlugin?.name ??
    (pluginId ? mcpServerLabel(pluginId) : null);
  const pluginOptions = plugins.filter((option) => !isMcpPluginId(option.id));
  const mcpOptions = plugins.filter((option) => isMcpPluginId(option.id));
  const heroIcon = icon ?? selectedPlugin?.icon ?? null;
  const title = isEdit ? 'Edit channel' : 'New channel';
  const actionLabel = isEdit ? 'Save' : 'Create';

  function toggleIcons() {
    setIconsOpen((open) => !open);
  }

  function toggleMore() {
    setMoreOpen((open) => !open);
  }

  async function submit() {
    if (!canSubmit) {
      return;
    }

    setSaving(true);
    setError(null);
    setNameError(null);

    try {
      await onSubmit({
        name: fitChannelName(normalizedName),
        icon,
        purpose: normalizeChannelPurpose(purpose),
        pluginId,
        ownerAgentId: normalizeChannelOwnerAgentId(ownerAgentId),
        onlyBoundPluginTools: pluginId ? onlyBoundPluginTools : false,
      });
      onClose();
    } catch (submitError) {
      const message =
        submitError instanceof Error
          ? submitError.message
          : 'The channel could not be saved.';

      if (
        submitError instanceof ChannelError &&
        submitError.code === 'name-taken'
      ) {
        setNameError(message);
      } else {
        setError(message);
      }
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
              paddingTop: insets.top,
              paddingBottom: Math.max(insets.bottom, spacing.sm),
            },
          ]}
        >
          <View style={styles.header}>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Cancel channel editor"
              accessibilityState={{ disabled: saving }}
              disabled={saving}
              hitSlop={8}
              onPress={onClose}
              style={({ pressed }) => [styles.headerSide, pressed && styles.pressed]}
            >
              <AppText style={styles.cancelLabel}>Cancel</AppText>
            </Pressable>

            <AppText
              accessibilityRole="header"
              numberOfLines={1}
              style={styles.title}
            >
              {title}
            </AppText>

            <Pressable
              accessibilityRole="button"
              accessibilityLabel={isEdit ? 'Save channel' : 'Create channel'}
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
                <AppText
                  style={[
                    styles.actionLabel,
                    !canSubmit && styles.actionLabelDisabled,
                  ]}
                >
                  {actionLabel}
                </AppText>
              )}
            </Pressable>
          </View>

          <ScrollView
            keyboardShouldPersistTaps="handled"
            showsVerticalScrollIndicator={false}
            contentContainerStyle={styles.content}
          >
            <View style={styles.identity}>
              <View style={[styles.heroTile, iconsOpen && styles.heroTileOpen]}>
                <ChannelGlyph icon={heroIcon} size={28} color={colors.accent} />
              </View>

              <View style={styles.identityText}>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={
                    iconsOpen ? 'Hide icon choices' : 'Change channel icon'
                  }
                  accessibilityState={{ expanded: iconsOpen }}
                  hitSlop={6}
                  onPress={toggleIcons}
                  style={({ pressed }) => [
                    styles.changeIconRow,
                    pressed && styles.pressed,
                  ]}
                >
                  <AppText style={styles.changeIconLabel}>
                    {iconsOpen ? 'Hide icons' : 'Change icon'}
                  </AppText>
                  <Ionicons
                    name={iconsOpen ? 'chevron-up' : 'chevron-down'}
                    size={15}
                    color={colors.accent}
                  />
                </Pressable>
                <AppText style={styles.identityHint}>
                  {icon
                    ? 'Your icon is used across this channel.'
                    : 'No icon falls back to the plugin icon, then #.'}
                </AppText>
              </View>
            </View>

            {iconsOpen ? (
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
            ) : null}

            <View style={styles.fields}>
              <View>
                <View style={styles.labelRow}>
                  <AppText style={styles.fieldLabel}>Name</AppText>
                  <AppText style={styles.counter}>
                    {nameLength}/{CHANNEL_NAME_MAX_LENGTH}
                  </AppText>
                </View>
                <AppTextInput
                  accessibilityLabel="Channel name"
                  autoCapitalize="sentences"
                  autoCorrect
                  autoFocus={!isEdit}
                  maxLength={CHANNEL_NAME_MAX_LENGTH}
                  onChangeText={(value) => {
                    setName(value);
                    setNameError(null);
                  }}
                  onFocus={() => setFocused('name')}
                  onBlur={() => setFocused(null)}
                  onSubmitEditing={() => void submit()}
                  placeholder="Launch notes"
                  placeholderTextColor={colors.textFaint}
                  returnKeyType="done"
                  selectionColor={colors.accent}
                  style={[
                    styles.input,
                    styles.nameInput,
                    focused === 'name' && styles.inputFocused,
                    (duplicate || nameError) && styles.inputInvalid,
                  ]}
                  value={name}
                />
                {duplicate || nameError ? (
                  <AppText accessibilityRole="alert" style={styles.fieldError}>
                    {nameError ??
                      `A channel named “${normalizedName}” already exists.`}
                  </AppText>
                ) : (
                  <AppText style={styles.fieldHint}>
                    Names are unique and can be changed later.
                  </AppText>
                )}
              </View>

              <View>
                <View style={styles.labelRow}>
                  <AppText style={styles.fieldLabel}>Purpose</AppText>
                  <AppText style={styles.counter}>
                    {purpose.length}/{CHANNEL_PURPOSE_MAX_LENGTH}
                  </AppText>
                </View>
                <AppTextInput
                  accessibilityLabel="Channel purpose"
                  maxLength={CHANNEL_PURPOSE_MAX_LENGTH}
                  multiline
                  onChangeText={setPurpose}
                  onFocus={() => setFocused('purpose')}
                  onBlur={() => setFocused(null)}
                  placeholder="What should this channel help with?"
                  placeholderTextColor={colors.textFaint}
                  selectionColor={colors.accent}
                  style={[
                    styles.input,
                    styles.purposeInput,
                    focused === 'purpose' && styles.inputFocused,
                  ]}
                  textAlignVertical="top"
                  value={purpose}
                />
                <AppText style={styles.fieldHint}>
                  The agent reads this as background for this channel, not as an
                  instruction.
                </AppText>
              </View>
            </View>

            <View>
              <View style={styles.divider} />
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={
                  selectedBindingName
                    ? `Change connection, connected to ${selectedBindingName}`
                    : 'More channel options'
                }
                accessibilityState={{ expanded: moreOpen }}
                onPress={toggleMore}
                style={({ pressed }) => [
                  styles.moreRow,
                  pressed && styles.pressed,
                ]}
              >
                <AppText style={styles.moreLabel}>More</AppText>
                <AppText numberOfLines={1} style={styles.moreValue}>
                  {selectedBindingName ?? 'None'}
                </AppText>
                <Ionicons
                  name={moreOpen ? 'chevron-up' : 'chevron-down'}
                  size={16}
                  color={colors.textFaint}
                />
              </Pressable>

              {moreOpen ? (
                <View style={styles.moreContent}>
                  <AppText style={styles.fieldLabel}>Connect to</AppText>
                  <AppText style={styles.fieldHint}>
                    Pick one thing this channel works with. Choosing another
                    replaces it.
                  </AppText>
                  <View accessibilityRole="radiogroup" style={styles.pluginList}>
                    <BindingChoice
                      icon="remove-circle-outline"
                      name="None"
                      hint="No agent or plugin is bound"
                      accessibilityLabel="Connect to nothing"
                      selected={binding.kind === 'none'}
                      onPress={() => setBinding({ kind: 'none' })}
                    />

                    <AppText style={[styles.fieldLabel, styles.sectionSpacing]}>
                      Agents
                    </AppText>
                    {BUILT_IN_AGENTS.filter((agent) => agent.role !== 'master').map(
                      (agent) => (
                        <BindingChoice
                          key={agent.id}
                          icon={pluginIcon(agent.icon)}
                          name={agent.name}
                          hint={agent.description}
                          accessibilityLabel={`Connect to ${agent.name}`}
                          selected={binding.kind === 'agent' && binding.id === agent.id}
                          onPress={() => setBinding({ kind: 'agent', id: agent.id })}
                        />
                      )
                    )}

                    <AppText style={[styles.fieldLabel, styles.sectionSpacing]}>
                      Plugins
                    </AppText>
                    {pluginOptions.map((option) => (
                      <BindingChoice
                        key={option.id}
                        icon={option.icon}
                        name={option.name}
                        hint={option.id}
                        accessibilityLabel={`Connect to ${option.name}`}
                        selected={binding.kind === 'plugin' && binding.id === option.id}
                        onPress={() => setBinding({ kind: 'plugin', id: option.id })}
                      />
                    ))}
                    {pluginOptions.length === 0 ? (
                      <AppText style={styles.emptyPlugins}>
                        No installed plugins yet. You can add one later.
                      </AppText>
                    ) : null}

                    {mcpOptions.length > 0 ? (
                      <>
                        <AppText style={[styles.fieldLabel, styles.sectionSpacing]}>
                          MCP servers
                        </AppText>
                        {mcpOptions.map((option) => (
                          <BindingChoice
                            key={option.id}
                            icon={option.icon}
                            name={option.name}
                            hint={option.id}
                            accessibilityLabel={`Connect to ${option.name}`}
                            selected={binding.kind === 'mcp' && binding.id === option.id}
                            onPress={() => setBinding({ kind: 'mcp', id: option.id })}
                          />
                        ))}
                      </>
                    ) : null}
                  </View>
                  {pluginId ? (
                    <View style={styles.scopeRow}>
                      <View style={styles.scopeIcon}>
                        <Ionicons
                          name="lock-closed-outline"
                          size={19}
                          color={colors.textMuted}
                        />
                      </View>
                      <View style={styles.scopeText}>
                        <AppText style={styles.scopeLabel}>
                          Only this plugin&apos;s tools
                        </AppText>
                        <AppText style={styles.scopeHint}>
                          Keeps the agent to {selectedBindingName ?? 'this plugin'} plus
                          core actions. Permissions still apply.
                        </AppText>
                      </View>
                      <Switch
                        accessibilityLabel="Only this plugin's tools"
                        accessibilityHint="Limits this channel to the bound plugin and core actions"
                        value={onlyBoundPluginTools}
                        onValueChange={setOnlyBoundPluginTools}
                        trackColor={{
                          false: colors.surfaceAlt,
                          true: colors.accentSoft,
                        }}
                        thumbColor={onlyBoundPluginTools ? colors.accent : colors.textFaint}
                        ios_backgroundColor={colors.surfaceAlt}
                      />
                    </View>
                  ) : null}
                </View>
              ) : null}
            </View>

            {error ? (
              <AppText accessibilityRole="alert" style={styles.error}>
                {error}
              </AppText>
            ) : null}
          </ScrollView>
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
    },
    header: {
      flexDirection: 'row',
      alignItems: 'center',
      minHeight: 52,
      paddingHorizontal: spacing.lg,
      paddingVertical: spacing.sm,
      borderBottomWidth: StyleSheet.hairlineWidth,
      borderBottomColor: colors.border,
    },
    headerSide: {
      minWidth: 68,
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
      fontFamily: fonts.semibold,
      fontSize: 15,
      fontWeight: '600',
    },
    actionLabelDisabled: {
      color: colors.textFaint,
    },
    title: {
      flex: 1,
      color: colors.text,
      fontFamily: fonts.serif,
      fontSize: 20,
      fontWeight: '600',
      letterSpacing: -0.2,
      textAlign: 'center',
    },
    content: {
      width: '100%',
      maxWidth: 560,
      alignSelf: 'center',
      paddingHorizontal: spacing.lg,
      paddingTop: spacing.lg,
      paddingBottom: spacing.xl,
      gap: spacing.lg,
    },
    identity: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.md,
    },
    heroTile: {
      width: 72,
      height: 72,
      borderRadius: radius.lg,
      borderWidth: StyleSheet.hairlineWidth,
      borderColor: colors.border,
      backgroundColor: colors.surfaceAlt,
      alignItems: 'center',
      justifyContent: 'center',
    },
    heroTileOpen: {
      borderColor: colors.accent,
      backgroundColor: colors.accentSoft,
    },
    identityText: {
      flex: 1,
      gap: 3,
    },
    changeIconRow: {
      flexDirection: 'row',
      alignItems: 'center',
      alignSelf: 'flex-start',
      gap: 3,
      minHeight: 28,
    },
    changeIconLabel: {
      color: colors.accent,
      ...typography.bodySmall,
      fontWeight: '600',
    },
    identityHint: {
      color: colors.textFaint,
      ...typography.caption,
    },
    iconGrid: {
      width: '100%',
      maxWidth: 360,
      alignSelf: 'center',
      flexDirection: 'row',
      flexWrap: 'wrap',
      justifyContent: 'space-between',
      rowGap: spacing.sm,
    },
    iconCell: {
      width: '18%',
      maxWidth: 56,
      minWidth: 44,
      aspectRatio: 1,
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
    fields: {
      gap: spacing.md + 2,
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
    sectionSpacing: {
      marginTop: spacing.md,
    },
    counter: {
      color: colors.textFaint,
      ...typography.caption,
      fontVariant: ['tabular-nums'],
    },
    input: {
      borderRadius: radius.md,
      borderWidth: StyleSheet.hairlineWidth,
      borderColor: colors.border,
      backgroundColor: colors.surface,
      color: colors.text,
      paddingHorizontal: spacing.md,
      ...typography.body,
    },
    nameInput: {
      minHeight: layout.touchTarget + 4,
      fontFamily: fonts.medium,
      fontSize: 16,
    },
    purposeInput: {
      minHeight: 104,
      paddingTop: spacing.sm + 2,
      paddingBottom: spacing.sm + 2,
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
    divider: {
      height: StyleSheet.hairlineWidth,
      backgroundColor: colors.border,
    },
    moreRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.sm,
      minHeight: layout.touchTarget + 4,
    },
    moreLabel: {
      flex: 1,
      color: colors.text,
      ...typography.bodySmall,
      fontWeight: '600',
    },
    moreValue: {
      maxWidth: '55%',
      color: colors.textMuted,
      ...typography.caption,
    },
    moreContent: {
      gap: spacing.xs,
      paddingBottom: spacing.sm,
    },
    pluginList: {
      gap: 2,
      marginTop: spacing.xs,
    },
    setList: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      gap: spacing.xs,
      marginTop: spacing.sm,
    },
    setChoice: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 5,
      minHeight: layout.iconButton,
      maxWidth: '100%',
      borderRadius: radius.pill,
      borderWidth: StyleSheet.hairlineWidth,
      borderColor: colors.border,
      backgroundColor: colors.surface,
      paddingHorizontal: spacing.sm + 2,
    },
    setChoiceSelected: {
      borderColor: colors.accent,
      backgroundColor: colors.accentSoft,
    },
    setChoiceLabel: {
      flexShrink: 1,
      color: colors.textMuted,
      ...typography.bodySmall,
    },
    setChoiceLabelSelected: {
      color: colors.accent,
      fontWeight: '600',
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
      marginTop: spacing.xs,
    },
    scopeRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.sm + 2,
      minHeight: layout.touchTarget,
      paddingHorizontal: spacing.sm + 2,
      paddingVertical: spacing.xs,
      marginTop: spacing.xs,
    },
    scopeIcon: {
      width: 28,
      alignItems: 'center',
      justifyContent: 'center',
    },
    scopeText: {
      flex: 1,
      gap: 1,
    },
    scopeLabel: {
      color: colors.text,
      ...typography.body,
    },
    scopeHint: {
      color: colors.textFaint,
      ...typography.caption,
    },
    error: {
      color: colors.danger,
      ...typography.bodySmall,
    },
    pressed: {
      opacity: 0.72,
    },
  });
