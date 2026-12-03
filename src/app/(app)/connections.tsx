import Ionicons from '@expo/vector-icons/Ionicons';
import { router, useFocusEffect, type Href } from 'expo-router';
import { useCallback, useRef, useState } from 'react';
import {
  KeyboardAvoidingView,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Button } from '@/components/Button';
import { FormError } from '@/components/FormError';
import { GlassBackdrop } from '@/components/GlassBackdrop';
import { GlassView } from '@/components/GlassView';
import { McpServersCard } from '@/components/McpServersCard';
import { ScreenHeader } from '@/components/ScreenHeader';
import { SidebarButton } from '@/components/SidebarButton';
import { Skeleton } from '@/components/Skeleton';
import { useSession } from '@/context/auth';
import { useSidebar } from '@/context/sidebar';
import { useAppTheme, useStyles, type AppTheme } from '@/context/theme';
import { listConnectionActions } from '@/lib/connections/api';
import {
  connectGoogle,
  disconnectGoogle,
  listGoogleConnectionStates,
  sanitizeConnectionMessage,
} from '@/lib/connections/google';
import {
  connectSlack,
  disconnectSlack,
  listSlackConnectionStates,
} from '@/lib/connections/slack';
import type { ConnectionId, ConnectionState, ConnectionStatus } from '@/lib/connections/types';
import { layout, radius, spacing } from '@/theme';

const STATUS_LABEL: Record<ConnectionStatus, string> = {
  not_configured: 'Setup needed',
  disconnected: 'Not connected',
  connecting: 'Connecting…',
  connected: 'Connected',
  refreshing: 'Refreshing…',
  expired: 'Expired',
  reauthorization_required: 'Reconnect needed',
  error: 'Error',
  rate_limited: 'Rate limited',
  offline: 'Offline',
  disconnecting: 'Disconnecting…',
};

const STATUS_ICONS: Record<ConnectionStatus, keyof typeof Ionicons.glyphMap> = {
  not_configured: 'construct-outline',
  disconnected: 'link-outline',
  connecting: 'time-outline',
  connected: 'checkmark-circle-outline',
  refreshing: 'sync-outline',
  expired: 'refresh-outline',
  reauthorization_required: 'key-outline',
  error: 'alert-circle-outline',
  rate_limited: 'hourglass-outline',
  offline: 'wifi-outline',
  disconnecting: 'time-outline',
};

function statusColor(
  status: ConnectionStatus,
  colors: { success: string; warning: string; danger: string; textFaint: string; accent: string }
): string {
  switch (status) {
    case 'connected':
      return colors.success;
    case 'expired':
    case 'not_configured':
    case 'offline':
    case 'rate_limited':
    case 'reauthorization_required':
      return colors.warning;
    case 'error':
      return colors.danger;
    case 'connecting':
    case 'refreshing':
    case 'disconnecting':
      return colors.accent;
    default:
      return colors.textFaint;
  }
}

function iconForConnection(id: ConnectionId): keyof typeof Ionicons.glyphMap {
  switch (id) {
    case 'gmail':
      return 'mail-outline';
    case 'google_calendar':
      return 'calendar-outline';
    case 'google_drive':
      return 'folder-open-outline';
    case 'slack':
      return 'chatbubbles-outline';
  }
}

function softColor(color: string): string {
  return `${color}22`;
}

