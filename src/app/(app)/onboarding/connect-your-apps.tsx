import Ionicons from '@expo/vector-icons/Ionicons';
import { router, useFocusEffect, type Href } from 'expo-router';
import { useCallback, useRef, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { AppText } from '@/shared/ui/AppText';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Button } from '@/shared/ui/Button';
import { FormError } from '@/shared/ui/FormError';
import { GlassBackdrop } from '@/shared/ui/GlassBackdrop';
import { GlassView } from '@/shared/ui/GlassView';
import { ScreenHeader } from '@/shared/ui/ScreenHeader';
import { SidebarButton } from '@/features/navigation';
import { Skeleton } from '@/shared/ui/Skeleton';
import { useSession } from '@/platform/auth/context';
import { useSidebar } from '@/shared/shell/sidebar-context';
import { useAppTheme, useStyles, type AppTheme } from '@/shared/theme/context';
import {
  connectGoogle,
  listGoogleConnectionStates,
  sanitizeConnectionMessage,
} from '@/platform/connections/google';
import {
  connectSlack,
  listSlackConnectionStates,
} from '@/platform/connections/slack';
import { listConnectionActions } from '@/platform/connections/api';
import type { ConnectionId, ConnectionState } from '@/platform/connections/types';
import { layout, radius, spacing } from '@/shared/theme/theme';

type AppCard = {
  id: ConnectionId;
  title: string;
  description: string;
  icon: keyof typeof Ionicons.glyphMap;
};

const APPS: AppCard[] = [
  {
    id: 'gmail',
    title: 'Gmail',
    description: 'Search, read, draft and send mail with approval.',
    icon: 'mail-outline',
  },
  {
    id: 'slack',
    title: 'Slack',
    description: 'List public channels with a read-only connection.',
    icon: 'chatbubbles-outline',
  },
  {
    id: 'google_drive',
    title: 'Google Drive',
    description: 'Search files and read permitted text files.',
    icon: 'folder-open-outline',
  },
];

function actionLabel(state: ConnectionState | undefined): string {
  if (!state || state.status === 'disconnected' || state.status === 'not_configured') {
    return 'Connect';
  }

  if (state.status === 'connected') {
    return 'Connected';
  }

  return 'Reconnect';
}

