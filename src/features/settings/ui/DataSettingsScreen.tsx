import { router, useFocusEffect, type Href } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import {
  Activity,
  Database,
  HardDrive,
  MessagesSquare,
  ShieldCheck,
  Trash2,
} from 'lucide-react-native';
import { useCallback, useState } from 'react';
import { Alert } from 'react-native';

import { useSession } from '@/platform/auth/context';
import { getChatStore, type Conversation } from '@/engine/chat/chat';
import {
  checkDatabaseIntegrity,
  clearUserEvents,
  compactDatabase,
  getDatabaseStats,
  type DatabaseStats,
} from '@/platform/database/maintenance';
import {
  applyEventRetentionForUser,
  DEFAULT_EVENT_RETENTION_DAYS,
  eventRetentionLabel,
  getEventRetentionDays,
  setEventRetentionDays,
  type EventRetentionDays,
} from '@/platform/database/retention';
import { EncryptedBackupGroup } from './EncryptedBackupGroup';
import { RetentionPickerModal } from './RetentionPickerModal';
import { SettingsFeedback } from './SettingsFeedback';
import { SettingsGroup } from './SettingsGroup';
import { SettingsRow } from './SettingsRow';
import { SettingsScreen } from './SettingsScreen';

function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) {
    return '0 B';
  }

  if (bytes < 1024) {
    return `${Math.round(bytes)} B`;
  }

  const units = ['KB', 'MB', 'GB'];
  let value = bytes / 1024;
  let unitIndex = 0;

  while (value >= 1024 && unitIndex < units.length - 1) {
    value /= 1024;
    unitIndex += 1;
  }

  const rounded = value >= 10 ? Math.round(value) : Math.round(value * 10) / 10;
  return `${rounded} ${units[unitIndex]}`;
}

type BusyAction = 'clear-chat' | 'clear-events' | 'retention' | 'check' | 'compact' | null;

