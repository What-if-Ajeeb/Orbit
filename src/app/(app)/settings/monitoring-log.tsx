import { useFocusEffect } from 'expo-router';
import { AlertCircle, Clock3, Inbox } from 'lucide-react-native';
import { useCallback, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { useSQLiteContext } from 'expo-sqlite';

import { SettingsGroup } from '@/components/settings/SettingsGroup';
import { SettingsRow } from '@/components/settings/SettingsRow';
import { SettingsScreen } from '@/components/settings/SettingsScreen';
import { useSession } from '@/platform/auth/context';
import { useStyles, type AppTheme } from '@/shared/theme/context';
import { formatRelativeTime, toMonitorRunRow } from '@/engine/monitoring/log';
import { getMonitorStore } from '@/engine/monitoring/store';
import type { MonitorSource, MonitorSourceStatus } from '@/engine/monitoring/types';
import { spacing, typography } from '@/shared/theme/theme';

type OpenItemRow = {
  fingerprint: string;
  title: string;
  detail: string;
};

const SOURCE_LABEL: Record<MonitorSource, string> = {
  tasks: 'Tasks',
  agent: 'Agent tasks',
  chats: 'Chats',
  calendar: 'Orbit Calendar',
  gmail: 'Gmail',
};

const SOURCE_STATE_LABEL: Record<MonitorSourceStatus['state'], string> = {
  ready: 'Ready',
  disconnected: 'Not connected',
  unavailable: 'Unavailable',
  error: 'Error',
};

export default function MonitoringLogScreen() {
  const styles = useStyles(makeStyles);
  const db = useSQLiteContext();
  const { user } = useSession();
  const [loading, setLoading] = useState(true);
  const [runs, setRuns] = useState<{ id: number; startedAt: number; foundCount: number; sources: readonly string[]; error: string | null }[]>([]);
  const [now, setNow] = useState(() => Date.now());
  const [openItems, setOpenItems] = useState<OpenItemRow[]>([]);
  const [statuses, setStatuses] = useState<MonitorSourceStatus[]>([]);

  useFocusEffect(
    useCallback(() => {
      let active = true;
      void (async () => {
        if (!user) return;
        setLoading(true);
        try {
          const store = getMonitorStore(db);
          const [nextRuns, items, nextStatuses] = await Promise.all([
            store.listRuns(user.id, 20),
            store.listOpenItems(user.id),
            store.listSourceStatuses(user.id),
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
          const resolved = items.slice(0, 20).map((item) => ({
            fingerprint: item.fingerprint,
            title: item.title || 'Monitoring item',
            detail: `${item.source} · ${formatRelativeTime(
              item.lastSeenAt ?? item.firstSeenAt,
              currentNow
            )}`,
          }));
          setOpenItems(resolved);
          setStatuses(nextStatuses);
        } catch (error: unknown) {
          if (active) {
            console.warn('Could not load the monitoring log.', error);
          }
        } finally {
          if (active) setLoading(false);
        }
      })();
      return () => {
        active = false;
      };
    }, [db, user])
  );

  const hasContent = runs.length > 0 || openItems.length > 0 || statuses.length > 0;

  return (
    <SettingsScreen
      title="Monitoring log"
      subtitle="Scan history, source health and currently open monitoring items."
      loading={loading}
    >
      {!hasContent ? (
        <View style={styles.empty}>
          <Inbox size={24} color={styles.emptyIcon.color} strokeWidth={2} />
          <Text style={styles.emptyTitle}>No monitoring activity yet</Text>
          <Text style={styles.emptyText}>
            Turn on Orbit monitoring and run a scan to see verified results here.
          </Text>
        </View>
      ) : null}

      {statuses.length > 0 ? (
        <SettingsGroup title="Source health" footer="Statuses are recorded after every scan. Failed sources keep their existing items.">
          {statuses.map((status) => (
            <SettingsRow
              key={status.source}
              icon={AlertCircle}
              title={SOURCE_LABEL[status.source] ?? status.source}
              description={
                status.detail
                  ? `${SOURCE_STATE_LABEL[status.state]} · ${status.detail}`
                  : `${SOURCE_STATE_LABEL[status.state]} · checked ${formatRelativeTime(
                      status.checkedAt,
                      now
                    )}`
              }
              showChevron={false}
            />
          ))}
        </SettingsGroup>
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