export default function ConnectYourAppsScreen() {
  const { colors } = useAppTheme();
  const styles = useStyles(makeStyles);
  const insets = useSafeAreaInsets();
  const { user } = useSession();
  const { open: openSidebar } = useSidebar();
  const [states, setStates] = useState<ConnectionState[]>([]);
  const [busy, setBusy] = useState<ConnectionId | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const requestId = useRef(0);
  const hasLoaded = useRef(false);

  const load = useCallback(async () => {
    if (!user) {
      return;
    }

    const current = ++requestId.current;

    try {
      const [googleStates, slackStates] = await Promise.all([
        listGoogleConnectionStates(user.id, false),
        listSlackConnectionStates(user.id, false),
      ]);

      if (requestId.current !== current) {
        return;
      }

      setStates([...googleStates, ...slackStates]);
      hasLoaded.current = true;
      setError(null);
    } catch (loadError) {
      if (requestId.current !== current) {
        return;
      }

      setError(
        sanitizeConnectionMessage(
          loadError instanceof Error ? loadError.message : 'Could not check connected apps.'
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
    }, [load])
  );

  if (!user) {
    return null;
  }

  const activeUser = user;

  async function connect(id: ConnectionId) {
    setBusy(id);
    setError(null);
    requestId.current += 1;

    try {
      const state =
        id === 'slack'
          ? await connectSlack(activeUser.id)
          : await connectGoogle(activeUser.id, id);
      setStates((current) => current.map((item) => (item.id === id ? state : item)));
    } catch (connectError) {
      const message =
        connectError instanceof Error
          ? sanitizeConnectionMessage(connectError.message)
          : 'Could not connect this app.';

      if (!message.toLowerCase().includes('cancel')) {
        setError(message);
      }

      await load();
    } finally {
      setBusy(null);
    }
  }

  const connectedCount = states.filter((state) => state.status === 'connected').length;

  return (
    <View style={styles.root}>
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
            eyebrow="OPTIONAL SETUP"
            title="Connect your apps"
            subtitle="Only if you want ORBIT to work inside them. Nothing is shared until you connect an app, and you can disconnect later."
            left={<SidebarButton onPress={openSidebar} />}
            right={
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Skip app setup"
                onPress={() => router.back()}
                style={({ pressed }) => [styles.skipButton, pressed && styles.pressed]}
              >
                <AppText style={styles.skipText}>Skip for now</AppText>
              </Pressable>
            }
          />

          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Manage apps installed on this phone"
            onPress={() => router.push('/app-connections' as Href)}
            style={({ pressed }) => [styles.deviceAppsCard, pressed && styles.pressed]}
          >
            <View style={styles.deviceAppsIcon}>
              <Ionicons name="phone-portrait-outline" size={22} color={colors.accent} />
            </View>
            <View style={styles.deviceAppsCopy}>
              <AppText style={styles.deviceAppsTitle}>Apps on this phone</AppText>
              <AppText style={styles.deviceAppsText}>
                Connect WhatsApp, Telegram, Gmail or any installed app. You approve every action.
              </AppText>
            </View>
            <Ionicons name="chevron-forward" size={19} color={colors.accent} />
          </Pressable>

          <FormError
            message={error}
            action={
              <Pressable
                accessibilityRole="button"
                onPress={() => void load()}
                style={({ pressed }) => [styles.retryButton, pressed && styles.pressed]}
              >
                <AppText style={styles.retryText}>Retry</AppText>
              </Pressable>
            }
          />

          {loading && states.length === 0 ? (
            <View style={styles.list} accessibilityRole="alert" accessibilityLabel="Checking app status">
              {APPS.map((app) => (
                <GlassView key={app.id} style={styles.card}>
                  <View style={styles.cardHeader}>
                    <Skeleton width={44} height={44} radius={radius.md} />
                    <View style={styles.cardCopy}>
                      <Skeleton width="42%" height={12} />
                      <Skeleton width="72%" height={18} />
                      <Skeleton width="90%" height={13} />
                    </View>
                  </View>
                  <Skeleton width="100%" height={layout.touchTarget} radius={radius.pill} />
                </GlassView>
              ))}
            </View>
          ) : (
            <View style={styles.list}>
              {APPS.map((app) => {
                const state = states.find((item) => item.id === app.id);
                const connected = state?.status === 'connected';
                const configured = state?.configured ?? false;
                const isBusy = busy === app.id;
                const identity = state?.accountId || state?.email;

                return (
                  <GlassView key={app.id} style={styles.card}>
                    <View style={styles.cardHeader}>
                      <View style={styles.iconWrap}>
                        <Ionicons name={app.icon} size={22} color={colors.accent} />
                      </View>
                      <View style={styles.cardCopy}>
                        <AppText style={styles.cardTitle}>{app.title}</AppText>
                        <AppText style={styles.cardDescription}>{app.description}</AppText>
                        {identity ? <AppText style={styles.identity}>{identity}</AppText> : null}
                        {state?.detail && !connected ? (
                          <AppText style={styles.cardDetail}>
                            {sanitizeConnectionMessage(state.detail)}
                          </AppText>
                        ) : null}
                      </View>
                    </View>

                    <View style={styles.permissionSummary}>
                      <AppText style={styles.permissionHeading}>
                        {connected ? 'What ORBIT can do' : 'What you would enable'}
                      </AppText>
                      <AppText style={styles.permissionText}>
                        {connected || state?.status === 'refreshing'
                          ? listConnectionActions(app.id).join(' · ')
                          : 'Connect to enable these actions. ORBIT still asks before sending anything.'}
                      </AppText>
                    </View>

                    <View style={styles.cardFooter}>
                      <AppText
                        style={[
                          styles.statusLabel,
                          {
                            color: connected
                              ? colors.success
                              : state?.status === 'offline'
                                ? colors.warning
                                : colors.textFaint,
                          },
                        ]}
                      >
                        {state?.status === 'offline'
                          ? 'Offline — retry when connected'
                          : connected
                            ? `Connected${state.unverified ? ' (unverified)' : ''}`
                            : configured
                              ? 'Not connected'
                              : 'Not available on this build'}
                      </AppText>
                      <Button
                        label={actionLabel(state)}
                        variant={connected ? 'secondary' : 'primary'}
                        onPress={() => void connect(app.id)}
                        disabled={connected || !configured || isBusy}
                        loading={isBusy}
                      />
                    </View>
                  </GlassView>
                );
              })}
            </View>
          )}

          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Browse the Plugin Marketplace"
            onPress={() => router.push('/marketplace' as Href)}
            style={({ pressed }) => [styles.moreCard, pressed && styles.pressed]}
          >
            <View style={styles.moreIcon}>
              <Ionicons name="storefront-outline" size={22} color={colors.accent} />
            </View>
            <View style={styles.moreCopy}>
              <AppText style={styles.moreTitle}>And more apps</AppText>
              <AppText style={styles.moreText}>
                Browse the Plugin Marketplace for trusted plugins and MCP tool servers.
              </AppText>
            </View>
            <Ionicons name="arrow-forward" size={19} color={colors.accent} />
          </Pressable>

          <View style={styles.footer}>
            <AppText style={styles.footerCount}>
              {connectedCount} of {APPS.length} connected
            </AppText>
            <Button
              label="Manage connections"
              variant="secondary"
              onPress={() => router.push('/connections' as Href)}
            />
            <Button label="Start chatting" onPress={() => router.navigate('/chat' as Href)} />
          </View>
        </View>
      </ScrollView>
    </View>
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
    skipButton: {
      alignItems: 'center',
      justifyContent: 'center',
      minHeight: layout.touchTarget,
      borderRadius: radius.pill,
      backgroundColor: colors.surfaceAlt,
      paddingHorizontal: spacing.md,
    },
    pressed: {
      opacity: 0.8,
    },
    skipText: {
      color: colors.text,
      fontSize: 13,
      fontWeight: '700',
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
    list: {
      gap: spacing.sm,
    },
    deviceAppsCard: {
      alignItems: 'center',
      backgroundColor: colors.surface,
      borderColor: colors.border,
      borderRadius: radius.md,
      borderWidth: 1,
      flexDirection: 'row',
      gap: spacing.md,
      minHeight: layout.touchTarget,
      padding: spacing.md,
    },
    deviceAppsIcon: {
      alignItems: 'center',
      backgroundColor: colors.accentSoft,
      borderRadius: radius.md,
      height: 44,
      justifyContent: 'center',
      width: 44,
    },
    deviceAppsCopy: {
      flex: 1,
      gap: 3,
    },
    deviceAppsTitle: {
      color: colors.text,
      fontSize: 15,
      fontWeight: '700',
    },
    deviceAppsText: {
      color: colors.textMuted,
      fontSize: 12,
      lineHeight: 17,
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
    identity: {
      color: colors.text,
      fontSize: 12,
      fontWeight: '600',
      marginTop: 2,
    },
    cardDetail: {
      color: colors.warning,
      fontSize: 12,
      lineHeight: 17,
      marginTop: 4,
    },
    permissionSummary: {
      gap: 2,
      paddingVertical: spacing.xs,
    },
    permissionHeading: {
      color: colors.textMuted,
      fontSize: 11,
      fontWeight: '700',
      textTransform: 'uppercase',
      letterSpacing: 0.6,
    },
    permissionText: {
      color: colors.textFaint,
      fontSize: 12,
      lineHeight: 17,
    },
    cardFooter: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      gap: spacing.md,
    },
    statusLabel: {
      flex: 1,
      fontSize: 12,
      fontWeight: '700',
    },
    moreCard: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.md,
      minHeight: layout.touchTarget,
      borderRadius: radius.md,
      borderWidth: 1,
      borderStyle: 'dashed',
      borderColor: colors.border,
      backgroundColor: colors.surface,
      padding: spacing.md,
    },
    moreIcon: {
      width: 44,
      height: 44,
      borderRadius: radius.md,
      backgroundColor: colors.accentSoft,
      alignItems: 'center',
      justifyContent: 'center',
    },
    moreCopy: {
      flex: 1,
      gap: 3,
    },
    moreTitle: {
      color: colors.text,
      fontSize: 15,
      fontWeight: '700',
    },
    moreText: {
      color: colors.textMuted,
      fontSize: 12,
      lineHeight: 17,
    },
    footer: {
      gap: spacing.sm,
      paddingTop: spacing.sm,
    },
    footerCount: {
      color: colors.textFaint,
      fontSize: 12,
      textAlign: 'center',
    },
  });
