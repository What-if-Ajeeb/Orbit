import Ionicons from '@expo/vector-icons/Ionicons';
import { setStringAsync as copyToClipboard } from 'expo-clipboard';
import { router, useLocalSearchParams, type Href } from 'expo-router';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, KeyboardAvoidingView, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { AppText } from '@/shared/ui/AppText';
import { AppTextInput } from '@/shared/ui/AppTextInput';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Button } from '@/shared/ui/Button';
import { GlassBackdrop } from '@/shared/ui/GlassBackdrop';
import { GlassView } from '@/shared/ui/GlassView';
import { ScreenHeader } from '@/shared/ui/ScreenHeader';
import { SettingsSection } from '@/features/settings';
import { appTopBarHeight, RootTopBar } from '@/features/navigation';
import { TextField } from '@/shared/ui/TextField';
import {
  BuilderChipGroup,
  BuilderFeedback,
  BuilderInfo,
  BuilderJsonField,
  BuilderStepper,
  BuilderToggleRow,
  PLUGIN_PLATFORM_LOADING_MESSAGE,
  pluginChatHref,
  pluginChatMention,
  usePluginPlatform,
  usePluginSnapshot,
} from '@/features/plugins';
import { useAppTheme, useStyles, type AppTheme } from '@/shared/theme/context';
import {
  BUILDER_ICON_CHOICES,
  createBuilderAction,
  createEmptyDraft,
  parseJsonObject,
  parseSettingsArray,
  validateAndBuild,
  type BuilderAction,
  type BuilderDraft,
} from '@/engine/plugins/builder';
import {
  exportBuilderManifest,
  installBuilderDraft,
  prepareBuilderDraftForPublish,
  previewBuilderManifest,
} from '@/engine/plugins/builder-service';
import { loadBuilderDrafts } from '@/engine/plugins/builder-store';
import { pluginChatPrompt } from '@/engine/plugins/mentions';
import { PLUGIN_PERMISSION_META } from '@/engine/plugins/permissions';
import {
  PLUGIN_CAPABILITIES,
  PLUGIN_CATEGORIES,
  PLUGIN_PERMISSIONS,
  type PluginCapability,
  type PluginCategory,
  type PluginPermission,
} from '@/engine/plugins/types';
import { formatRelative } from '@/shared/utils/dates';
import { layout, radius, spacing, typography } from '@/shared/theme/theme';
import { editorText } from '@/engine/plugins/builder-editor';

const STEPS = ['Basic Info', 'Configuration', 'Actions & Tools', 'Save & Install'];

const CAPABILITY_LABELS: Record<PluginCapability, string> = {
  'ui.screens': 'Plugin screen',
  'ui.navigation': 'Navigation entry',
  'ui.widgets': 'Dashboard widgets',
  'ui.settings': 'Settings screen',
  'ui.toolbar': 'Toolbar actions',
  'ui.context-menu': 'Context menu',
  'tools.ai': 'Expose AI tools',
  'tools.mcp': 'MCP tools',
  'provider.llm': 'LLM provider',
  'storage.namespaced': 'Namespaced storage',
  'events.publish': 'Publish events',
  'events.subscribe': 'Subscribe to events',
  'automation.triggers': 'Automation triggers',
  'background.tasks': 'Background tasks',
  'integration.mcp': 'MCP integration',
  'ai.context': 'AI context',
};

const PERMISSION_CHOICES: { value: PluginPermission; label: string }[] =
  PLUGIN_PERMISSIONS.map((permission) => ({
    value: permission,
    label: PLUGIN_PERMISSION_META[permission].label,
  }));

const CATEGORY_CHOICES: { value: PluginCategory; label: string }[] =
  PLUGIN_CATEGORIES.map((category) => ({
    value: category,
    label: category.charAt(0).toUpperCase() + category.slice(1),
  }));

function capabilityLabel(capability: PluginCapability): string {
  return CAPABILITY_LABELS[capability] ?? capability;
}

