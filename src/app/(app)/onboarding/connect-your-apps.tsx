import Ionicons from '@expo/vector-icons/Ionicons';
import { router, useFocusEffect, type Href } from 'expo-router';
import { useCallback, useRef, useState } from 'react';
import {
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
import { ScreenHeader } from '@/components/ScreenHeader';
import { SidebarButton } from '@/components/SidebarButton';
import { Skeleton } from '@/components/Skeleton';
import { useSession } from '@/context/auth';
import { useSidebar } from '@/context/sidebar';
import { useAppTheme, useStyles, type AppTheme } from '@/context/theme';
import {
  connectGoogle,
  listGoogleConnectionStates,
  sanitizeConnectionMessage,
} from '@/lib/connections/google';
import {
  connectSlack,
  listSlackConnectionStates,
} from '@/lib/connections/slack';
import { listConnectionActions } from '@/lib/connections/api';
import type { ConnectionId, ConnectionState } from '@/lib/connections/types';
import { fonts, layout, radius, spacing, typography } from '@/theme';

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
    id: 'google_calendar',
    title: 'Google Calendar',
    description: 'Find events and create or change events with approval.',
    icon: 'calendar-outline',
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
            title="Connect your apps."
            subtitle="Bring your favorite tools into ORBIT and let your personal agent help you get things done."
            left={<SidebarButton onPress={openSidebar} />}
            right={
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Skip app setup"
                onPress={() => router.back()}
                style={({ pressed }) => [styles.skipButton, pressed && styles.pressed]}
              >
                <Text style={styles.skipText}>Skip</Text>
              </Pressable>
            }
          />

          <GlassView style={styles.intro}>
            <View style={styles.introIcon}>
              <Ionicons name="sparkles-outline" size={22} color={colors.accent} />
            </View>
            <View style={styles.introCopy}>
              <Text style={styles.introTitle}>Start with what you use every day</Text>
              <Text style={styles.introText}>
                Sign in now or later from Settings. Tokens stay in this device&apos;s secure storage, and
                nothing shows as connected until the provider confirms it.
              </Text>
            </View>
            <View style={styles.countPill}>
              <Text style={styles.countText}>{connectedCount}/4</Text>
            </View>
          </GlassView>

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
              {APPS.map((app, index) => {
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
                        <Text style={styles.step}>0{index + 1}</Text>
                        <Text style={styles.cardTitle}>{app.title}</Text>
                        <Text style={styles.cardDescription}>{app.description}</Text>
                        {identity ? <Text style={styles.identity}>{identity}</Text> : null}
                        {state?.detail && !connected ? (
                          <Text style={styles.cardDetail}>
                            {sanitizeConnectionMessage(state.detail)}
                          </Text>
                        ) : null}
                      </View>
                    </View>

                    <View style={styles.permissionSummary}>
                      <Text style={styles.permissionHeading}>Available to agents</Text>
                      <Text style={styles.permissionText}>
                        {connected || state?.status === 'refreshing'
                          ? listConnectionActions(app.id).join(' · ')
                          : 'Connect to enable these actions.'}
                      </Text>
                    </View>

                    <View style={styles.cardFooter}>
                      <Text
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
                              : 'Setup needed'}
                      </Text>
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
              <Text style={styles.moreTitle}>And more apps</Text>
              <Text style={styles.moreText}>
                Browse the Plugin Marketplace for trusted plugins and MCP tool servers.
              </Text>
            </View>
            <Ionicons name="arrow-forward" size={19} color={colors.accent} />
          </Pressable>

          <View style={styles.footer}>
            <Button
              label="Manage connections"
              variant="secondary"
              onPress={() => router.push('/connections' as Href)}
            />
            <Button label="Continue to ORBIT" onPress={() => router.navigate('/chat' as Href)} />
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
      minHeight: layout.touchTarget,
      minWidth: 72,
      alignItems: 'center',
      justifyContent: 'center',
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
    intro: {
      flexDirection: 'row',
      alignItems: 'flex-start',
      gap: spacing.md,
      padding: spacing.md,
    },
    introIcon: {
      width: 44,
      height: 44,
      borderRadius: radius.md,
      backgroundColor: colors.accentSoft,
      alignItems: 'center',
      justifyContent: 'center',
    },
    introCopy: {
      flex: 1,
      gap: 4,
    },
    introTitle: {
      color: colors.text,
      fontFamily: fonts.serif,
      fontSize: 17,
      fontWeight: '700',
    },
    introText: {
      color: colors.textMuted,
      fontSize: 13,
      lineHeight: 19,
    },
    countPill: {
      borderRadius: radius.pill,
      backgroundColor: colors.successSoft,
      paddingHorizontal: spacing.sm,
      paddingVertical: 6,
    },
    countText: {
      color: colors.success,
      fontSize: 12,
      fontWeight: '700',
    },
    list: {
      gap: spacing.sm,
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
    step: {
      color: colors.accent,
      ...typography.overline,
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
  });