export default function ConnectionsScreen() {
  const { colors } = useAppTheme();
  const styles = useStyles(makeStyles);
  const insets = useSafeAreaInsets();
  const { user } = useSession();
  const { open: openSidebar } = useSidebar();
  const [states, setStates] = useState<ConnectionState[]>([]);
  const [busy, setBusy] = useState<ConnectionId | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const requestId = useRef(0);
  const hasLoaded = useRef(false);
  const controller = useRef<AbortController | null>(null);

  const load = useCallback(async () => {
    if (!user) {
      return;
    }

    controller.current?.abort();
    const nextController = new AbortController();
    controller.current = nextController;
    const current = ++requestId.current;

    setError(null);
    setNotice(null);

    try {
      const [googleStates, slackStates] = await Promise.all([
        listGoogleConnectionStates(user.id, true, nextController.signal),
        listSlackConnectionStates(user.id, true, nextController.signal),
      ]);

      if (requestId.current !== current) {
        return;
      }

      setStates([...googleStates, ...slackStates]);
      hasLoaded.current = true;
    } catch (loadError) {
      if (requestId.current !== current) {
        return;
      }

      setError(
        sanitizeConnectionMessage(
          loadError instanceof Error ? loadError.message : 'Could not check connected accounts.'
        )
      );
    } finally {
      if (requestId.current === current) {
        setLoading(false);
      }
    }
  }, [user]);

  useFocusEffect(
    useCallback(() => {
      if (!hasLoaded.current) {
        setLoading(true);
      }

      void load();

      return () => controller.current?.abort();
    }, [load])
  );

  if (!user) {
    return null;
  }

  const activeUser = user;

  async function connect(id: ConnectionId) {
    setBusy(id);
    setError(null);
    setNotice(null);
    setStates((current) =>
      current.map((item) => (item.id === id ? { ...item, status: 'connecting' } : item))
    );

    try {
      const state =
        id === 'slack'
          ? await connectSlack(activeUser.id)
          : await connectGoogle(activeUser.id, id);
      setStates((current) => current.map((item) => (item.id === id ? state : item)));
      setNotice(`${state.label} is connected. Tools from this account are now available.`);
    } catch (connectError) {
      const message =
        connectError instanceof Error
          ? sanitizeConnectionMessage(connectError.message)
          : 'Could not connect this account.';

      if (!message.toLowerCase().includes('cancel')) {
        setError(message);
      }

      await load();
    } finally {
      setBusy(null);
    }
  }

  async function disconnect(state: ConnectionState) {
    setBusy(state.id);
    setError(null);
    setNotice(null);
    setStates((current) =>
      current.map((item) =>
        item.id === state.id ? { ...item, status: 'disconnecting' } : item
      )
    );

    try {
      const result =
        state.id === 'slack'
          ? await disconnectSlack(activeUser.id)
          : await disconnectGoogle(activeUser.id, state.id);
      setStates((current) =>
        current.map((item) =>
          item.id === state.id
            ? {
                ...item,
                status: 'disconnected',
                email: null,
                accountId: null,
                scopes: [],
                expiresAt: null,
                detail: result.detail,
              }
            : item
        )
      );
      setNotice(
        result.revoked
          ? `${state.label} was disconnected. ${result.detail ?? 'Access was revoked.'}`
          : `${state.label} was removed from this device. Provider revocation may still be pending.`
      );
    } catch (disconnectError) {
      setError(
        sanitizeConnectionMessage(
          disconnectError instanceof Error
            ? disconnectError.message
            : 'Could not disconnect this account.'
        )
      );
      await load();
    } finally {
      setBusy(null);
    }
  }

  const needsSetup = states.some((state) => state.status === 'not_configured');

  return (
    <KeyboardAvoidingView behavior="padding" style={styles.root}>
      <GlassBackdrop />
      <ScrollView
        contentContainerStyle={[
          styles.content,
          {
            paddingTop: insets.top + spacing.md,
            paddingBottom: insets.bottom + spacing.xl,
            paddingLeft: Math.max(insets.left, 0) + spacing.lg,
            paddingRight: Math.max(insets.right, 0) + spacing.lg,
          },
        ]}
        showsVerticalScrollIndicator={false}
      >
        <View style={styles.inner}>
          <ScreenHeader
            eyebrow="Tool connections"
            title="Connected accounts"
            subtitle="Google and Slack use real OAuth with device-secure token storage. Nothing shows as connected until the provider confirms it."
            left={<SidebarButton onPress={openSidebar} />}
          />

          <FormError
            message={error}
            action={
              <Pressable
                accessibilityRole="button"
                onPress={() => void load()}
                style={({ pressed }) => [styles.retryButton, pressed && styles.pressed]}
              >
                <Text style={styles.retryText}>Retry</Text>
              </Pressable>
            }
          />
          {notice ? (
            <View accessibilityRole="status" style={styles.success}>
              <Ionicons name="checkmark-circle-outline" size={18} color={colors.success} />
              <Text style={styles.successText}>{notice}</Text>
            </View>
          ) : null}

          {needsSetup ? (
            <GlassView style={styles.setup}>
              <Ionicons name="information-circle-outline" size={20} color={colors.warning} />
              <View style={styles.setupCopy}>
                <Text style={styles.setupTitle}>Some sign-ins need app configuration</Text>
                <Text style={styles.setupText}>
                  Set EXPO_PUBLIC_GOOGLE_OAUTH_CLIENT_ID and EXPO_PUBLIC_SLACK_OAUTH_CLIENT_ID in
                  EAS environment secrets, then rebuild. Unconfigured tools stay unavailable.
                </Text>
              </View>
            </GlassView>
          ) : null}

          {loading && states.length === 0 ? (
            <View style={styles.list} accessibilityRole="alert" accessibilityLabel="Checking account status">
              {[0, 1, 2, 3].map((index) => (
                <GlassView key={index} style={styles.card}>
                  <View style={styles.cardHeader}>
                    <Skeleton width={44} height={44} radius={radius.md} />
                    <View style={styles.cardCopy}>
                      <Skeleton width="46%" height={17} />
                      <Skeleton width="80%" height={13} />
                    </View>
                  </View>
                  <Skeleton width="100%" height={layout.touchTarget} radius={radius.pill} />
                </GlassView>
              ))}
            </View>
          ) : (
            <View style={styles.list}>
              {states.map((state) => {
                const isBusy = busy === state.id;
                const canConnect = state.configured && state.status !== 'connected';
                const identity = state.email || state.accountId;
                const tone = statusColor(state.status, colors);

                return (
                  <GlassView key={state.id} style={styles.card}>
                    <View style={styles.cardHeader}>
                      <View style={styles.iconWrap}>
                        <Ionicons
                          name={iconForConnection(state.id)}
                          size={22}
                          color={colors.accent}
                        />
                      </View>
                      <View style={styles.cardCopy}>
                        <Text style={styles.cardTitle}>{state.label}</Text>
                        <Text style={styles.cardDescription}>{state.description}</Text>
                        {identity ? <Text style={styles.email}>{identity}</Text> : null}
                      </View>
                      <View style={[styles.statusPill, { backgroundColor: softColor(tone) }]}>
                        <Ionicons name={STATUS_ICONS[state.status]} size={13} color={tone} />
                        <Text style={[styles.statusText, { color: tone }]}>
                          {STATUS_LABEL[state.status]}
                        </Text>
                      </View>
                    </View>

                    {state.unverified && state.status === 'connected' ? (
                      <Text style={styles.detail}>Saved sign-in; not verified in this session.</Text>
                    ) : null}
                    {state.detail ? (
                      <Text style={styles.detail}>{sanitizeConnectionMessage(state.detail)}</Text>
                    ) : null}

                    <View style={styles.actionsRow}>
                      <View style={styles.actionButtons}>
                        <Button
                          label={
                            state.status === 'expired' ||
                            state.status === 'reauthorization_required'
                              ? 'Reconnect'
                              : 'Connect'
                          }
                          onPress={() => void connect(state.id)}
                          disabled={!canConnect || isBusy}
                          loading={isBusy && canConnect}
                        />
                        {state.status === 'connected' ||
                        state.status === 'expired' ||
                        state.status === 'reauthorization_required' ? (
                          <Button
                            label="Disconnect"
                            variant="secondary"
                            onPress={() => void disconnect(state)}
                            disabled={isBusy}
                          />
                        ) : null}
                      </View>
                    </View>

                    <View style={styles.actionList}>
                      <Text style={styles.actionHeading}>Available to agents</Text>
                      <Text style={styles.actionItem}>
                        {state.status === 'connected' && !state.unverified
                          ? listConnectionActions(state.id).join(' · ')
                          : 'Connect and verify to enable these actions.'}
                      </Text>
                      {state.scopes.length > 0 ? (
                        <Text style={styles.actionItem}>
                          Granted: {state.scopes.join(', ')}
                        </Text>
                      ) : null}
                    </View>
                  </GlassView>
                );
              })}
            </View>
          )}

          <View style={styles.sectionHeader}>
            <Text style={styles.sectionTitle}>MCP servers</Text>
            <Text style={styles.sectionNote}>
              Discovered through your saved configs. Tools are registered through the existing MCP
              runtime and gated by plugin permissions.
            </Text>
          </View>
          <McpServersCard onNotice={setNotice} onError={setError} />

          <View style={styles.links}>
            <Pressable
              accessibilityRole="button"
              onPress={() => router.push('/marketplace' as Href)}
              style={({ pressed }) => [styles.linkCard, pressed && styles.pressed]}
            >
              <Ionicons name="storefront-outline" size={20} color={colors.accent} />
              <View style={styles.linkCopy}>
                <Text style={styles.linkTitle}>Tool Marketplace</Text>
                <Text style={styles.linkText}>Browse built-in, plugin, MCP and account tools.</Text>
              </View>
              <Ionicons name="chevron-forward" size={18} color={colors.textFaint} />
            </Pressable>
            <Pressable
              accessibilityRole="button"
              onPress={() => router.push('/tool-permissions' as Href)}
              style={({ pressed }) => [styles.linkCard, pressed && styles.pressed]}
            >
              <Ionicons name="key-outline" size={20} color={colors.accent} />
              <View style={styles.linkCopy}>
                <Text style={styles.linkTitle}>Tool permissions</Text>
                <Text style={styles.linkText}>Review grants and revoke access by agent.</Text>
              </View>
              <Ionicons name="chevron-forward" size={18} color={colors.textFaint} />
            </Pressable>
          </View>
        </View>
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
      gap: spacing.md,
    },
    inner: {
      width: '100%',
      maxWidth: layout.contentMaxWidth,
      alignSelf: 'center',
      gap: spacing.md,
    },
    retryButton: {
      minHeight: layout.touchTarget,
      justifyContent: 'center',
      paddingHorizontal: spacing.sm,
    },
    retryText: {
      color: colors.danger,
      fontSize: 13,
      fontWeight: '700',
    },
    success: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.sm,
      borderRadius: radius.md,
      backgroundColor: colors.successSoft,
      paddingVertical: spacing.sm,
      paddingHorizontal: spacing.md,
    },
    successText: {
      flex: 1,
      color: colors.success,
      fontSize: 13,
    },
    setup: {
      flexDirection: 'row',
      alignItems: 'flex-start',
      gap: spacing.md,
      padding: spacing.md,
      borderColor: `${colors.warning}44`,
    },
    setupCopy: {
      flex: 1,
      gap: 4,
    },
    setupTitle: {
      color: colors.warning,
      fontSize: 14,
      fontWeight: '700',
    },
    setupText: {
      color: colors.textMuted,
      fontSize: 13,
      lineHeight: 19,
    },
    list: {
      gap: spacing.md,
    },
    card: {
      padding: spacing.md,
      gap: spacing.md,
    },
    cardHeader: {
      flexDirection: 'row',
      alignItems: 'flex-start',
      gap: spacing.md,
    },
    iconWrap: {
      width: 44,
      height: 44,
      borderRadius: radius.md,
      backgroundColor: colors.accentSoft,
      alignItems: 'center',
      justifyContent: 'center',
    },
    cardCopy: {
      flex: 1,
      gap: 3,
    },
    cardTitle: {
      color: colors.text,
      fontSize: 16,
      fontWeight: '700',
    },
    cardDescription: {
      color: colors.textMuted,
      fontSize: 13,
      lineHeight: 18,
    },
    statusPill: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 5,
      borderRadius: radius.pill,
      paddingHorizontal: spacing.sm,
      paddingVertical: 6,
    },
    statusText: {
      fontSize: 11,
      fontWeight: '700',
    },
    email: {
      color: colors.text,
      fontSize: 13,
      marginTop: 2,
    },
    detail: {
      color: colors.warning,
      fontSize: 12,
      lineHeight: 17,
    },
    actionsRow: {
      flexDirection: 'row',
    },
    actionButtons: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      gap: spacing.sm,
      flexShrink: 1,
    },
    actionList: {
      gap: 2,
    },
    actionHeading: {
      color: colors.textMuted,
      fontSize: 12,
      fontWeight: '700',
      marginBottom: spacing.xs,
    },
    actionItem: {
      color: colors.textFaint,
      fontSize: 12,
      lineHeight: 17,
    },
    sectionHeader: {
      paddingTop: spacing.md,
      gap: 4,
    },
    sectionTitle: {
      color: colors.text,
      fontSize: 19,
      fontWeight: '700',
    },
    sectionNote: {
      color: colors.textMuted,
      fontSize: 13,
      lineHeight: 19,
    },
    links: {
      gap: spacing.sm,
    },
    linkCard: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.md,
      minHeight: layout.touchTarget,
      borderRadius: radius.md,
      backgroundColor: colors.surface,
      borderWidth: StyleSheet.hairlineWidth,
      borderColor: colors.border,
      padding: spacing.md,
    },
    linkCopy: {
      flex: 1,
      gap: 3,
    },
    linkTitle: {
      color: colors.text,
      fontSize: 14,
      fontWeight: '700',
    },
    linkText: {
      color: colors.textMuted,
      fontSize: 12,
      lineHeight: 17,
    },
    pressed: {
      opacity: 0.8,
    },
  });
