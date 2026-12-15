import { useFocusEffect, useRouter } from 'expo-router';
import { Bell, Clock3, Link2, Moon, PauseCircle, PlayCircle, ScanEye, ShieldCheck } from 'lucide-react-native';
import { useCallback, useMemo, useState } from 'react';
import { Platform, StyleSheet, Switch, View } from 'react-native';
import { AppText } from '@/shared/ui/AppText';
import { AppTextInput } from '@/shared/ui/AppTextInput';

import { useSession } from '@/platform/auth/context';
import { useAppTheme, useStyles, type AppTheme } from '@/shared/theme/context';
import { useSQLiteContext } from 'expo-sqlite';
import {
  cancelDailyBriefNotification,
  requestMonitorNotificationPermission,
  scheduleDailyBriefNotification,
} from '@/engine/monitoring/notifications';
import { loadMonitorSettings, saveMonitorSettings } from '@/engine/monitoring/settings';
import { getMonitorStore } from '@/engine/monitoring/store';
import { runMonitoringWork } from '@/engine/monitoring/worker';
import {
  DEFAULT_MONITOR_SETTINGS,
  type MonitorSettings,
  type MonitorSource,
  type MonitorSourceStatus,
} from '@/engine/monitoring/types';
import { radius, spacing, typography } from '@/shared/theme/theme';
import { SettingsFeedback } from './SettingsFeedback';
import { SettingsGroup } from './SettingsGroup';
import { SettingsRow } from './SettingsRow';
import { SettingsScreen } from './SettingsScreen';

const INTERVALS: MonitorSettings['intervalHours'][] = [2, 4, 6, 12];

function isClock(value: string): boolean {
  return /^([01]\d|2[0-3]):[0-5]\d$/.test(value.trim());
}

function clampInt(value: string, fallback: number, min: number, max: number): number {
  const parsed = Number(value);
  if (!Number.isFinite(parsed)) return fallback;
  return Math.min(max, Math.max(min, Math.round(parsed)));
}

function SourceRow({
  source,
  label,
  description,
  status,
  settings,
  saving,
  onChange,
}: {
  source: MonitorSource;
  label: string;
  description: string;
  status?: MonitorSourceStatus;
  settings: MonitorSettings;
  saving: boolean;
  onChange: (next: MonitorSettings) => void;
}) {
  const { colors } = useAppTheme();
  const enabled = settings.sources[source];
  const external = source === 'gmail';
  const statusNote =
    external && status
      ? status.state === 'ready'
        ? 'Connected, read-only.'
        : status.detail ?? 'Connection status unavailable.'
      : null;
  const fullDescription = statusNote ? `${description} ${statusNote}` : description;

  return (
    <SettingsRow
      icon={ScanEye}
      title={label}
      description={fullDescription}
      value={enabled ? 'On' : 'Off'}
      role="switch"
      checked={enabled}
      disabled={saving}
      showChevron={false}
      onPress={() => onChange({ ...settings, sources: { ...settings.sources, [source]: !enabled } })}
      right={
        <View pointerEvents="none">
          <Switch
            value={enabled}
            trackColor={{ false: colors.surfaceAlt, true: colors.accentSoft }}
            thumbColor={enabled ? colors.accent : colors.textFaint}
            ios_backgroundColor={colors.surfaceAlt}
            accessibilityLabel={label}
          />
        </View>
      }
    />
  );
}

