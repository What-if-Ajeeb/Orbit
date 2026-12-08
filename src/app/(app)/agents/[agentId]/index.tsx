import { useLocalSearchParams } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { useEffect, useState } from 'react';
import { ActivityIndicator, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { AgentChatView } from '@/components/AgentChatView';
import { AgentChannelsSection } from '@/features/agents';
import { EmptyState } from '@/shared/ui/EmptyState';
import { GlassBackdrop } from '@/shared/ui/GlassBackdrop';
import { ScreenHeader } from '@/shared/ui/ScreenHeader';
import { SidebarButton } from '@/components/SidebarButton';
import { useSession } from '@/platform/auth/context';
import { useSidebar } from '@/shared/shell/sidebar-context';
import { useAppTheme, useStyles, type AppTheme } from '@/shared/theme/context';
import { resolveAgentIdentity } from '@/engine/permissions/agents';
import type { AgentIdentity } from '@/engine/permissions/index';
import { spacing } from '@/shared/theme/theme';

export default function AgentChatScreen() {
  const { colors } = useAppTheme();
  const styles = useStyles(makeStyles);
  const db = useSQLiteContext();
  const { user } = useSession();
  const { open: openSidebar } = useSidebar();
  const insets = useSafeAreaInsets();
  const params = useLocalSearchParams<{ agentId?: string }>();
  const rawId = params.agentId;
  const agentId = typeof rawId === 'string' ? decodeURIComponent(rawId) : '';
  const [agent, setAgent] = useState<AgentIdentity | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (!user || !agentId) {
      return;
    }

    let active = true;

    void resolveAgentIdentity(db, user.id, agentId)
      .then((found) => {
        if (active) {
          setAgent(found);
        }
      })
      .catch((error: unknown) => {
        console.warn('Could not resolve the agent.', error);
      })
      .finally(() => {
        if (active) {
          setLoading(false);
        }
      });

    return () => {
      active = false;
    };
  }, [agentId, db, user]);

  if (!user) {
    return null;
  }

  if (loading) {
    return (
      <View style={styles.centered}>
        <ActivityIndicator color={colors.accent} />
      </View>
    );
  }

  if (!agent) {
    return (
      <View style={styles.root}>
        <GlassBackdrop />
        <View style={[styles.header, { paddingTop: insets.top + spacing.md }]}>
          <ScreenHeader title="Agent not found" left={<SidebarButton onPress={openSidebar} />} />
        </View>
        <EmptyState
          icon="alert-circle-outline"
          title="No agent with this ID"
          message="It may have been removed from this device."
        />
      </View>
    );
  }

  return (
    <AgentChatView
      agent={agent}
      agentId={agent.id}
      headerAccessory={<AgentChannelsSection agentId={agent.id} />}
    />
  );
}

const makeStyles = ({ colors }: AppTheme) =>
  StyleSheet.create({
    root: {
      flex: 1,
      backgroundColor: colors.background,
    },
    centered: {
      flex: 1,
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: colors.background,
    },
    header: {
      paddingHorizontal: spacing.lg,
    },
  });