export default function PluginBuilderScreen() {
  const params = useLocalSearchParams<{ pluginId?: string }>();
  const editingId = params.pluginId ? decodeURIComponent(params.pluginId) : '';
  const { colors } = useAppTheme();
  const styles = useStyles(makeStyles);
  const insets = useSafeAreaInsets();
  const platform = usePluginPlatform();
  const snapshot = usePluginSnapshot();

  const [draft, setDraft] = useState<BuilderDraft>(() => createEmptyDraft());
  const [step, setStep] = useState(0);
  const [loading, setLoading] = useState(Boolean(editingId));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [chatLaunch, setChatLaunch] = useState<{
    id: string;
    name: string;
    ready: boolean;
  } | null>(null);
  const [inputTexts, setInputTexts] = useState<Record<string, string>>({});
  const operationRef = useRef(false);

  const validation = useMemo(() => validateAndBuild(draft), [draft]);
  const previewText = useMemo(() => {
    if (step !== 3) return '';

    try {
      return JSON.stringify(previewBuilderManifest(draft), null, 2);
    } catch (previewError) {
      return previewError instanceof Error ? previewError.message : 'Preview unavailable.';
    }
  }, [step, draft]);
  const record =
    editingId && platform ? platform.registry.getRecord(editingId) : null;
  const installed = Boolean(record && ['installed', 'disabled', 'running', 'enabled', 'error'].includes(record.status));

  useEffect(() => {
    let active = true;

    if (!platform) {
      return () => {
        active = false;
      };
    }

    void (async () => {
      try {
        let next: BuilderDraft | null = null;

        if (editingId) {
          const drafts = await loadBuilderDrafts(platform.persistence);
          next = drafts.find((entry) => entry.pluginId === editingId) ?? null;
        }

        if (active) {
          const resolved = next ?? createEmptyDraft();
          setDraft(resolved);
          setInputTexts(editorText(resolved));
          setChatLaunch(null);

          if (editingId && !next) {
            setError(
              `Draft “${editingId}” was not found. Showing a new draft instead.`
            );
          }
        }
      } catch (loadError) {
        if (active) {
          setError(
            loadError instanceof Error
              ? loadError.message
              : 'Could not load the draft.'
          );
        }
      } finally {
        if (active) setLoading(false);
      }
    })();

    return () => {
      active = false;
    };
  }, [editingId, platform]);

  const update = useCallback(<K extends keyof BuilderDraft>(key: K, value: BuilderDraft[K]) => {
    setDraft((current) => ({ ...current, [key]: value, updatedAt: Date.now() }));
    setError(null);
  }, []);

  const updateJson = useCallback(
    (key: string, text: string, field: 'inputParameters' | 'settings') => {
      setInputTexts((current) => ({ ...current, [key]: text }));

      if (field === 'settings') {
        const parsed = parseSettingsArray(text);

        if (parsed.ok) {
          setDraft((current) => ({
            ...current,
            settings: parsed.value as BuilderDraft['settings'],
            updatedAt: Date.now(),
          }));
          setError(null);
        } else {
          setError(parsed.error);
        }
        return;
      }

      const parsed = parseJsonObject(text, 'Input parameters');

      if (parsed.ok) {
        update('inputParameters', parsed.value);
        setError(null);
      } else {
        setError(parsed.error);
      }
    },
    [update]
  );

  async function persistDraft(snapshot: BuilderDraft): Promise<BuilderDraft | null> {
    if (!platform) {
      setError(PLUGIN_PLATFORM_LOADING_MESSAGE);
      return null;
    }

    try {
      const { saveBuilderDraft } = await import('@/engine/plugins/builder-store');
      const saved = await saveBuilderDraft(platform.persistence, snapshot);
      setDraft((current) => (current === snapshot ? saved : current));
      return saved;
    } catch (saveError) {
      setError(saveError instanceof Error ? saveError.message : 'Could not save the draft.');
      return null;
    }
  }

  async function saveDraft(): Promise<void> {
    if (operationRef.current) return;

    operationRef.current = true;
    setSaving(true);
    setError(null);
    setNotice(null);
    try {
      const saved = await persistDraft(draft);

      if (saved) {
        setNotice(`Draft “${saved.name || saved.pluginId}” saved.`);
      }
    } finally {
      operationRef.current = false;
      setSaving(false);
    }
  }

  function nextStep() {
    if (step < STEPS.length - 1) {
      setStep((current) => current + 1);
      setNotice(null);
    }
  }

  function previousStep() {
    if (step > 0) setStep((current) => current - 1);
  }

  async function install() {
    if (operationRef.current) return;

    if (!validation.ok) {
      setError('Fix validation issues before installing.');
      return;
    }

    if (!platform) {
      setError(PLUGIN_PLATFORM_LOADING_MESSAGE);
      return;
    }

    operationRef.current = true;
    setSaving(true);
    setError(null);
    setNotice(null);

    try {
      const snapshot = draft;
      const saved = await persistDraft(snapshot);

      if (!saved) return;

      const result = await installBuilderDraft(platform, saved);

      if (!result.ok) {
        setError(result.errors.join(' ') || 'Install failed.');
        return;
      }

      const chatPlugin = {
        id: saved.pluginId,
        name: saved.name.trim() || saved.pluginId,
      };
      const mention = pluginChatMention(chatPlugin);

      if (result.outcome === 'unchanged') {
        const current = platform.registry.getRecord(saved.pluginId);
        const running = current?.status === 'running';
        setChatLaunch({ ...chatPlugin, ready: running });
        setNotice(
          `This plugin is already installed with the same manifest at this version. Use it in chat with ${mention}.`
        );
        return;
      }

      const running = result.record?.status === 'running';
      setChatLaunch({ ...chatPlugin, ready: running });
      setNotice(
        result.outcome === 'updated'
          ? running
            ? `Plugin updated and running. Use it in chat with ${mention}.`
            : `Plugin updated. Enable it, then use it in chat with ${mention}.`
          : running
            ? `Plugin installed and running. Use it in chat with ${mention}.`
            : `Plugin installed. Enable it to use it in chat with ${mention}.`
      );
    } catch (installError) {
      setError(installError instanceof Error ? installError.message : 'Install failed.');
    } finally {
      operationRef.current = false;
      setSaving(false);
    }
  }

  function exportManifest() {
    try {
      const json = exportBuilderManifest(draft);
      void copyToClipboard(json);
      setNotice('Canonical manifest copied to clipboard.');
    } catch (exportError) {
      setError(exportError instanceof Error ? exportError.message : 'Export failed.');
    }
  }

  async function markForReview() {
    if (operationRef.current) return;

    if (!platform) {
      setError(PLUGIN_PLATFORM_LOADING_MESSAGE);
      return;
    }

    operationRef.current = true;
    setSaving(true);
    setError(null);
    setNotice(null);
    try {
      const prepared = prepareBuilderDraftForPublish(draft);
      const { saveBuilderDraft } = await import('@/engine/plugins/builder-store');
      const saved = await saveBuilderDraft(platform.persistence, prepared);
      setDraft((current) => (current === draft ? saved : current));
      setNotice(
        'Marked ready for review. Publishing requires a separate, reviewed submission.'
      );
    } catch (reviewError) {
      setError(reviewError instanceof Error ? reviewError.message : 'Could not mark for review.');
    } finally {
      operationRef.current = false;
      setSaving(false);
    }
  }

  if (loading || (Boolean(editingId) && !platform)) {
    return (
      <View style={styles.root}>
        <GlassBackdrop />
        <View style={styles.loadingWrap}>
          <ActivityIndicator size="large" color={colors.accent} />
          <AppText style={styles.loadingText}>Loading builder…</AppText>
        </View>
      </View>
    );
  }

  return (
    <KeyboardAvoidingView behavior="padding" style={styles.root}>
      <GlassBackdrop />
      <RootTopBar floating />
      <ScrollView
        contentContainerStyle={[
          styles.content,
          {
            paddingTop: appTopBarHeight(insets.top) + spacing.md,
            paddingBottom: insets.bottom + spacing.xl,
          },
        ]}
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
      >
        <ScreenHeader
          title={editingId ? 'Edit Plugin' : 'Create Plugin'}
          subtitle="Build a safe, declarative plugin in four guided steps."
        />

        <BuilderStepper steps={STEPS} active={step} onSelect={setStep} />

        {error ? (
          <View style={[styles.banner, styles.bannerError]}>
            <Ionicons name="alert-circle-outline" size={16} color={colors.danger} />
            <AppText style={styles.bannerErrorText}>{error}</AppText>
          </View>
        ) : null}
        {notice ? (
          <View style={[styles.banner, styles.bannerNotice]}>
            <Ionicons name="checkmark-circle-outline" size={16} color={colors.success} />
            <AppText style={styles.bannerNoticeText}>{notice}</AppText>
          </View>
        ) : null}
        {chatLaunch ? (
          <View style={styles.chatLaunch}>
            <View style={styles.chatLaunchCopy}>
              <AppText style={styles.chatLaunchTitle}>
                Use in chat with {pluginChatMention(chatLaunch)}
              </AppText>
              <AppText style={styles.chatLaunchHint}>
                {chatLaunch.ready
                  ? 'Open chat prefills a message about this plugin. You still review and send it.'
                  : 'Enable this plugin in My Plugins first, then mention it in chat.'}
              </AppText>
            </View>
            <Button
              label="Open chat"
              variant="secondary"
              onPress={() =>
                router.navigate(pluginChatHref(chatLaunch) as Href)
              }
              disabled={!chatLaunch.ready}
            />
          </View>
        ) : null}

        {step === 0 ? (
          <BasicInfoStep
            draft={draft}
            update={update}
            installed={installed}
            styles={styles}
          />
        ) : null}
        {step === 1 ? (
          <ConfigurationStep
            draft={draft}
            update={update}
            updateJson={updateJson}
            inputTexts={inputTexts}
            styles={styles}
          />
        ) : null}
        {step === 2 ? (
          <ActionsStep
            draft={draft}
            setDraft={setDraft}
            inputTexts={inputTexts}
            setInputTexts={setInputTexts}
            styles={styles}
          />
        ) : null}
        {step === 3 ? (
          <SaveStep
            draft={draft}
            validation={validation}
            previewText={previewText}
            installed={installed}
            saving={saving}
            onSave={() => {
              void saveDraft();
            }}
            onInstall={() => {
              void install();
            }}
            onExport={exportManifest}
            onPrepare={() => {
              void markForReview();
            }}
            onHistory={() => {
              if (draft.pluginId) {
                router.navigate(`/plugins/${encodeURIComponent(draft.pluginId)}` as Href);
              }
            }}
            styles={styles}
          />
        ) : null}

        <View style={styles.navigationRow}>
          <Button
            label="Back"
            variant="secondary"
            onPress={previousStep}
            disabled={step === 0}
            style={styles.navButton}
          />
          {step < STEPS.length - 1 ? (
            <Button label="Continue" onPress={nextStep} style={styles.navButton} />
          ) : null}
        </View>

        <Pressable
          accessibilityRole="button"
          onPress={() => router.navigate('/plugins/my-plugins' as Href)}
          style={({ pressed }) => [styles.backLink, pressed && styles.pressed]}
        >
          <Ionicons name="arrow-back-outline" size={15} color={colors.accent} />
          <AppText style={styles.backLinkText}>Back to My Plugins</AppText>
        </Pressable>

        <AppText style={styles.footnote}>
          Local plugins are declarative only. Actions are metadata; the sandbox never executes
          guest code. Platform: {snapshot.ready && platform ? platform.platform : 'loading'} ·{' '}
          {formatRelative(draft.updatedAt)}
        </AppText>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

type StepStyles = ReturnType<typeof makeStyles> extends infer S ? S : never;

function BasicInfoStep({
  draft,
  update,
  installed,
  styles,
}: {
  draft: BuilderDraft;
  update: <K extends keyof BuilderDraft>(key: K, value: BuilderDraft[K]) => void;
  installed: boolean;
  styles: StepStyles;
}) {
  const { colors } = useAppTheme();

  function toggleTag(tag: string) {
    update(
      'tags',
      draft.tags.includes(tag) ? draft.tags.filter((item) => item !== tag) : [...draft.tags, tag]
    );
  }

  return (
    <SettingsSection
      title="Basic Information"
      description="Identity shown in the plugin library. The ID cannot be changed after install."
    >
      <TextField
        label="Plugin ID"
        value={draft.pluginId}
        onChangeText={(value) => update('pluginId', value.toLowerCase().replace(/[^a-z0-9._-]/g, ''))}
        placeholder="my.useful.plugin"
        hint={
          installed
            ? 'Installed plugins keep their ID. Increase the version to update.'
            : 'Lowercase letters, numbers, dots or dashes. Reserved ORBIT prefixes are blocked.'
        }
        autoCapitalize="none"
        autoCorrect={false}
        editable={!installed}
      />
      <TextField
        label="Name"
        value={draft.name}
        onChangeText={(value) => update('name', value)}
        placeholder="My Useful Plugin"
      />
      <TextField
        label="Description"
        value={draft.description}
        onChangeText={(value) => update('description', value)}
        placeholder="What does this plugin do?"
        multiline
      />
      <TextField
        label="Author"
        value={draft.author}
        onChangeText={(value) => update('author', value)}
        placeholder="Your name"
      />
      <TextField
        label="Version"
        value={draft.version}
        onChangeText={(value) => update('version', value)}
        placeholder="1.0.0"
        hint="Increase this when updating an installed plugin."
      />
      <BuilderChipGroup
        label="Category"
        options={CATEGORY_CHOICES}
        values={[draft.category]}
        onToggle={(value) => update('category', value)}
      />
      <BuilderChipGroup
        label="Icon"
        options={BUILDER_ICON_CHOICES.map((icon) => ({
          value: icon,
          label: icon.replace('-outline', '').replace(/-/g, ' '),
        }))}
        values={[draft.icon]}
        onToggle={(value) => update('icon', value)}
      />
      <View style={styles.field}>
        <AppText style={styles.label}>Tags (optional)</AppText>
        <View style={styles.chips}>
          {['productivity', 'utility', 'ai', 'media'].map((tag) => {
            const selected = draft.tags.includes(tag);
            return (
              <Pressable
                key={tag}
                accessibilityRole="checkbox"
                accessibilityState={{ checked: selected }}
                onPress={() => toggleTag(tag)}
                style={({ pressed }) => [
                  styles.chip,
                  selected && styles.chipSelected,
                  pressed && styles.pressed,
                ]}
              >
                <AppText style={[styles.chipText, selected && styles.chipTextSelected]}>{tag}</AppText>
              </Pressable>
            );
          })}
        </View>
        <AppText style={styles.hint}>
          Tags are editor metadata only and are not part of the installed manifest.
        </AppText>
      </View>
      <BuilderInfo>
        Build plugins are always local, unsigned and declarative. Publishing requires a
        separate reviewed submission; this builder never publishes automatically.
      </BuilderInfo>
      <AppText style={styles.mutedText}>Accent: {colors.accent}</AppText>
    </SettingsSection>
  );
}

function ConfigurationStep({
  draft,
  update,
  updateJson,
  inputTexts,
  styles,
}: {
  draft: BuilderDraft;
  update: <K extends keyof BuilderDraft>(key: K, value: BuilderDraft[K]) => void;
  updateJson: (key: string, text: string, field: 'inputParameters' | 'settings') => void;
  inputTexts: Record<string, string>;
  styles: StepStyles;
}) {
  const { colors } = useAppTheme();
  const [mcpRefText, setMcpRefText] = useState(
    () => draft.integrations.find((entry) => entry.startsWith('mcp:')) ?? ''
  );
  const mcpRefInvalid =
    mcpRefText.trim().length > 0 && !mcpRefText.trim().startsWith('mcp:');

  function toggleCapability(capability: PluginCapability) {
    update(
      'capabilities',
      draft.capabilities.includes(capability)
        ? draft.capabilities.filter((item) => item !== capability)
        : [...draft.capabilities, capability]
    );
  }

  function togglePermission(permission: PluginPermission) {
    update(
      'permissions',
      draft.permissions.includes(permission)
        ? draft.permissions.filter((item) => item !== permission)
        : [...draft.permissions, permission]
    );
  }

  function toggleIntegration(value: string) {
    update(
      'integrations',
      draft.integrations.includes(value)
        ? draft.integrations.filter((item) => item !== value)
        : [...draft.integrations, value]
    );
  }

  function setEnvironment(index: number, patch: Partial<BuilderDraft['environment'][number]>) {
    const next = draft.environment.map((entry, position) =>
      position === index ? { ...entry, ...patch } : entry
    );
    update('environment', next);
  }

  return (
    <>
      <SettingsSection
        title="Configuration"
        description="Capabilities and permissions are least-privilege. Sensitive access always asks again."
      >
        <TextField
          label="Minimum ORBIT version"
          value={draft.minimumOrbitVersion}
          onChangeText={(value) => update('minimumOrbitVersion', value)}
          placeholder="1.0.0"
        />
        <BuilderJsonField
          label="Input parameters (JSON object)"
          value={inputTexts.input ?? ''}
          onChange={(value) => updateJson('input', value, 'inputParameters')}
          hint="Optional. Describes the plugin's general input shape."
          error={validateJsonHint(inputTexts.input ?? '')}
        />
        <BuilderChipGroup
          label="Capabilities"
          options={PLUGIN_CAPABILITIES.map((capability) => ({
            value: capability,
            label: capabilityLabel(capability),
          }))}
          values={draft.capabilities}
          onToggle={toggleCapability}
        />
        <BuilderChipGroup
          label="Permissions"
          options={PERMISSION_CHOICES}
          values={draft.permissions}
          onToggle={togglePermission}
        />
        <BuilderInfo>
          Permissions never auto-grant. When the plugin is enabled, ORBIT asks for explicit
          approval and stores grants in the canonical permission manager.
        </BuilderInfo>
      </SettingsSection>

      <SettingsSection
        title="Settings schema (optional)"
        description="JSON array of canonical setting fields. Empty means no settings screen."
      >
        <BuilderJsonField
          label="Settings"
          value={inputTexts.settings ?? ''}
          onChange={(value) => updateJson('settings', value, 'settings')}
          placeholder='[{"key":"apiMode","type":"select","label":"Mode","options":[{"value":"fast","label":"Fast"}]}]'
          error={validateSettingsHint(inputTexts.settings ?? '')}
        />
      </SettingsSection>

      <SettingsSection
        title="Integrations & credentials"
        description="Reference other plugins or MCP servers by ID. Never paste secret values here."
      >
        <BuilderChipGroup
          label="Plugin integrations"
          options={[
            { value: 'orbit.core.session', label: 'Core session' },
            { value: 'orbit.core.agent', label: 'Core agent' },
          ]}
          values={draft.integrations.filter((entry) => !entry.startsWith('mcp:'))}
          onToggle={toggleIntegration}
        />
        <TextField
          label="MCP server reference"
          value={mcpRefText}
          onChangeText={(value) => {
            setMcpRefText(value);
            const others = draft.integrations.filter((entry) => !entry.startsWith('mcp:'));
            const trimmed = value.trim();
            update(
              'integrations',
              trimmed.startsWith('mcp:') ? [...others, trimmed] : others
            );
          }}
          placeholder="mcp:my-server"
          hint={
            mcpRefInvalid
              ? 'Use the mcp:<serverId> format.'
              : 'Stored as a reference only. Tokens remain in secure MCP settings.'
          }
          autoCapitalize="none"
        />
        <View style={styles.field}>
          <AppText style={styles.label}>Environment references</AppText>
          {draft.environment.map((entry, index) => (
            <View key={`${entry.key}-${index}`} style={styles.envRow}>
              <AppTextInput
                accessibilityLabel="Environment key"
                value={entry.key}
                onChangeText={(value) => setEnvironment(index, { key: value })}
                placeholder="API_KEY"
                style={styles.envInput}
                autoCapitalize="characters"
              />
              <BuilderToggleRow
                label="Secret"
                description={entry.secret ? 'Stored in SecureStore' : 'Plain default'}
                checked={entry.secret}
                onToggle={() => setEnvironment(index, { secret: !entry.secret })}
              />
              {!entry.secret ? (
                <AppTextInput
                  accessibilityLabel="Default value"
                  value={entry.value ?? ''}
                  onChangeText={(value) => setEnvironment(index, { value })}
                  placeholder="non-secret default"
                  style={styles.envInput}
                />
              ) : null}
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Remove environment entry"
                onPress={() =>
                  update(
                    'environment',
                    draft.environment.filter((_, position) => position !== index)
                  )
                }
                style={styles.removeButton}
              >
                <Ionicons name="trash-outline" size={18} color={colors.danger} />
              </Pressable>
            </View>
          ))}
          <Button
            label="Add environment reference"
            variant="secondary"
            onPress={() =>
              update('environment', [
                ...draft.environment,
                { key: `KEY_${draft.environment.length + 1}`, secret: true },
              ])
            }
          />
        </View>
      </SettingsSection>
    </>
  );
}

function validateJsonHint(text: string): string | null {
  if (!text.trim()) return null;
  return parseJsonObject(text, 'JSON').ok ? null : 'Invalid JSON.';
}

function validateSettingsHint(text: string): string | null {
  if (!text.trim()) return null;
  const parsed = parseSettingsArray(text);
  return parsed.ok ? null : parsed.error;
}

function ActionsStep({
  draft,
  setDraft,
  inputTexts,
  setInputTexts,
  styles,
}: {
  draft: BuilderDraft;
  setDraft: React.Dispatch<React.SetStateAction<BuilderDraft>>;
  inputTexts: Record<string, string>;
  setInputTexts: React.Dispatch<React.SetStateAction<Record<string, string>>>;
  styles: StepStyles;
}) {
  const { colors } = useAppTheme();

  function patchAction(id: string, patch: Partial<BuilderAction>) {
    setDraft((current) => ({
      ...current,
      actions: current.actions.map((action) =>
        action.id === id ? { ...action, ...patch } : action
      ),
      updatedAt: Date.now(),
    }));
  }

  function addAction() {
    setDraft((current) => ({
      ...current,
      actions: [...current.actions, createBuilderAction(current.actions.length)],
      updatedAt: Date.now(),
    }));
  }

  function removeAction(id: string) {
    setDraft((current) => ({
      ...current,
      actions: current.actions.filter((action) => action.id !== id),
      updatedAt: Date.now(),
    }));
  }

  function updateSchema(actionId: string, field: 'inputSchema' | 'outputSchema', text: string) {
    setInputTexts((current) => ({ ...current, [`${actionId}.${field}`]: text }));
    const parsed = parseJsonObject(text, field === 'inputSchema' ? 'Input schema' : 'Output schema');
    if (!parsed.ok) return;

    if (field === 'inputSchema') {
      patchAction(actionId, { inputSchema: parsed.value });
    } else {
      patchAction(actionId, { outputSchema: parsed.value });
    }
  }

  const previewPlugin = {
    id: draft.pluginId || 'my.plugin',
    name: draft.name.trim() || draft.pluginId || 'My Plugin',
  };
  const previewMention = pluginChatMention(previewPlugin);
  const previewPrompt = pluginChatPrompt(previewPlugin);

  return (
    <>
      <SettingsSection
        title="Actions & Tools"
        description="Each action declares chat guidance metadata. No code is generated or executed by the sandbox."
        action={
          <AppText style={styles.count}>
            {draft.actions.length} action{draft.actions.length === 1 ? '' : 's'}
          </AppText>
        }
      >
        {draft.actions.length === 0 ? (
          <View style={styles.emptyInline}>
            <AppText style={styles.emptyInlineText}>
              No actions yet. Add one to describe what ORBIT should help with in chat.
            </AppText>
            <Button label="Add action" onPress={addAction} />
          </View>
        ) : (
          <View style={styles.list}>
            {draft.actions.map((action, index) => (
              <GlassView key={`${action.id}-${index}`} style={styles.actionCard}>
                <View style={styles.actionHeader}>
                  <AppText style={styles.actionTitle}>Action {index + 1}</AppText>
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={`Remove action ${index + 1}`}
                    onPress={() => removeAction(action.id)}
                    style={styles.removeButton}
                  >
                    <Ionicons name="trash-outline" size={18} color={colors.danger} />
                  </Pressable>
                </View>
                <TextField
                  label="Action ID"
                  value={action.id}
                  onChangeText={(value) =>
                    patchAction(action.id, {
                      id: value.toLowerCase().replace(/[^a-z0-9_-]/g, ''),
                    })
                  }
                  placeholder="my_action"
                  hint="Lowercase letters, numbers, dash or underscore."
                />
                <TextField
                  label="Display name"
                  value={action.name}
                  onChangeText={(value) => patchAction(action.id, { name: value })}
                />
                <TextField
                  label="Description (chat guidance)"
                  value={action.description}
                  onChangeText={(value) => patchAction(action.id, { description: value })}
                  hint="ORBIT uses this when helping with the plugin. It does not execute the action."
                  multiline
                />
              <BuilderJsonField
                label="Input schema (JSON)"
                value={inputTexts[`${action.id}.inputSchema`] ?? JSON.stringify(action.inputSchema)}
                onChange={(value) => updateSchema(action.id, 'inputSchema', value)}
                error={validateJsonHint(inputTexts[`${action.id}.inputSchema`] ?? '')}
              />
              <BuilderJsonField
                label="Output schema (JSON)"
                value={inputTexts[`${action.id}.outputSchema`] ?? JSON.stringify(action.outputSchema)}
                onChange={(value) => updateSchema(action.id, 'outputSchema', value)}
                error={validateJsonHint(inputTexts[`${action.id}.outputSchema`] ?? '')}
              />
              <BuilderChipGroup
                label="Action permissions"
                options={PERMISSION_CHOICES}
                values={action.permissions}
                onToggle={(permission) =>
                  patchAction(action.id, {
                    permissions: action.permissions.includes(permission)
                      ? action.permissions.filter((item) => item !== permission)
                      : [...action.permissions, permission],
                  })
                }
              />
              <BuilderToggleRow
                label="Ask approval on every call"
                description="Additional to the enable-time grant."
                checked={action.requiresApproval}
                onToggle={() =>
                  patchAction(action.id, { requiresApproval: !action.requiresApproval })
                }
              />
              <TextField
                label="Timeout (ms)"
                value={String(action.timeoutMs)}
                onChangeText={(value) => {
                  const parsed = Number(value);
                  if (Number.isFinite(parsed)) patchAction(action.id, { timeoutMs: parsed });
                }}
                keyboardType="number-pad"
              />
              <BuilderToggleRow
                label="Retryable on error"
                checked={action.errorHandling.retryable}
                onToggle={() =>
                  patchAction(action.id, {
                    errorHandling: {
                      ...action.errorHandling,
                      retryable: !action.errorHandling.retryable,
                    },
                  })
                }
              />
            </GlassView>
          ))}
          <Button label="Add another action" variant="secondary" onPress={addAction} />
        </View>
      )}
      </SettingsSection>
      <SettingsSection
        title="How this will work in chat"
        description="After you install and enable this plugin, mention it in a message to focus the turn."
      >
        <View style={styles.chatPreview}>
          <AppText style={styles.label}>Mention token</AppText>
          <AppText selectable style={styles.chatPreviewToken}>
            {previewMention}
          </AppText>
          <AppText style={styles.chatPreviewExample}>
            Try: {previewPrompt}
          </AppText>
          <AppText style={styles.mutedText}>
            ORBIT reads the plugin name, description and declared action guidance. No guest
            code runs: ORBIT can explain or suggest steps, and must not claim an external
            action ran unless a callable tool is actually available.
          </AppText>
          {draft.actions.length > 0 ? (
            <View style={styles.chatPreviewActions}>
              {draft.actions.slice(0, 5).map((action, index) => (
                <AppText key={`${action.id}-${index}`} style={styles.chatPreviewAction}>
                  • {action.name || action.id || `Action ${index + 1}`}
                  {action.description ? ` — ${action.description}` : ''}
                </AppText>
              ))}
            </View>
          ) : (
            <AppText style={styles.mutedText}>
              Add an action above so ORBIT has guidance to reference in chat.
            </AppText>
          )}
        </View>
      </SettingsSection>
    </>
  );
}

function SaveStep({
  draft,
  validation,
  previewText,
  installed,
  saving,
  onSave,
  onInstall,
  onExport,
  onPrepare,
  onHistory,
  styles,
}: {
  draft: BuilderDraft;
  validation: ReturnType<typeof validateAndBuild>;
  previewText: string;
  installed: boolean;
  saving: boolean;
  onSave: () => void;
  onInstall: () => void;
  onExport: () => void;
  onPrepare: () => void;
  onHistory: () => void;
  styles: StepStyles;
}) {
  const { colors } = useAppTheme();

  return (
    <>
      <SettingsSection
        title="Save & Install"
        description="Review the canonical manifest, save a draft, then install with explicit approval."
      >
        <BuilderFeedback validation={validation} />
        <View style={styles.saveRow}>
          <Button label="Save draft" variant="secondary" onPress={onSave} loading={saving} />
          <Button
            label={installed ? 'Update & reinstall' : 'Install plugin'}
            onPress={onInstall}
            disabled={!validation.ok || saving}
            loading={saving}
          />
        </View>
        <View style={styles.saveRow}>
          <Button label="Export manifest" variant="secondary" onPress={onExport} />
          <Button
            label={draft.preparedForPublish ? 'Ready for review' : 'Prepare to publish'}
            variant="ghost"
            onPress={onPrepare}
            disabled={!validation.ok || saving}
          />
        </View>
        <BuilderInfo>
          Installing asks for explicit approval and never auto-grants permissions. After
          install, use this plugin in chat with{' '}
          {pluginChatMention({
            id: draft.pluginId || 'my.plugin',
            name: draft.name.trim() || draft.pluginId || 'My Plugin',
          })}
          . Publishing is a separate reviewed process; this action only marks the draft
          locally.
        </BuilderInfo>
        {installed ? (
          <Pressable
            accessibilityRole="button"
            onPress={onHistory}
            disabled={!draft.pluginId}
            style={({ pressed }) => [styles.linkButton, pressed && styles.pressed]}
          >
            <Ionicons name="time-outline" size={15} color={colors.accent} />
            <AppText style={styles.linkText}>View execution history & logs</AppText>
          </Pressable>
        ) : null}
      </SettingsSection>
      <SettingsSection
        title="Canonical manifest preview"
        description="Exactly what ORBIT validates and installs. Draft-only fields are excluded."
      >
        <ScrollView style={styles.previewScroll} nestedScrollEnabled>
          <AppText style={styles.previewCode}>{previewText}</AppText>
        </ScrollView>
      </SettingsSection>
    </>
  );
}

const makeStyles = ({ colors }: AppTheme) =>
  StyleSheet.create({
    root: {
      flex: 1,
      backgroundColor: colors.background,
    },
    content: {
      paddingHorizontal: spacing.md,
      gap: spacing.md,
    },
    loadingWrap: {
      flex: 1,
      alignItems: 'center',
      justifyContent: 'center',
      gap: spacing.sm,
    },
    loadingText: {
      color: colors.textMuted,
      ...typography.bodySmall,
    },
    banner: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.sm,
      borderRadius: radius.md,
      borderWidth: StyleSheet.hairlineWidth,
      borderColor: colors.border,
      backgroundColor: colors.surfaceAlt,
      padding: spacing.sm,
    },
    bannerError: {
      borderColor: colors.danger,
      backgroundColor: colors.dangerSoft,
    },
    bannerErrorText: {
      flex: 1,
      color: colors.danger,
      ...typography.bodySmall,
    },
    bannerNotice: {
      borderColor: colors.success,
      backgroundColor: colors.successSoft,
    },
    bannerNoticeText: {
      flex: 1,
      color: colors.success,
      ...typography.bodySmall,
    },
    chatLaunch: {
      flexDirection: 'row',
      alignItems: 'center',
      flexWrap: 'wrap',
      gap: spacing.sm,
      borderRadius: radius.md,
      borderWidth: StyleSheet.hairlineWidth,
      borderColor: colors.accent,
      backgroundColor: colors.accentSoft,
      padding: spacing.sm,
    },
    chatLaunchCopy: {
      flex: 1,
      minWidth: 200,
      gap: 2,
    },
    chatLaunchTitle: {
      color: colors.accent,
      ...typography.bodySmall,
      fontWeight: '700',
    },
    chatLaunchHint: {
      color: colors.textMuted,
      ...typography.caption,
    },
    chatPreview: {
      gap: spacing.xs + 2,
      borderRadius: radius.md,
      borderWidth: StyleSheet.hairlineWidth,
      borderColor: colors.border,
      backgroundColor: colors.surfaceAlt,
      padding: spacing.sm,
    },
    chatPreviewToken: {
      color: colors.accent,
      ...typography.bodySmall,
      fontWeight: '700',
    },
    chatPreviewExample: {
      color: colors.text,
      ...typography.bodySmall,
    },
    chatPreviewActions: {
      gap: 2,
    },
    chatPreviewAction: {
      color: colors.textMuted,
      ...typography.caption,
    },
    navigationRow: {
      flexDirection: 'row',
      gap: spacing.sm,
    },
    navButton: {
      flex: 1,
    },
    backLink: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 5,
      alignSelf: 'flex-start',
    },
    backLinkText: {
      color: colors.accent,
      ...typography.bodySmall,
      fontWeight: '600',
    },
    linkButton: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 5,
      alignSelf: 'flex-start',
    },
    linkText: {
      color: colors.accent,
      ...typography.bodySmall,
      fontWeight: '600',
    },
    footnote: {
      color: colors.textFaint,
      ...typography.caption,
      textAlign: 'center',
    },
    field: {
      gap: spacing.xs + 2,
    },
    label: {
      color: colors.textMuted,
      ...typography.bodySmall,
      fontWeight: '600',
    },
    hint: {
      color: colors.textFaint,
      fontSize: 12,
      lineHeight: 17,
    },
    mutedText: {
      color: colors.textFaint,
      ...typography.caption,
    },
    count: {
      color: colors.textFaint,
      ...typography.caption,
    },
    chips: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      gap: spacing.sm,
      paddingVertical: 2,
    },
    chip: {
      borderRadius: radius.pill,
      borderWidth: 1,
      borderColor: colors.border,
      paddingHorizontal: spacing.md,
      paddingVertical: spacing.xs + 2,
      backgroundColor: colors.surfaceAlt,
    },
    chipSelected: {
      borderColor: colors.accent,
      backgroundColor: colors.accentSoft,
    },
    chipText: {
      color: colors.textMuted,
      fontSize: 13,
      fontWeight: '600',
    },
    chipTextSelected: {
      color: colors.accent,
    },
    pressed: {
      opacity: 0.78,
    },
    envRow: {
      gap: spacing.xs,
      padding: spacing.sm,
      borderRadius: radius.md,
      borderWidth: StyleSheet.hairlineWidth,
      borderColor: colors.border,
    },
    envInput: {
      minHeight: layout.touchTarget - 4,
      borderRadius: radius.sm,
      borderWidth: StyleSheet.hairlineWidth,
      borderColor: colors.border,
      backgroundColor: colors.surfaceAlt,
      color: colors.text,
      paddingHorizontal: spacing.sm,
    },
    removeButton: {
      minWidth: layout.iconButton,
      minHeight: layout.touchTarget,
      alignItems: 'center',
      justifyContent: 'center',
    },
    emptyInline: {
      gap: spacing.sm,
      paddingVertical: spacing.md,
    },
    emptyInlineText: {
      color: colors.textMuted,
      ...typography.bodySmall,
    },
    list: {
      gap: spacing.sm,
    },
    actionCard: {
      gap: spacing.sm,
      padding: spacing.sm + 2,
      borderRadius: radius.lg,
    },
    actionHeader: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
    },
    actionTitle: {
      color: colors.text,
      ...typography.body,
      fontWeight: '600',
    },
    resultCard: {
      gap: spacing.xs + 2,
      borderRadius: radius.md,
      borderWidth: 1,
      padding: spacing.sm,
      marginTop: spacing.sm,
    },
    resultOk: {
      borderColor: colors.success,
      backgroundColor: colors.successSoft,
    },
    resultError: {
      borderColor: colors.danger,
      backgroundColor: colors.dangerSoft,
    },
    resultTitle: {
      color: colors.text,
      ...typography.body,
      fontWeight: '700',
    },
    resultMeta: {
      color: colors.textMuted,
      ...typography.caption,
    },
    resultLabel: {
      color: colors.textMuted,
      ...typography.bodySmall,
      fontWeight: '600',
      marginTop: spacing.xs,
    },
    resultCode: {
      color: colors.text,
      fontFamily: 'monospace',
      fontSize: 12,
      lineHeight: 17,
    },
    resultErrorText: {
      color: colors.danger,
      ...typography.bodySmall,
    },
    resultLog: {
      color: colors.textMuted,
      fontFamily: 'monospace',
      fontSize: 11,
      lineHeight: 15,
    },
    saveRow: {
      flexDirection: 'row',
      gap: spacing.sm,
    },
    previewScroll: {
      maxHeight: 320,
      borderRadius: radius.md,
      borderWidth: StyleSheet.hairlineWidth,
      borderColor: colors.border,
      backgroundColor: colors.surfaceAlt,
      padding: spacing.sm,
    },
    previewCode: {
      color: colors.text,
      fontFamily: 'monospace',
      fontSize: 11,
      lineHeight: 16,
    },
  });