export default function MonitoringSettingsScreen() {
  const { colors } = useAppTheme();
  const styles = useStyles(makeStyles);
  const db = useSQLiteContext();
  const router = useRouter();
  const { user } = useSession();
  const [settings, setSettings] = useState<MonitorSettings>(DEFAULT_MONITOR_SETTINGS);
  const [sourceStatuses, setSourceStatuses] = useState<MonitorSourceStatus[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [briefTime, setBriefTime] = useState(DEFAULT_MONITOR_SETTINGS.briefTime);
  const [quietStart, setQuietStart] = useState(DEFAULT_MONITOR_SETTINGS.quietHours.start);
  const [quietEnd, setQuietEnd] = useState(DEFAULT_MONITOR_SETTINGS.quietHours.end);
  const [dailyCap, setDailyCap] = useState(String(DEFAULT_MONITOR_SETTINGS.dailyAlertCap));
  const [approvalHours, setApprovalHours] = useState(String(DEFAULT_MONITOR_SETTINGS.thresholds.approvalHours));
  const [questionHours, setQuestionHours] = useState(String(DEFAULT_MONITOR_SETTINGS.thresholds.questionHours));
  const [now, setNow] = useState(() => Date.now());

  const paused = settings.pausedUntil != null && settings.pausedUntil > now;

  useFocusEffect(
    useCallback(() => {
      let active = true;
      setNow(Date.now());
      void Promise.all([
        loadMonitorSettings(),
        user
          ? getMonitorStore(db).listSourceStatuses(user.id)
          : Promise.resolve<MonitorSourceStatus[]>([]),
      ])
        .then(([next, statuses]) => {
          if (!active) return;
          setSettings(next);
          setSourceStatuses(statuses);
          setBriefTime(next.briefTime);
          setQuietStart(next.quietHours.start);
          setQuietEnd(next.quietHours.end);
          setDailyCap(String(next.dailyAlertCap));
          setApprovalHours(String(next.thresholds.approvalHours));
          setQuestionHours(String(next.thresholds.questionHours));
        })
        .catch(() => {
          if (active) setError('Could not load monitoring settings.');
        })
        .finally(() => {
          if (active) setLoading(false);
        });
      return () => {
        active = false;
      };
    }, [db, user])
  );

  const persist = useCallback(
    async (next: MonitorSettings, successMessage?: string) => {
      setSaving(true);
      setError(null);
      setNotice(null);
      try {
        const saved = await saveMonitorSettings(next);
        setSettings(saved);
        const isPaused = saved.pausedUntil != null && saved.pausedUntil > Date.now();
        if (saved.enabled && !isPaused) {
          await requestMonitorNotificationPermission();
          await scheduleDailyBriefNotification(saved.briefTime, saved.quietHours);
        } else {
          await cancelDailyBriefNotification();
        }
        if (successMessage) setNotice(successMessage);
        return saved;
      } catch (saveError) {
        console.warn('Could not save monitoring settings.', saveError);
        setError('Could not save monitoring settings.');
        return null;
      } finally {
        setSaving(false);
      }
    },
    []
  );

  const update = useCallback(
    (next: MonitorSettings, successMessage?: string) => {
      setSettings(next);
      void persist(next, successMessage);
    },
    [persist]
  );

  const saveTimes = useCallback(() => {
    const next: MonitorSettings = {
      ...settings,
      briefTime: isClock(briefTime) ? briefTime.trim() : settings.briefTime,
      quietHours: {
        ...settings.quietHours,
        start: isClock(quietStart) ? quietStart.trim() : settings.quietHours.start,
        end: isClock(quietEnd) ? quietEnd.trim() : settings.quietHours.end,
      },
      dailyAlertCap: clampInt(dailyCap, settings.dailyAlertCap, 1, 20),
      thresholds: {
        approvalHours: clampInt(approvalHours, settings.thresholds.approvalHours, 1, 168),
        questionHours: clampInt(questionHours, settings.thresholds.questionHours, 1, 168),
      },
    };
    setBriefTime(next.briefTime);
    setQuietStart(next.quietHours.start);
    setQuietEnd(next.quietHours.end);
    setDailyCap(String(next.dailyAlertCap));
    setApprovalHours(String(next.thresholds.approvalHours));
    setQuestionHours(String(next.thresholds.questionHours));
    void persist(next, 'Monitoring settings saved.');
  }, [approvalHours, briefTime, dailyCap, persist, questionHours, quietEnd, quietStart, settings]);

  const intervalLabel = useMemo(() => `Every ${settings.intervalHours} hours`, [settings.intervalHours]);

  if (loading) return <SettingsScreen title="Orbit monitoring" loading />;

  return (
    <SettingsScreen
      title="Orbit monitoring"
      subtitle="Opt-in, read-only checks for tasks, agent work, chats and the Google sources you connect. Briefs are stored on this device."
    >
      <SettingsFeedback error={error} notice={notice} onDismissError={() => setError(null)} />

      <SettingsGroup
        title="Monitoring"
        footer="When off, Orbit does not scan, schedule alerts, or send morning briefs. External sources stay off even when monitoring is on."
      >
        <SettingsRow
          icon={Bell}
          title="Enable monitoring"
          description="Run scans and deliver a daily morning brief."
          value={settings.enabled ? 'On' : 'Off'}
          role="switch"
          checked={settings.enabled}
          disabled={saving}
          showChevron={false}
          onPress={() => update({ ...settings, enabled: !settings.enabled })}
          right={
            <View pointerEvents="none">
              <Switch
                value={settings.enabled}
                trackColor={{ false: colors.surfaceAlt, true: colors.accentSoft }}
                thumbColor={settings.enabled ? colors.accent : colors.textFaint}
                ios_backgroundColor={colors.surfaceAlt}
                accessibilityLabel="Enable monitoring"
              />
            </View>
          }
        />
        <SettingsRow
          icon={paused ? PlayCircle : PauseCircle}
          title={paused ? 'Resume monitoring' : 'Pause monitoring'}
          description={paused ? 'Scans and alerts are paused.' : 'Temporarily pause scans and alerts for 24 hours.'}
          value={paused ? 'Paused' : 'Active'}
          showChevron={false}
          disabled={saving || !settings.enabled}
          onPress={() =>
            update({
              ...settings,
              pausedUntil: paused ? null : Date.now() + 24 * 60 * 60 * 1000,
            })
          }
        />
      </SettingsGroup>

      <SettingsGroup title="Schedule" footer="The brief is delivered at the first available run after your chosen local time. Background checks use Android WorkManager and may be delayed by the OS; on other platforms they run when you open Orbit.">
        <SettingsRow
          icon={Clock3}
          title="Scan interval"
          description="How often Orbit checks the sources you turn on."
          value={intervalLabel}
          showChevron={false}
          disabled={saving}
          onPress={() => {
            const index = INTERVALS.indexOf(settings.intervalHours);
            const next = INTERVALS[(index + 1) % INTERVALS.length] ?? 4;
            update({ ...settings, intervalHours: next });
          }}
        />
        <View style={styles.fieldRow}>
          <AppText style={styles.fieldLabel}>Morning brief time (HH:mm)</AppText>
          <AppTextInput
            value={briefTime}
            onChangeText={setBriefTime}
            onBlur={saveTimes}
            placeholder="08:00"
            placeholderTextColor={colors.textFaint}
            style={styles.input}
            autoCapitalize="none"
            keyboardType={Platform.OS === 'ios' ? 'numbers-and-punctuation' : 'default'}
            accessibilityLabel="Morning brief time"
          />
        </View>
      </SettingsGroup>

      <SettingsGroup title="Quiet hours" footer="Scans and brief generation can continue, but alerts and brief delivery wait until quiet hours end.">
        <SettingsRow
          icon={Moon}
          title="Quiet hours"
          description="Suppress alerts overnight."
          value={settings.quietHours.enabled ? 'On' : 'Off'}
          role="switch"
          checked={settings.quietHours.enabled}
          disabled={saving}
          showChevron={false}
          onPress={() =>
            update({
              ...settings,
              quietHours: { ...settings.quietHours, enabled: !settings.quietHours.enabled },
            })
          }
          right={
            <View pointerEvents="none">
              <Switch
                value={settings.quietHours.enabled}
                trackColor={{ false: colors.surfaceAlt, true: colors.accentSoft }}
                thumbColor={settings.quietHours.enabled ? colors.accent : colors.textFaint}
                ios_backgroundColor={colors.surfaceAlt}
                accessibilityLabel="Quiet hours"
              />
            </View>
          }
        />
        <View style={styles.timeRow}>
          <View style={styles.timeField}>
            <AppText style={styles.fieldLabel}>Start</AppText>
            <AppTextInput value={quietStart} onChangeText={setQuietStart} onBlur={saveTimes} style={styles.input} placeholder="22:00" placeholderTextColor={colors.textFaint} accessibilityLabel="Quiet hours start" />
          </View>
          <View style={styles.timeField}>
            <AppText style={styles.fieldLabel}>End</AppText>
            <AppTextInput value={quietEnd} onChangeText={setQuietEnd} onBlur={saveTimes} style={styles.input} placeholder="07:00" placeholderTextColor={colors.textFaint} accessibilityLabel="Quiet hours end" />
          </View>
        </View>
      </SettingsGroup>

      <SettingsGroup
        title="Sources"
        footer="Only sources you turn on are read. Orbit Calendar stays on this device; Gmail access is read-only and stays off until you enable it here."
      >
        <SourceRow source="tasks" label="Tasks" description="Due and overdue open tasks in the next 24 hours." settings={settings} saving={saving} onChange={update} />
        <SourceRow source="agent" label="Agent tasks" description="Waiting, blocked or failed agent work." settings={settings} saving={saving} onChange={update} />
        <SourceRow source="chats" label="Chats" description="Orbit questions that explicitly asked for a reply." settings={settings} saving={saving} onChange={update} />
        <SourceRow
          source="calendar"
          label="Orbit Calendar"
          description="Local events in the next 24 hours. Stays on this device."
          status={sourceStatuses.find((status) => status.source === 'calendar')}
          settings={settings}
          saving={saving}
          onChange={update}
        />
        <SourceRow
          source="gmail"
          label="Gmail"
          description="Unread primary mail from the last 7 days. Read-only metadata only."
          status={sourceStatuses.find((status) => status.source === 'gmail')}
          settings={settings}
          saving={saving}
          onChange={update}
        />
        <SettingsRow
          icon={Link2}
          title="Google connections"
          description="Connect or reconnect Gmail and Drive access."
          onPress={() => router.push('/connections' as never)}
        />
      </SettingsGroup>

      <SettingsGroup title="Limits and thresholds" footer="The verified brief is always deterministic. AI adds a separate note and never replaces verified text.">
        <View style={styles.fieldRow}>
          <AppText style={styles.fieldLabel}>Daily alert cap</AppText>
          <AppTextInput value={dailyCap} onChangeText={setDailyCap} onBlur={saveTimes} keyboardType="number-pad" style={styles.input} accessibilityLabel="Daily alert cap" />
        </View>
        <View style={styles.fieldRow}>
          <AppText style={styles.fieldLabel}>Approval waiting threshold (hours)</AppText>
          <AppTextInput value={approvalHours} onChangeText={setApprovalHours} onBlur={saveTimes} keyboardType="number-pad" style={styles.input} accessibilityLabel="Approval waiting threshold hours" />
        </View>
        <View style={styles.fieldRow}>
          <AppText style={styles.fieldLabel}>Unanswered question threshold (hours)</AppText>
          <AppTextInput value={questionHours} onChangeText={setQuestionHours} onBlur={saveTimes} keyboardType="number-pad" style={styles.input} accessibilityLabel="Unanswered question threshold hours" />
        </View>
        <SettingsRow
          icon={ShieldCheck}
          title="AI brief note"
          description="Optional. Adds a short model-written note, labelled unverified, beside the deterministic brief."
          value={settings.aiBrief ? 'On' : 'Off'}
          role="switch"
          checked={settings.aiBrief}
          disabled={saving}
          showChevron={false}
          onPress={() => update({ ...settings, aiBrief: !settings.aiBrief })}
          right={
            <View pointerEvents="none">
              <Switch
                value={settings.aiBrief}
                trackColor={{ false: colors.surfaceAlt, true: colors.accentSoft }}
                thumbColor={settings.aiBrief ? colors.accent : colors.textFaint}
                ios_backgroundColor={colors.surfaceAlt}
                accessibilityLabel="AI brief note"
              />
            </View>
          }
        />
        <SettingsRow
          icon={ShieldCheck}
          title="AI channel summaries"
          description="Optional and off by default. Rewrites channel digest lines with the auxiliary model; counts stay system-verified."
          value={settings.aiChannelDigests ? 'On' : 'Off'}
          role="switch"
          checked={settings.aiChannelDigests}
          disabled={saving}
          showChevron={false}
          onPress={() => update({ ...settings, aiChannelDigests: !settings.aiChannelDigests })}
          right={
            <View pointerEvents="none">
              <Switch
                value={settings.aiChannelDigests}
                trackColor={{ false: colors.surfaceAlt, true: colors.accentSoft }}
                thumbColor={settings.aiChannelDigests ? colors.accent : colors.textFaint}
                ios_backgroundColor={colors.surfaceAlt}
                accessibilityLabel="AI channel summaries"
              />
            </View>
          }
        />
      </SettingsGroup>

      <SettingsGroup title="Activity">
        <SettingsRow
          icon={ScanEye}
          title="Monitoring log"
          description="Recent scans, alerts and open items."
          onPress={() => router.push('/settings/monitoring-log' as never)}
        />
        <SettingsRow
          icon={PlayCircle}
          title="Run scan now"
          description="Run one scan for the current user. Quiet hours still suppress delivery."
          showChevron={false}
          disabled={saving || !user}
          onPress={() => {
            if (!user) return;
            setSaving(true);
            setError(null);
            setNotice(null);
            void runMonitoringWork({
              db,
              userId: user.id,
              now: Date.now(),
              foreground: true,
              force: true,
            })
              .then(async (result) => {
                setNotice(result.ran ? `Scan complete. ${result.findings} item(s) found.` : `Scan skipped: ${result.skipReason ?? 'no work'}.`);
                setSourceStatuses(await getMonitorStore(db).listSourceStatuses(user.id));
              })
              .catch((runError) => {
                console.warn('Monitoring scan failed.', runError);
                setError('Could not run the monitoring scan.');
              })
              .finally(() => setSaving(false));
          }}
        />
      </SettingsGroup>
    </SettingsScreen>
  );
}

const makeStyles = ({ colors }: AppTheme) =>
  StyleSheet.create({
    fieldRow: {
      paddingHorizontal: spacing.md,
      paddingVertical: spacing.sm + 2,
      gap: spacing.xs,
      backgroundColor: colors.surface,
    },
    timeRow: {
      flexDirection: 'row',
      gap: spacing.sm,
      paddingHorizontal: spacing.md,
      paddingVertical: spacing.sm + 2,
      backgroundColor: colors.surface,
    },
    timeField: {
      flex: 1,
      gap: spacing.xs,
    },
    fieldLabel: {
      color: colors.textMuted,
      ...typography.caption,
    },
    input: {
      minHeight: 42,
      borderRadius: radius.sm,
      borderWidth: 1,
      borderColor: colors.border,
      backgroundColor: colors.surfaceAlt,
      color: colors.text,
      paddingHorizontal: spacing.sm + 2,
      ...typography.bodySmall,
    },
  });
