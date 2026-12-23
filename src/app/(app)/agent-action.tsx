import { useFocusEffect, useLocalSearchParams } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { useCallback, useState } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import { AppText } from '@/shared/ui/AppText';

import { AgentActionCard } from '@/features/chat';
import { useSession } from '@/platform/auth/context';
import { useStyles, type AppTheme } from '@/shared/theme/context';
import { DetailTopBar, useBottomContentInset } from '@/features/navigation';
import { getAgentAction } from '@/engine/agent-actions/service';
import type { AgentActionRecord } from '@/engine/agent-actions/types';
import { radius, spacing } from '@/shared/theme/theme';

export default function AgentActionScreen() {
  const styles = useStyles(makeStyles);
  const db = useSQLiteContext();
  const bottomInset = useBottomContentInset();
  const { user } = useSession();
  const params = useLocalSearchParams<{ id?: string | string[] }>();
  const id = Array.isArray(params.id) ? params.id[0] : params.id;
  const [action, setAction] = useState<AgentActionRecord | null>(null);

  useFocusEffect(
    useCallback(() => {
      let active = true;

      void (async () => {
        if (!user || !id) {
          return;
        }

        try {
          const found = await getAgentAction(db, id);

          if (active) {
            setAction(found && found.userId === user.id ? found : null);
          }
        } catch {
          if (active) {
            setAction(null);
          }
        }
      })();

      return () => {
        active = false;
      };
    }, [db, id, user])
  );

  return (
    <View style={styles.root}>
      <DetailTopBar title="Agent action" fallback={"/chat" as never} />
      <ScrollView
        contentContainerStyle={[styles.content, { paddingBottom: bottomInset }]}
        showsVerticalScrollIndicator={false}
      >
        <AppText style={styles.intro}>
          Review the exact target and payload. Nothing runs until you approve it, and editing
          invalidates approval.
        </AppText>

        {id ? (
          <AgentActionCard key={id} actionId={id} />
        ) : (
          <View style={styles.empty}>
            <AppText style={styles.emptyText}>This action is no longer available.</AppText>
          </View>
        )}

        {action?.trace ? (
          <View style={styles.traceBox}>
            <AppText style={styles.sectionLabel}>Execution trace</AppText>
            <AppText selectable style={styles.traceText}>
              {action.trace}
            </AppText>
          </View>
        ) : null}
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
      flexGrow: 1,
      gap: spacing.sm,
      padding: spacing.md,
      paddingBottom: spacing.xl,
    },
    intro: {
      color: colors.textMuted,
      fontSize: 13,
      lineHeight: 19,
    },
    empty: {
      borderRadius: radius.md,
      backgroundColor: colors.surfaceAlt,
      padding: spacing.md,
    },
    emptyText: {
      color: colors.textMuted,
      fontSize: 13,
    },
    traceBox: {
      gap: 4,
      borderRadius: radius.md,
      backgroundColor: colors.surfaceAlt,
      padding: spacing.md,
    },
    sectionLabel: {
      color: colors.textFaint,
      fontSize: 10,
      fontWeight: '800',
      letterSpacing: 1,
      textTransform: 'uppercase',
    },
    traceText: {
      color: colors.textMuted,
      fontFamily: 'monospace',
      fontSize: 11,
      lineHeight: 16,
    },
  });
