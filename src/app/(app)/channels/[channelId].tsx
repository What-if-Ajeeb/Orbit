import { useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, AppState, StyleSheet, View } from 'react-native';
import { AppText } from '@/shared/ui/AppText';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { AgentChatView , ChatChannelsBar , ensureWelcomeMessage } from '@/features/chat';
import { EmptyState } from '@/shared/ui/EmptyState';
import { GlassBackdrop } from '@/shared/ui/GlassBackdrop';
import { SidebarButton, useScope } from '@/features/navigation';
import { useChannelPlugins , useChannels } from '@/features/channels';
import { useSession } from '@/platform/auth/context';
import { useSidebar } from '@/shared/shell/sidebar-context';
import { useAppTheme, useStyles, type AppTheme } from '@/shared/theme/context';
import { loadAiSettings, isAiConfigured } from '@/engine/ai/settings';
import { ChannelError, getChannelStore, type Channel } from '@/engine/channels/index';
import { getChatStore } from '@/engine/chat/chat';
import { channelOwnerAgent } from '@/engine/permissions/agents';
import { spacing, typography } from '@/shared/theme/theme';

type ChannelScreenState =
  | { status: 'loading' }
  | { status: 'ready'; channel: Channel; conversationId: number }
  | { status: 'missing' }
  | { status: 'error'; message: string };

function paramValue(value: string | string[] | undefined): string | null {
  const candidate = Array.isArray(value) ? value[0] : value;

  return candidate && candidate.trim() ? candidate : null;
}

/**
 * A channel owns exactly one conversation. Opening the screen creates it on
 * first use, inserts the one-time local welcome, and marks the channel read
 * only while the screen is focused and the app is active.
 */
export default function ChannelScreen() {
  const { colors } = useAppTheme();
  const styles = useStyles(makeStyles);
  const insets = useSafeAreaInsets();
  const db = useSQLiteContext();
  const router = useRouter();
  const { user } = useSession();
  const { open: openSidebar } = useSidebar();
  const { markChannelRead } = useChannels();
  const { setScope } = useScope();
  const plugins = useChannelPlugins();
  const params = useLocalSearchParams<{ channelId?: string | string[] }>();
  const channelId = paramValue(params.channelId);
  const [state, setState] = useState<ChannelScreenState>({ status: 'loading' });

  // Opening a channel narrows the app-wide scope to it; leaving the channel
  // keeps the scope until the user picks another one.
  useEffect(() => {
    if (channelId) {
      setScope({ kind: 'channel', channelId });
    }
  }, [channelId, setScope]);

  const pluginNameFor = useCallback(
    (pluginId: string | null) =>
      pluginId ? plugins.find((plugin) => plugin.id === pluginId)?.name ?? null : null,
    [plugins]
  );

  const pluginIconFor = useCallback(
    (pluginId: string | null) =>
      pluginId ? plugins.find((plugin) => plugin.id === pluginId)?.icon ?? null : null,
    [plugins]
  );

  const markRead = useCallback(() => {
    if (!channelId || AppState.currentState !== 'active') {
      return;
    }

    void markChannelRead(channelId).catch(() => {
      // Unread state is cosmetic; a failed read pointer must not block chat.
    });
  }, [channelId, markChannelRead]);

  useFocusEffect(
    useCallback(() => {
      markRead();
      const subscription = AppState.addEventListener('change', (next) => {
        if (next === 'active') {
          markRead();
        }
      });

      return () => subscription.remove();
    }, [markRead])
  );

  useFocusEffect(
    useCallback(() => {
      if (!user || !channelId) {
        setState({ status: 'missing' });
        return;
      }

      let active = true;

      void (async () => {
        try {
          const { channel, conversationId } = await getChannelStore(
            db
          ).getOrCreateChannelConversation(user.id, channelId);
          const settings = await loadAiSettings();

          await ensureWelcomeMessage({
            store: getChatStore(db),
            userId: user.id,
            conversationId,
            trigger: 'channel-first-open',
            channelName: channel.name,
            purpose: channel.purpose,
            pluginId: channel.pluginId,
            pluginName: pluginNameFor(channel.pluginId),
            aiConfigured: isAiConfigured(settings),
          });

          if (active) {
            setState({ status: 'ready', channel, conversationId });
          }
        } catch (loadError) {
          if (!active) {
            return;
          }

          if (loadError instanceof ChannelError && loadError.code === 'not-found') {
            setState({ status: 'missing' });
            return;
          }

          setState({
            status: 'error',
            message:
              loadError instanceof Error
                ? loadError.message
                : 'This channel could not be opened.',
          });
        }
      })();

      return () => {
        active = false;
      };
    }, [channelId, db, pluginNameFor, user])
  );

  if (state.status === 'ready') {
    const pluginName = pluginNameFor(state.channel.pluginId);
    const pluginIconName = pluginIconFor(state.channel.pluginId);

    return (
      <AgentChatView
        key={state.channel.id}
        agent={channelOwnerAgent(state.channel.ownerAgentId)}
        showAddMenu
        channel={{
          id: state.channel.id,
          name: state.channel.name,
          purpose: state.channel.purpose,
          pluginId: state.channel.pluginId,
          pluginIcon: pluginIconName,
          onlyBoundPluginTools: state.channel.onlyBoundPluginTools,
          ownerAgentId: state.channel.ownerAgentId,
          conversationId: state.conversationId,
          pluginName,
        }}
        headerAccessory={<ChatChannelsBar activeChannelId={state.channel.id} />}
      />
    );
  }

  return (
    <View style={[styles.root, { paddingTop: insets.top + spacing.sm }]}>
      <GlassBackdrop />
      <View style={styles.topBar}>
        <SidebarButton onPress={openSidebar} />
      </View>

      {state.status === 'loading' ? (
        <View style={styles.centered}>
          <ActivityIndicator color={colors.accent} />
          <AppText style={styles.loadingText}>Opening channel…</AppText>
        </View>
      ) : state.status === 'missing' ? (
        <EmptyState
          icon="chatbubbles-outline"
          title="Channel not found"
          message="This channel was archived or removed. Pick another one from the sidebar."
          actionLabel="Go back"
          onAction={() => router.back()}
        />
      ) : (
        <EmptyState
          icon="alert-circle-outline"
          title="Could not open channel"
          message={state.message}
          actionLabel="Go back"
          onAction={() => router.back()}
        />
      )}
    </View>
  );
}

const makeStyles = ({ colors }: AppTheme) =>
  StyleSheet.create({
    root: {
      flex: 1,
      backgroundColor: colors.background,
    },
    topBar: {
      paddingHorizontal: spacing.md,
      paddingBottom: spacing.xs,
    },
    centered: {
      flex: 1,
      alignItems: 'center',
      justifyContent: 'center',
      gap: spacing.sm,
    },
    loadingText: {
      color: colors.textMuted,
      ...typography.bodySmall,
    },
    icon: {
      color: colors.accent,
      fontSize: 20,
      fontWeight: '700',
    },
  });
