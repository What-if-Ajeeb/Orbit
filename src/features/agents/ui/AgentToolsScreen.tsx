import Ionicons from '@expo/vector-icons/Ionicons';
import { useFocusEffect, useLocalSearchParams } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { useCallback, useMemo, useState } from 'react';
import { ActivityIndicator, KeyboardAvoidingView, Pressable, ScrollView, StyleSheet, Switch, View } from 'react-native';
import { AppText } from '@/shared/ui/AppText';
import { AppTextInput } from '@/shared/ui/AppTextInput';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Button } from '@/shared/ui/Button';
import { FormError } from '@/shared/ui/FormError';
import { GlassBackdrop } from '@/shared/ui/GlassBackdrop';
import { GlassView } from '@/shared/ui/GlassView';
import { ScreenHeader } from '@/shared/ui/ScreenHeader';
import { SidebarButton } from '@/features/navigation';
import { useSession } from '@/platform/auth/context';
import { useSidebar } from '@/shared/shell/sidebar-context';
import { useAppTheme, useStyles, type AppTheme } from '@/shared/theme/context';
import '@/engine/ai/tools';
import {
  defaultAgentConfig,
  deleteAgentConfig,
  loadAgentConfig,
  matchesToolPattern,
  saveAgentConfig,
  type AgentConfig,
  type AgentToolAccessMode,
} from '@/engine/agent-runtime/agent-settings';
import { agentToolRegistry, type AgentToolDescriptor } from '@/engine/ai/tool-registry';
import {
  connectionLabel,
  listGoogleConnectionStates,
} from '@/platform/connections/google';
import {
  listSlackConnectionStates,
  slackConnectionLabel,
} from '@/platform/connections/slack';
import type { ConnectionId } from '@/platform/connections/types';
import { resolveAgentIdentity } from '@/engine/permissions/agents';
import type { AgentIdentity } from '@/engine/permissions/index';
import { fonts, radius, spacing } from '@/shared/theme/theme';

const INSTRUCTIONS_MAX = 4_000;
const MEMORY_MAX = 8_000;

type Params = { agentId?: string };

function sourceLabel(source: string | undefined): string {
  switch (source) {
    case 'plugin':
      return 'Plugin';
    case 'mcp':
      return 'MCP';
    case 'connection':
      return 'Connection';
    default:
      return 'Built-in';
  }
}

function connectionIdForTool(tool: AgentToolDescriptor): ConnectionId | null {
  const pluginId = tool.meta?.pluginId;

  if (pluginId === 'connection.gmail') {
    return 'gmail';
  }

  if (pluginId === 'connection.google_drive') {
    return 'google_drive';
  }

  if (pluginId === 'connection.slack') {
    return 'slack';
  }

  return null;
}

function labelForConnection(id: ConnectionId): string {
  return id === 'slack' ? slackConnectionLabel() : connectionLabel(id);
}

