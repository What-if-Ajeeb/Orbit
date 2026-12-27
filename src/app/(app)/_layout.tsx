import { Stack, router, usePathname, type Href } from 'expo-router';
import { useEffect } from 'react';
import { AppState, Platform, StyleSheet, View } from 'react-native';
import { useSQLiteContext } from 'expo-sqlite';

import {
  AppSidebar,
  BottomNavigationProvider,
  NavigationFooter,
  NavigationFooterProvider,
  OrientationController,
  ScopeProvider,
  TabletShell,
  useNavigationFooter,
} from '@/features/navigation';
import { PermissionHost } from '@/features/permissions';
import { PluginApprovalHost , PluginPlatformProvider } from '@/features/plugins';
import { BuddyReactionProvider } from '@/features/buddy';
import { setBuddyVoiceActive } from '@/engine/buddy/runtime-state';
import { ChannelsProvider } from '@/features/channels';
import { SidebarProvider } from '@/shared/shell/sidebar-context';
import { TabletLayoutProvider, useTabletLayout } from '@/platform/layout/tablet-layout-context';
import { useAppTheme, useStyles, type AppTheme } from '@/shared/theme/context';
import { setOrbitDb } from '@/engine/harness/plugins/orbit-session';
import { permissionManager } from '@/engine/permissions/index';
import { SafetyTrash } from '@/engine/safety/trash';
import { scheduleAfterPaint } from '@/shared/utils/afterPaint';

function NotificationRedirect() {
  useEffect(() => {
    if (Platform.OS === 'web') {
      return;
    }

    let subscription: { remove: () => void } | null = null;
    let cancelled = false;

    const cancelScheduled = scheduleAfterPaint(() => {
      void (async () => {
        try {
          const Notifications = await import('expo-notifications');

          if (cancelled) {
            return;
          }

          const handleResponse: Parameters<
            typeof Notifications.addNotificationResponseReceivedListener
          >[0] = (response) => {
            const url = response.notification.request.content.data?.url;

            if (typeof url === 'string') {
              router.navigate(url as Href);
              Notifications.clearLastNotificationResponse();
            }
          };

          const lastResponse = Notifications.getLastNotificationResponse();

          if (lastResponse) {
            handleResponse(lastResponse);
          }

          subscription = Notifications.addNotificationResponseReceivedListener(handleResponse);
        } catch (error) {
          console.warn('Notification navigation is unavailable.', error);
        }
      })();
    }, 200);

    return () => {
      cancelled = true;
      cancelScheduled();
      subscription?.remove();
    };
  }, []);

  return null;
}

function SafetyLifecycle() {
  const db = useSQLiteContext();

  useEffect(() => {
    void new SafetyTrash(db).purgeExpired().catch(() => {
      // Retention cleanup is best effort; a failure must not block the app.
    });
  }, [db]);

  return null;
}

function AppLayoutContent() {
  const { colors } = useAppTheme();
  const styles = useStyles(makeStyles);
  const db = useSQLiteContext();
  const { layout: responsive } = useTabletLayout();
  const { reserve } = useNavigationFooter();
  const pathname = usePathname();
  const voiceRoute = pathname.startsWith('/voice');

  useEffect(() => {
    setBuddyVoiceActive(voiceRoute);
    return () => setBuddyVoiceActive(false);
  }, [voiceRoute]);

  useEffect(() => {
    setOrbitDb(db);
    permissionManager.attach(db);

    // Permission audits are buffered; persist them before the OS suspends us.
    const subscription = AppState.addEventListener('change', (state) => {
      if (state !== 'active') {
        void permissionManager.flushAudit();
      }
    });

    return () => {
      subscription.remove();
      void permissionManager.flushAudit();
    };
  }, [db]);

  return (
    <View style={styles.root}>
      <OrientationController />
      <NotificationRedirect />
      <SafetyLifecycle />

      <TabletShell>
        <Stack
          screenOptions={{
            headerShown: false,
            contentStyle: {
              backgroundColor: colors.background,
              // Floating pill reserve; screens add only their own content gap.
              paddingBottom: reserve,
            },
            animation: 'slide_from_right',
          }}
        >
          <Stack.Screen name="(tabs)" />
          <Stack.Screen name="task/[id]" />
          <Stack.Screen name="projects" />
          <Stack.Screen name="artifact" />
          <Stack.Screen name="agents/index" />
          <Stack.Screen name="agents/[agentId]/index" />
          <Stack.Screen name="agents/[agentId]/tools" />
          <Stack.Screen name="channels/[channelId]" />
          <Stack.Screen name="conversations" />
          <Stack.Screen
            name="voice"
            options={{
              presentation: 'fullScreenModal',
              animation: 'slide_from_bottom',
              contentStyle: { backgroundColor: colors.background, paddingBottom: 0 },
            }}
          />
          <Stack.Screen name="connections" />
          <Stack.Screen name="onboarding/connect-your-apps" />
          <Stack.Screen name="app-connections" />
          <Stack.Screen name="marketplace" />
          <Stack.Screen name="tool-permissions" />
          <Stack.Screen name="approvals" />
          <Stack.Screen name="harness" />
          <Stack.Screen name="permissions" />
          <Stack.Screen name="calendar" />
          <Stack.Screen name="events" />
          <Stack.Screen name="telemetry" />
          <Stack.Screen name="policy" />
          <Stack.Screen name="plugins/index" />
          <Stack.Screen name="plugins/my-plugins" />
          <Stack.Screen name="plugins/builder" />
          <Stack.Screen name="plugins/[pluginId]" />
          <Stack.Screen name="plugin/[pluginId]" />
          <Stack.Screen name="settings/artifacts" />
          <Stack.Screen name="settings/buddy-reactions" />
          <Stack.Screen name="settings/buddy-chat" />
          <Stack.Screen name="settings/appearance" />
          <Stack.Screen name="settings/ai-connection" />
          <Stack.Screen name="settings/models" />
          <Stack.Screen name="settings/memory" />
          <Stack.Screen name="settings/mcp" />
          <Stack.Screen name="settings/navigation" />
          <Stack.Screen name="settings/notifications" />
          <Stack.Screen name="settings/data" />
          <Stack.Screen name="settings/account" />
          <Stack.Screen name="buddy/index" />
          <Stack.Screen name="buddy/[...rest]" />
        </Stack>
      </TabletShell>

      {!voiceRoute ? <NavigationFooter /> : null}
      {!responsive.persistentSidebar ? <AppSidebar /> : null}
      <PermissionHost />
      <PluginApprovalHost />
    </View>
  );
}

export default function AppLayout() {
  return (
    <PluginPlatformProvider>
      <SidebarProvider>
        <ChannelsProvider>
          <ScopeProvider>
            <BottomNavigationProvider>
              <TabletLayoutProvider>
                <NavigationFooterProvider>
                  <BuddyReactionProvider>
                    <AppLayoutContent />
                  </BuddyReactionProvider>
                </NavigationFooterProvider>
              </TabletLayoutProvider>
            </BottomNavigationProvider>
          </ScopeProvider>
        </ChannelsProvider>
      </SidebarProvider>
    </PluginPlatformProvider>
  );
}

const makeStyles = ({ colors }: AppTheme) =>
  StyleSheet.create({
    root: {
      flex: 1,
      backgroundColor: colors.background,
    },
  });