export default function DataSettingsScreen() {
  const db = useSQLiteContext();
  const { user } = useSession();
  const [conversations, setConversations] = useState<Conversation[]>([]);
  const [stats, setStats] = useState<DatabaseStats | null>(null);
  const [loading, setLoading] = useState(true);
  const [busyAction, setBusyAction] = useState<BusyAction>(null);
  const [backupBusy, setBackupBusy] = useState(false);
  const [retentionDays, setRetentionDays] = useState<EventRetentionDays>(
    DEFAULT_EVENT_RETENTION_DAYS
  );
  const [retentionOpen, setRetentionOpen] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    if (!user) {
      return;
    }

    const [nextConversations, nextStats, nextRetention] = await Promise.all([
      getChatStore(db).listConversations(user.id),
      getDatabaseStats(db, user.id),
      getEventRetentionDays(db, user.id),
    ]);

    setConversations(nextConversations);
    setStats(nextStats);
    setRetentionDays(nextRetention);
  }, [db, user]);

  useFocusEffect(
    useCallback(() => {
      if (!user) {
        setLoading(false);
        return;
      }

      let active = true;

      void (async () => {
        try {
          const [nextConversations, nextStats, nextRetention] = await Promise.all([
            getChatStore(db).listConversations(user.id),
            getDatabaseStats(db, user.id),
            getEventRetentionDays(db, user.id),
          ]);

          if (active) {
            setConversations(nextConversations);
            setStats(nextStats);
            setRetentionDays(nextRetention);
          }
        } catch (loadError) {
          if (active) {
            setError(
              loadError instanceof Error
                ? loadError.message
                : 'Could not read local data.'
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
    }, [db, user])
  );

  if (!user) {
    return null;
  }

  if (loading) {
    return <SettingsScreen title="Data Management" loading />;
  }

  const activeUser = user;
  const messageCount = stats?.messages ?? 0;

  async function finishAction(successNotice: string): Promise<void> {
    try {
      await refresh();
      setNotice(successNotice);
    } catch {
      setError('The action finished, but the local data summary could not be refreshed.');
    } finally {
      setBusyAction(null);
    }
  }

  function confirmClearChat() {
    if (busyAction) {
      return;
    }

    Alert.alert(
      'Clear chat history?',
      conversations.length > 0
        ? `This deletes ${conversations.length} conversation${
            conversations.length === 1 ? '' : 's'
          } and ${messageCount} message${
            messageCount === 1 ? '' : 's'
          } for ${activeUser.name}. Tasks and reminders are not affected.`
        : 'There are no conversations to clear. Tasks and reminders are not affected.',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Clear',
          style: 'destructive',
          onPress: () => {
            void (async () => {
              setBusyAction('clear-chat');
              setError(null);
              setNotice(null);

              try {
                await getChatStore(db).clearAllChat(activeUser.id);
                setConversations([]);
                await finishAction('Chat history cleared. Tasks and reminders were kept.');
              } catch {
                setBusyAction(null);
                setError('Could not clear chat history. Please try again.');
              }
            })();
          },
        },
      ]
    );
  }

  function confirmClearEvents() {
    if (busyAction) {
      return;
    }

    Alert.alert(
      'Clear activity & telemetry?',
      `This deletes ${stats?.events ?? 0} activity event${
        stats?.events === 1 ? '' : 's'
      } for ${activeUser.name}. Chats, tasks, reminders and permissions are not affected.`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Clear',
          style: 'destructive',
          onPress: () => {
            void (async () => {
              setBusyAction('clear-events');
              setError(null);
              setNotice(null);

              try {
                await clearUserEvents(db, activeUser.id);
                await finishAction('Activity and telemetry events cleared.');
              } catch {
                setBusyAction(null);
                setError('Could not clear activity events. Please try again.');
              }
            })();
          },
        },
      ]
    );
  }

  async function selectRetention(days: EventRetentionDays) {
    if (busyAction) {
      return;
    }

    setBusyAction('retention');
    setError(null);
    setNotice(null);

    try {
      await setEventRetentionDays(db, activeUser.id, days);
      const removed = await applyEventRetentionForUser(db, activeUser.id, days);
      setRetentionDays(days);
      setRetentionOpen(false);
      await finishAction(
        removed > 0
          ? `Retention set to ${eventRetentionLabel(days)}. Removed ${removed} old activity event${removed === 1 ? '' : 's'}.`
          : `Activity retention set to ${eventRetentionLabel(days)}.`
      );
    } catch {
      setBusyAction(null);
      setError('Could not update activity retention. Please try again.');
    }
  }

  async function runIntegrityCheck() {
    if (busyAction) {
      return;
    }

    setBusyAction('check');
    setError(null);
    setNotice(null);

    try {
      const result = await checkDatabaseIntegrity(db);
      await refresh();

      if (result.ok) {
        setNotice('Database check passed. Local data is structurally healthy.');
      } else {
        setError(`Database check reported a problem: ${result.detail}`);
      }
    } catch {
      setError('Could not check the database. Please try again.');
    } finally {
      setBusyAction(null);
    }
  }

  function confirmCompact() {
    if (busyAction) {
      return;
    }

    Alert.alert(
      'Compact database?',
      'This rewrites the local database file and may take a moment. Keep the app open while it finishes.',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Compact',
          onPress: () => {
            void (async () => {
              setBusyAction('compact');
              setError(null);
              setNotice(null);

              try {
                const result = await compactDatabase(db);
                await finishAction(
                  result.freedBytes > 0
                    ? `Database compacted. Reclaimed ${formatBytes(result.freedBytes)}.`
                    : 'Database compacted and query statistics refreshed.'
                );
              } catch {
                setBusyAction(null);
                setError('Could not compact the database. Close other work and try again.');
              }
            })();
          },
        },
      ]
    );
  }

  const disabled = busyAction !== null || backupBusy;

  return (
    <SettingsScreen
      title="Data Management"
      subtitle="Review local data, run storage maintenance and remove it without touching your account."
    >
      <SettingsFeedback
        error={error}
        notice={notice}
        onDismissError={() => setError(null)}
      />

      <SettingsGroup
        title="On-device storage"
        footer="Everything stays in the app's private SQLite database on this device. No cloud copy is uploaded."
      >
        <SettingsRow
          icon={HardDrive}
          title="Database size"
          description={
            stats
              ? `${formatBytes(stats.sizeBytes)} used · ${formatBytes(stats.freeBytes)} free to reclaim`
              : 'Reading local database size…'
          }
          value={`v${stats?.userVersion ?? '—'}`}
          showChevron={false}
        />
        <SettingsRow
          icon={MessagesSquare}
          title="Chats"
          description={`${stats?.conversations ?? conversations.length} conversation${
            (stats?.conversations ?? conversations.length) === 1 ? '' : 's'
          } · ${messageCount} message${messageCount === 1 ? '' : 's'}`}
          value="Review"
          disabled={disabled}
          onPress={() => router.push('/conversations' as Href)}
        />
        <SettingsRow
          icon={Database}
          title="Tasks & memories"
          description={`${stats?.tasks ?? 0} task${stats?.tasks === 1 ? '' : 's'} · ${
            stats?.memories ?? 0
          } memor${stats?.memories === 1 ? 'y' : 'ies'}`}
          showChevron={false}
        />
        <SettingsRow
          icon={Activity}
          title="Activity & telemetry"
          description={`${stats?.events ?? 0} event${stats?.events === 1 ? '' : 's'} recorded for this account`}
          value={busyAction === 'clear-events' ? 'Clearing…' : undefined}
          showChevron={false}
        />
      </SettingsGroup>

      <EncryptedBackupGroup
        userId={activeUser.id}
        disabled={disabled}
        onBusyChange={setBackupBusy}
        onFinished={(successNotice) => {
          void finishAction(successNotice);
        }}
        onError={(message) => {
          if (message) {
            setError(message);
          }
        }}
      />

      <SettingsGroup
        title="Maintenance"
        footer="Run these while the app is idle. Compacting temporarily locks the database while it rewrites the file."
      >
        <SettingsRow
          icon={ShieldCheck}
          title="Check database"
          description="Run SQLite quick_check to verify local data integrity."
          value={busyAction === 'check' ? 'Checking…' : 'Run'}
          showChevron={false}
          disabled={disabled}
          onPress={() => {
            void runIntegrityCheck();
          }}
        />
        <SettingsRow
          icon={Database}
          title="Optimize & compact"
          description="Refresh query statistics, then reclaim unused space from deleted rows."
          value={busyAction === 'compact' ? 'Compacting…' : 'Run'}
          showChevron={false}
          disabled={disabled}
          onPress={confirmCompact}
        />
      </SettingsGroup>

      <SettingsGroup
        title="Remove local data"
        footer="Activity history, telemetry and permission audit records are separate from chats and are removed on their own."
      >
        <SettingsRow
          icon={Activity}
          title="Activity retention"
          description="Automatically delete agent and tool events older than this. Chats, tasks and reminders are kept."
          value={
            busyAction === 'retention'
              ? 'Saving…'
              : eventRetentionLabel(retentionDays)
          }
          showChevron={false}
          disabled={disabled}
          onPress={() => setRetentionOpen(true)}
        />
        <SettingsRow
          icon={Trash2}
          title="Clear activity & telemetry"
          description="Delete tool and agent events for this account. Chats and tasks are kept."
          value={busyAction === 'clear-events' ? 'Clearing…' : 'Clear'}
          destructive
          showChevron={false}
          disabled={disabled}
          onPress={confirmClearEvents}
        />
        <SettingsRow
          icon={Trash2}
          title="Clear chat history"
          description="Delete every agent conversation for this account. This cannot be undone."
          value={busyAction === 'clear-chat' ? 'Clearing…' : 'Clear'}
          destructive
          showChevron={false}
          disabled={disabled}
          onPress={confirmClearChat}
        />
      </SettingsGroup>

      <SettingsGroup title="Local-first storage">
        <SettingsRow
          icon={Database}
          title="On-device data"
          description="Tasks, account details, permissions, AI settings and plugin data stay in the app database on this device."
          showChevron={false}
        />
      </SettingsGroup>

      <RetentionPickerModal
        visible={retentionOpen}
        current={retentionDays}
        busy={busyAction === 'retention'}
        onClose={() => {
          if (busyAction !== 'retention') {
            setRetentionOpen(false);
          }
        }}
        onSelect={(days) => {
          void selectRetention(days);
        }}
      />
    </SettingsScreen>
  );
}