export default function AgentToolsScreen() {
  const { colors } = useAppTheme();
  const styles = useStyles(makeStyles);
  const insets = useSafeAreaInsets();
  const db = useSQLiteContext();
  const { user } = useSession();
  const { open: openSidebar } = useSidebar();
  const params = useLocalSearchParams<Params>();
  const rawId = params.agentId;
  const agentId = typeof rawId === 'string' ? decodeURIComponent(rawId) : '';

  const [agent, setAgent] = useState<AgentIdentity | null>(null);
  const [config, setConfig] = useState<AgentConfig | null>(null);
  const [descriptors, setDescriptors] = useState<AgentToolDescriptor[]>([]);
  const [disconnected, setDisconnected] = useState<Set<ConnectionId>>(new Set());
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  useFocusEffect(
    useCallback(() => {
      if (!user || !agentId) {
        return;
      }

      let active = true;
      setLoading(true);

      void (async () => {
        try {
          const [identity, settings, googleConnections, slackConnections] = await Promise.all([
            resolveAgentIdentity(db, user.id, agentId),
            loadAgentConfig(db, user.id, agentId),
            listGoogleConnectionStates(user.id, false),
            listSlackConnectionStates(user.id, false),
          ]);
          const connections = [...googleConnections, ...slackConnections];

          if (!active) {
            return;
          }

          setAgent(identity);
          setConfig(settings);
          setDescriptors(agentToolRegistry.descriptors());
          setDisconnected(
            new Set(
              connections
                .filter((state) => state.status !== 'connected')
                .map((state) => state.id)
            )
          );
          setError(null);
        } catch (loadError) {
          if (active) {
            setError(
              loadError instanceof Error ? loadError.message : 'Could not load agent settings.'
            );
          }
        } finally {
          if (active) {
            setLoading(false);
          }
        }
      })();

      return () => {
        active = false;
      };
    }, [agentId, db, user])
  );

  const sorted = useMemo(
    () =>
      [...descriptors].sort((a, b) => {
        const sourceCompare = sourceLabel(a.meta?.source).localeCompare(
          sourceLabel(b.meta?.source)
        );
        return sourceCompare || a.definition.name.localeCompare(b.definition.name);
      }),
    [descriptors]
  );

  if (!user) {
    return null;
  }

  function toggleTool(name: string, enabled: boolean) {
    setConfig((current) => {
      if (!current) {
        return current;
      }

      const kept = current.allowedTools.filter((pattern) =>
        enabled ? true : !matchesToolPattern(pattern, name)
      );

      return {
        ...current,
        allowedTools: enabled
          ? Array.from(new Set([...kept, name])).sort((a, b) => a.localeCompare(b))
          : kept,
      };
    });
  }

  async function save() {
    if (!config || !user || saving) {
      return;
    }

    setSaving(true);
    setError(null);
    setNotice(null);

    try {
      const saved = await saveAgentConfig(db, user.id, agentId, {
        instructions: config.instructions,
        memory: config.memory,
        toolAccessMode: config.toolAccessMode,
        allowedTools: config.allowedTools,
      });
      setConfig(saved);
      setNotice('Saved. New chats with this agent use these settings.');
    } catch (saveError) {
      setError(saveError instanceof Error ? saveError.message : 'Could not save agent settings.');
    } finally {
      setSaving(false);
    }
  }

  async function reset() {
    if (!user) {
      return;
    }

    try {
      await deleteAgentConfig(db, user.id, agentId);
      setConfig(defaultAgentConfig(user.id, agentId));
      setNotice('Reset to the default safe tool list.');
    } catch (resetError) {
      setError(resetError instanceof Error ? resetError.message : 'Could not reset agent settings.');
    }
  }

  return (
    <KeyboardAvoidingView behavior="padding" style={styles.root}>
      <GlassBackdrop />
      <ScrollView
        contentContainerStyle={[
          styles.content,
          { paddingTop: insets.top + spacing.md, paddingBottom: insets.bottom + spacing.xl },
        ]}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
      >
        <ScreenHeader
          eyebrow="Agent settings"
          title={agent ? `${agent.name} tools` : 'Agent tools'}
          subtitle="Instructions and memory are private to this agent. Tools stay off until they appear in the allowlist."
          left={<SidebarButton onPress={openSidebar} />}
        />

        <FormError message={error} onDismiss={() => setError(null)} />
        {notice ? (
          <View style={styles.notice}>
            <Ionicons name="checkmark-circle-outline" size={17} color={colors.success} />
            <AppText style={styles.noticeText}>{notice}</AppText>
          </View>
        ) : null}

        {loading || !config ? (
          <View style={styles.loading}>
            <ActivityIndicator color={colors.accent} />
          </View>
        ) : (
          <>
            <GlassView style={styles.section}>
              <AppText style={styles.sectionTitle}>Instructions</AppText>
              <AppText style={styles.hint}>
                Added to every request for this agent. Do not paste secrets here.
              </AppText>
              <AppTextInput
                value={config.instructions}
                onChangeText={(text) =>
                  setConfig({ ...config, instructions: text.slice(0, INSTRUCTIONS_MAX) })
                }
                placeholder="How should this agent behave?"
                placeholderTextColor={colors.textFaint}
                multiline
                style={styles.textArea}
                accessibilityLabel="Agent instructions"
              />
              <AppText style={styles.counter}>{config.instructions.length}/{INSTRUCTIONS_MAX}</AppText>

              <AppText style={styles.sectionTitle}>Memory</AppText>
              <AppText style={styles.hint}>Notes the agent can recall in this workspace.</AppText>
              <AppTextInput
                value={config.memory}
                onChangeText={(text) => setConfig({ ...config, memory: text.slice(0, MEMORY_MAX) })}
                placeholder="Durable notes, preferences and context"
                placeholderTextColor={colors.textFaint}
                multiline
                style={styles.textArea}
                accessibilityLabel="Agent memory"
              />
              <AppText style={styles.counter}>{config.memory.length}/{MEMORY_MAX}</AppText>
            </GlassView>

            <GlassView style={styles.section}>
              <AppText style={styles.sectionTitle}>Tool access</AppText>
              <AppText style={styles.hint}>
                Selected only allows the tools below. All permits every registered tool, but
                sensitive actions still require approval.
              </AppText>
              <View style={styles.modeRow}>
                {(['selected', 'all'] as AgentToolAccessMode[]).map((mode) => (
                  <Pressable
                    key={mode}
                    accessibilityRole="button"
                    accessibilityState={{ selected: config.toolAccessMode === mode }}
                    onPress={() => setConfig({ ...config, toolAccessMode: mode })}
                    style={[
                      styles.modeButton,
                      config.toolAccessMode === mode && styles.modeButtonActive,
                    ]}
                  >
                    <AppText
                      style={[
                        styles.modeText,
                        config.toolAccessMode === mode && styles.modeTextActive,
                      ]}
                    >
                      {mode === 'selected' ? 'Selected tools' : 'All tools'}
                    </AppText>
                  </Pressable>
                ))}
              </View>
            </GlassView>

            <View style={styles.toolList}>
              {sorted.map((tool) => {
                const name = tool.definition.name;
                const allowed =
                  config.toolAccessMode === 'all' ||
                  config.allowedTools.some((pattern) => matchesToolPattern(pattern, name));
                const connectionId = connectionIdForTool(tool);
                const needsConnection = Boolean(connectionId && disconnected.has(connectionId));

                return (
                  <GlassView key={name} style={styles.toolCard}>
                    <View style={styles.toolTop}>
                      <View style={styles.toolCopy}>
                        <AppText style={styles.toolName}>{name}</AppText>
                        <AppText style={styles.toolDescription} numberOfLines={2}>
                          {tool.definition.description || 'No description provided.'}
                        </AppText>
                        <AppText style={styles.toolSource}>
                          {sourceLabel(tool.meta?.source)}
                          {tool.meta?.permissions?.length
                            ? ` · ${tool.meta.permissions.join(', ')}`
                            : ''}
                        </AppText>
                        {needsConnection && allowed ? (
                          <AppText style={styles.connectionWarning}>
                            {connectionId ? labelForConnection(connectionId) : 'Account'} is not
                            connected. Connect it in Connections before use.
                          </AppText>
                        ) : null}
                      </View>
                      <Switch
                        accessibilityLabel={`Allow ${name}`}
                        value={allowed}
                        onValueChange={(next) => toggleTool(name, next)}
                        trackColor={{ false: colors.surfaceAlt, true: colors.accentSoft }}
                        thumbColor={allowed ? colors.accent : colors.textFaint}
                      />
                    </View>
                  </GlassView>
                );
              })}
            </View>

            <View style={styles.actions}>
              <Button label="Save settings" onPress={() => void save()} loading={saving} />
              <Button
                label="Reset to defaults"
                variant="secondary"
                onPress={() => void reset()}
                disabled={saving}
              />
            </View>
          </>
        )}

        <AppText style={styles.note}>
          Tool access is not a permission grant. Google writes, MCP calls and plugin tools still
          pass through the approval flow at execution time.
        </AppText>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const makeStyles = ({ colors }: AppTheme) =>
  StyleSheet.create({
    root: {
      flex: 1,
      backgroundColor: colors.background,
    },
    content: {
      paddingHorizontal: spacing.lg,
      gap: spacing.md,
    },
    loading: {
      paddingVertical: spacing.xl,
      alignItems: 'center',
    },
    notice: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.sm,
      borderRadius: radius.md,
      backgroundColor: colors.successSoft,
      paddingVertical: spacing.sm,
      paddingHorizontal: spacing.md,
    },
    noticeText: {
      flex: 1,
      color: colors.success,
      fontSize: 13,
    },
    section: {
      padding: spacing.md,
      gap: spacing.sm,
    },
    sectionTitle: {
      color: colors.text,
      fontFamily: fonts.serif,
      fontSize: 19,
      fontWeight: '600',
    },
    hint: {
      color: colors.textMuted,
      fontSize: 13,
      lineHeight: 19,
    },
    textArea: {
      minHeight: 104,
      maxHeight: 220,
      borderRadius: radius.sm,
      borderWidth: StyleSheet.hairlineWidth,
      borderColor: colors.border,
      backgroundColor: colors.surfaceAlt,
      color: colors.text,
      padding: spacing.md,
      fontSize: 14,
      lineHeight: 20,
      textAlignVertical: 'top',
    },
    counter: {
      alignSelf: 'flex-end',
      color: colors.textFaint,
      fontSize: 11,
    },
    modeRow: {
      flexDirection: 'row',
      gap: spacing.sm,
      marginTop: spacing.xs,
    },
    modeButton: {
      flex: 1,
      minHeight: 44,
      borderRadius: radius.pill,
      backgroundColor: colors.surfaceAlt,
      alignItems: 'center',
      justifyContent: 'center',
    },
    modeButtonActive: {
      backgroundColor: colors.accentSoft,
    },
    modeText: {
      color: colors.textMuted,
      fontSize: 13,
      fontWeight: '600',
    },
    modeTextActive: {
      color: colors.accent,
    },
    toolList: {
      gap: spacing.sm,
    },
    toolCard: {
      padding: spacing.md,
    },
    toolTop: {
      flexDirection: 'row',
      alignItems: 'flex-start',
      gap: spacing.md,
    },
    toolCopy: {
      flex: 1,
      gap: 3,
    },
    toolName: {
      color: colors.text,
      fontFamily: fonts.mono,
      fontSize: 13,
      fontWeight: '600',
    },
    toolDescription: {
      color: colors.textMuted,
      fontSize: 13,
      lineHeight: 18,
    },
    toolSource: {
      color: colors.textFaint,
      fontSize: 11,
    },
    connectionWarning: {
      color: colors.warning,
      fontSize: 12,
      lineHeight: 17,
      marginTop: spacing.xs,
    },
    actions: {
      gap: spacing.sm,
    },
    note: {
      color: colors.textFaint,
      fontSize: 12,
      lineHeight: 18,
      textAlign: 'center',
    },
  });
