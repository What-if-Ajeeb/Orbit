import { useFocusEffect } from 'expo-router';
import { AlertCircle, Clock3, Inbox } from 'lucide-react-native';
import { useCallback, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { useSQLiteContext } from 'expo-sqlite';

import { SettingsGroup } from '@/components/settings/SettingsGroup';
import { SettingsRow } from '@/components/settings/SettingsRow';
import { SettingsScreen } from '@/components/settings/SettingsScreen';
import { useSession } from '@/context/auth';
import { useStyles, type AppTheme } from '@/context/theme';
import { formatRelativeTime, toMonitorRunRow } from '@/lib/monitoring/log';
import { getMonitorStore } from '@/lib/monitoring/store';
import { spacing, typography } from '@/theme';

type OpenItemRow = {
  fingerprint: string;
  title: string;
  detail: string;
};

export default function MonitoringLogScreen() {
  const styles = useStyles(makeStyles);
  const db = useSQLiteContext();
  const { user } = useSession();
  const [loading, setLoading] = useState(true);
  const [runs, setRuns] = useState<{ id: number; startedAt: number; foundCount: number; sources: readonly string[]; error: string | null }[]>([]);
  const [now, setNow] = useState(() => Date.now());
  const [openItems, setOpenItems] = useState<OpenItemRow[]>([]);

  useFocusEffect(
    useCallback(() => {
      let active = true;
      void (async () => {
        if (!user) return;
        setLoading(true);
        try {
          const store = getMonitorStore(db);
          const [nextRuns, items] = await Promise.all([
            store.listRuns(user.id, 20),
            store.listOpenItems(user.id),
          ]);
          if (!active) return;
          const currentNow = Date.now();
          setNow(currentNow);
          setRuns(
            nextRuns.map((run) => {
              const row = toMonitorRunRow({
                startedAt: run.startedAt,
                sourcesJson: run.sourcesJson,
                foundCount: run.foundCount,
                error: run.error,
              });
              return {
                id: run.id ?? row.startedAt,
                startedAt: row.startedAt,
                foundCount: row.foundCount,
                sources: row.sources,
                error: row.error,
              };
            })
          );
          const resolved = await Promise.all(
            items.slice(0, 20).map(async (item) => {
              let title = 'Monitoring item';
              try {
                if (item.source === 'tasks') {
                  const id = Number(item.fingerprint.split(':')[1]);
                  const row = await db.getFirstAsync<{ title: string }>(
                    'SELECT title FROM tasks WHERE id = ? AND user_id = ?',
                    id,
                    user.id
                  );
                  if (row?.title) title = row.title;
                } else if (item.source === 'agent') {
                  const taskId = item.fingerprint.split(':')[1];
                  const row = await db.getFirstAsync<{ title: string }>(
                    'SELECT title FROM agent_tasks WHERE id = ? AND user_id = ?',
                    taskId,
                    user.id
                  );
                  if (row?.title) title = row.title;
                } else if (item.source === 'chats') {
                  const messageId = Number(item.fingerprint.split(':')[1]);
                  const row = await db.getFirstAsync<{ title: string }>(
                    `SELECT c.title
                     FROM messages m
                     JOIN conversations c ON c.id = m.conversation_id
                     WHERE m.id = ? AND m.user_id = ?`,
                    messageId,
                    user.id
                  );
                  if (row?.title) title = row.title;
                }
              } catch {
                // Keep the generic title when a local lookup fails.
              }

              return {
                fingerprint: item.fingerprint,
                title,
                detail: `${item.source} · ${formatRelativeTime(item.first_seen_at, currentNow)}`,
              } satisfies OpenItemRow;
            })
          );
          setOpenItems(resolved);
        } finally {
          if (active) setLoading(false);
        }
      })();
      return () => {
        active = false;
      };
    }, [db, user])
  );

  const hasContent = runs.length > 0 || openItems.length > 0;

  return (
    <SettingsScreen
      title="Monitoring log"
      subtitle="Local scan history and currently open monitoring items."
      loading={loading}
    >
      {!hasContent ? (
        <View style={styles.empty}>
          <Inbox size={24} color={styles.emptyIcon.color} strokeWidth={2} />
          <Text style={styles.emptyTitle}>No monitoring activity yet</Text>
          <Text style={styles.emptyText}>
            Turn on Orbit monitoring and run a scan to see local results here.
          </Text>
        </View>
      ) : null}

      {openItems.length > 0 ? (
        <SettingsGroup title="Open items">
          {openItems.map((item) => (
            <SettingsRow
              key={item.fingerprint}
              icon={AlertCircle}
              title={item.title}
              description={item.detail}
              showChevron={false}
            />
          ))}
        </SettingsGroup>
      ) : null}

      {runs.length > 0 ? (
        <SettingsGroup title="Recent scans" footer="Scan history keeps the last 50 runs per user.">
          {runs.map((run) => (
            <SettingsRow
              key={run.id}
              icon={Clock3}
              title={`${run.foundCount} item${run.foundCount === 1 ? '' : 's'} found`}
              description={`${formatRelativeTime(run.startedAt, now)}${run.sources.length > 0 ? ` · ${run.sources.join(', ')}` : ''}${run.error ? ` · ${run.error}` : ''}`}
              showChevron={false}
            />
          ))}
        </SettingsGroup>
      ) : null}
    </SettingsScreen>
  );
}

const makeStyles = ({ colors }: AppTheme) =>
  StyleSheet.create({
    empty: {
      alignItems: 'center',
      justifyContent: 'center',
      paddingVertical: spacing.xl,
      gap: spacing.sm,
    },
    emptyIcon: {
      color: colors.textMuted,
    },
    emptyTitle: {
      color: colors.text,
      ...typography.section,
      textAlign: 'center',
    },
    emptyText: {
      color: colors.textMuted,
      ...typography.bodySmall,
      textAlign: 'center',
      maxWidth: 320,
    },
  });
