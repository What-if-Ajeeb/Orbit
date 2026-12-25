import Ionicons from '@expo/vector-icons/Ionicons';
import type { SQLiteDatabase } from 'expo-sqlite';
import { useFocusEffect, useRouter, type Href } from 'expo-router';
import { useCallback, useState } from 'react';
import { Linking, Pressable, RefreshControl, ScrollView, StyleSheet, useWindowDimensions, View } from 'react-native';
import { AppText } from '@/shared/ui/AppText';

import { Button } from '@/shared/ui/Button';
import { FormError } from '@/shared/ui/FormError';
import { GlassView } from '@/shared/ui/GlassView';
import { Skeleton } from '@/shared/ui/Skeleton';
import { useAppTheme, useStyles, type AppTheme } from '@/shared/theme/context';
import { formatRelativeTime } from '@/engine/monitoring/log';
import {
  loadPulseSnapshot,
  refreshPulseBrief,
  type PulseSnapshot,
} from '@/engine/monitoring/pulse-data';
import { isWithinQuietHours, localDayKey } from '@/engine/monitoring/rules';
import type {
  BriefGroup,
  BriefItem,
  MonitorSource,
  MonitorSourceStatus,
  StoredBrief,
} from '@/engine/monitoring/types';
import { fonts, radius, spacing, typography } from '@/shared/theme/theme';

const DAY_MS = 24 * 60 * 60 * 1000;

const GROUP_ORDER: readonly BriefGroup[] = [
  'action_required',
  'today',
  'gone_quiet',
  'inbox',
  'watching',
];

const GROUP_LABEL: Record<BriefGroup, string> = {
  action_required: 'Needs action',
  today: 'Today',
  gone_quiet: 'Gone quiet',
  inbox: 'Unread mail',
  watching: 'Watching',
};

const SOURCE_META: Record<
  MonitorSource,
  {
    label: string;
    briefLabel: string;
    icon: keyof typeof Ionicons.glyphMap;
    local: boolean;
  }
> = {
  tasks: {
    label: 'Tasks',
    briefLabel: 'Task',
    icon: 'checkbox-outline',
    local: true,
  },
  agent: {
    label: 'Agent tasks',
    briefLabel: 'Agent',
    icon: 'hardware-chip-outline',
    local: true,
  },
  chats: {
    label: 'Chats',
    briefLabel: 'Chat',
    icon: 'chatbubbles-outline',
    local: true,
  },
  calendar: {
    label: 'Orbit Calendar',
    briefLabel: 'Calendar',
    icon: 'calendar-outline',
    local: true,
  },
  gmail: {
    label: 'Gmail',
    briefLabel: 'Gmail',
    icon: 'mail-outline',
    local: false,
  },
};

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const MONTHS_LONG = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
];
const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const WEEKDAYS_LONG = [
  'Sunday',
  'Monday',
  'Tuesday',
  'Wednesday',
  'Thursday',
  'Friday',
  'Saturday',
];

type SourceTone = 'success' | 'warning' | 'danger' | 'neutral';

function parseLocalDate(localDate: string): Date | null {
  const parsed = new Date(`${localDate}T12:00:00`);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}

function dateLabel(localDate: string, now: number): string {
  if (localDate === localDayKey(now)) return 'Today';
  if (localDate === localDayKey(now - DAY_MS)) return 'Yesterday';

  const parsed = parseLocalDate(localDate);
  if (!parsed) return localDate;
  const year = parsed.getFullYear() === new Date(now).getFullYear() ? '' : ` ${parsed.getFullYear()}`;
  return `${WEEKDAYS[parsed.getDay()]} ${parsed.getDate()} ${MONTHS[parsed.getMonth()]}${year}`;
}

function fullDateLabel(localDate: string, now: number): string {
  const parsed = parseLocalDate(localDate);
  const date = parsed ?? new Date(now);
  const year = date.getFullYear() === new Date(now).getFullYear() ? '' : ` ${date.getFullYear()}`;
  return `${WEEKDAYS_LONG[date.getDay()]}, ${date.getDate()} ${
    MONTHS_LONG[date.getMonth()]
  }${year}`;
}

function cleanTitle(item: BriefItem): string {
  const prefix = `${SOURCE_META[item.source].briefLabel}: `;
  return item.title.startsWith(prefix)
    ? item.title.slice(prefix.length).trim() || item.title
    : item.title;
}

function briefDeck(brief: StoredBrief): string {
  if (brief.items.length === 0) {
    return 'Nothing needs your attention in the sources you chose.';
  }

  const count = (group: BriefGroup) =>
    brief.items.filter((item) => item.group === group).length;
  const needsAction = count('action_required');
  const today = count('today');
  const waiting = count('gone_quiet');
  const unread = count('inbox');
  const parts: string[] = [];

  if (needsAction > 0) {
    parts.push(`${needsAction} ${needsAction === 1 ? 'needs' : 'need'} action`);
  }
  if (today > 0) {
    parts.push(`${today} ${today === 1 ? 'item' : 'items'} today`);
  }
  if (waiting > 0) {
    parts.push(`${waiting} waiting on you`);
  }
  if (unread > 0) {
    parts.push(`${unread} unread ${unread === 1 ? 'thread' : 'threads'}`);
  }

  if (parts.length === 0) {
    return `${brief.items.length} ${
      brief.items.length === 1 ? 'item' : 'items'
    } to keep an eye on.`;
  }

  return `${parts.slice(0, 3).join('. ')}.`;
}

function sourceStatusMeta(
  source: MonitorSource,
  settings: PulseSnapshot['settings'],
  statuses: readonly MonitorSourceStatus[],
  now: number
): { label: string; tone: SourceTone; detail: string } {
  const meta = SOURCE_META[source];
  if (!settings.sources[source]) {
    return { label: 'Off', tone: 'neutral', detail: 'Source is switched off.' };
  }

  const status = statuses.find((item) => item.source === source);
  if (!status) {
    return {
      label: 'Not checked',
      tone: 'neutral',
      detail: 'Refresh the brief to check this source.',
    };
  }

  const tone: Record<MonitorSourceStatus['state'], SourceTone> = {
    ready: 'success',
    disconnected: 'warning',
    unavailable: 'warning',
    error: 'danger',
  };
  const label: Record<MonitorSourceStatus['state'], string> = {
    ready: meta.local ? 'Ready' : 'Connected',
    disconnected: 'Not connected',
    unavailable: 'Unavailable',
    error: 'Error',
  };

  return {
    label: label[status.state],
    tone: tone[status.state],
    detail: status.detail ?? `Checked ${formatRelativeTime(status.checkedAt, now)}.`,
  };
}

type Props = {
  db: SQLiteDatabase;
  userId: number;
  bottomInset: number;
};

export function TaskPulse({ db, userId, bottomInset }: Props) {
  const { colors } = useAppTheme();
  const styles = useStyles(makeStyles);
  const router = useRouter();
  const { width } = useWindowDimensions();
  const wide = width >= 760;

  const [snapshot, setSnapshot] = useState<PulseSnapshot | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [noticeTone, setNoticeTone] = useState<'success' | 'warning'>('success');
  const [selectedDate, setSelectedDate] = useState<string | null>(null);

  useFocusEffect(
    useCallback(() => {
      let cancelled = false;

      setLoading(true);
      void (async () => {
        try {
          const next = await loadPulseSnapshot(db, userId);
          if (!cancelled) {
            setSnapshot(next);
            setError(null);
          }
        } catch (loadError) {
          console.warn('Could not load Pulse.', loadError);
          if (!cancelled) setError('Could not load Pulse data.');
        } finally {
          if (!cancelled) setLoading(false);
        }
      })();

      return () => {
        cancelled = true;
      };
    }, [db, userId])
  );

  const refresh = useCallback(async () => {
    if (refreshing) return;
    setRefreshing(true);
    setError(null);
    setNotice(null);

    try {
      const result = await refreshPulseBrief(db, userId);
      const next = await loadPulseSnapshot(db, userId);
      setSnapshot(next);
      setSelectedDate(null);

      if (result.paused) {
        setNotice('Monitoring is paused. Resume it in settings to refresh.');
        setNoticeTone('warning');
      } else if (!result.enabled) {
        setNotice('Monitoring is off. Turn it on to scan and store briefs.');
        setNoticeTone('warning');
      } else if (result.errors.length > 0) {
        setNotice(
          `Brief refreshed with ${result.errors.length} source warning${
            result.errors.length === 1 ? '' : 's'
          }.`
        );
        setNoticeTone('warning');
      } else {
        setNotice(
          `Brief refreshed from ${result.findings} open item${
            result.findings === 1 ? '' : 's'
          }.`
        );
        setNoticeTone('success');
      }
    } catch (refreshError) {
      console.warn('Could not refresh the Pulse brief.', refreshError);
      setError('Could not refresh the brief.');
    } finally {
      setRefreshing(false);
    }
  }, [db, refreshing, userId]);

  const openLink = useCallback(
    (link?: string) => {
      if (!link) return;
      if (/^https:\/\//i.test(link)) {
        void Linking.openURL(link).catch(() => setError('Could not open that link.'));
        return;
      }
      router.push(link as Href);
    },
    [router]
  );

  const openSettings = useCallback(
    () => router.push('/settings/monitoring' as Href),
    [router]
  );
  const openLog = useCallback(
    () => router.push('/settings/monitoring-log' as Href),
    [router]
  );

  const selectBrief = useCallback((localDate: string | null) => {
    setSelectedDate(localDate);
    setNotice(null);
    setError(null);
  }, []);

  const contentStyle = [
    styles.content,
    wide && styles.contentWide,
    { paddingBottom: bottomInset + spacing.xl },
  ];

  if (loading && !snapshot) {
    return (
      <ScrollView
        contentContainerStyle={contentStyle}
        showsVerticalScrollIndicator={false}
      >
        <View style={styles.loadingSkeleton}>
          <Skeleton width={150} height={12} />
          <Skeleton width={240} height={36} style={styles.skeletonTitle} />
          <Skeleton width="82%" height={16} style={styles.skeletonLine} />
          <Skeleton height={124} radius={radius.lg} style={styles.skeletonCard} />
          <Skeleton height={64} radius={radius.md} style={styles.skeletonRow} />
          <Skeleton height={64} radius={radius.md} style={styles.skeletonRow} />
        </View>
      </ScrollView>
    );
  }

  if (error && !snapshot) {
    return (
      <View style={styles.loadingState}>
        <Ionicons name="alert-circle-outline" size={26} color={colors.danger} />
        <AppText style={styles.loadingText}>{error}</AppText>
        <Button label="Try again" onPress={() => void refresh()} variant="secondary" />
      </View>
    );
  }

  if (!snapshot) return null;

  const { settings, briefs, openItems, runs, statuses, now } = snapshot;
  const paused = settings.pausedUntil != null && now < settings.pausedUntil;
  const quiet = isWithinQuietHours(now, settings.quietHours);
  const lastRun = runs[0] ?? null;
  const enabledSources = (Object.keys(SOURCE_META) as MonitorSource[]).filter(
    (source) => settings.sources[source]
  );
  const todayKey = localDayKey(now);
  const todayBrief = briefs.find((brief) => brief.localDate === todayKey) ?? null;
  const selectedBrief = selectedDate
    ? briefs.find((brief) => brief.localDate === selectedDate) ?? todayBrief
    : todayBrief;
  const viewingPast = selectedBrief != null && selectedBrief.localDate !== todayKey;
  const staleSources = selectedBrief
    ? Array.from(new Set(selectedBrief.items.map((item) => item.source))).filter(
        (source) => !settings.sources[source]
      )
    : [];
  const noSources = enabledSources.length === 0;
  const statusLabel = paused
    ? 'Paused'
    : quiet
      ? 'Quiet hours'
      : noSources
        ? 'No sources'
        : 'On';
  const statusColor =
    paused || quiet || noSources ? colors.warning : colors.success;

  if (!settings.enabled) {
    return (
      <ScrollView
        contentContainerStyle={contentStyle}
        showsVerticalScrollIndicator={false}
      >
        <View style={styles.masthead}>
          <AppText style={styles.dateLine}>{fullDateLabel(localDayKey(now), now)}</AppText>
          <AppText accessibilityRole="header" style={styles.briefTitle}>
            Morning brief
          </AppText>
          <AppText style={styles.deck}>
            Pulse is off. Nothing is scanned, scheduled or sent.
          </AppText>
        </View>

        <GlassView style={styles.offPanel}>
          <View style={styles.offIcon}>
            <Ionicons name="sunny-outline" size={24} color={colors.accent} />
          </View>
          <AppText style={styles.offTitle}>One clear read to start the day.</AppText>
          <AppText style={styles.offBody}>
            Turn on monitoring to check only the sources you choose. Orbit Calendar and
            Gmail stay off until you enable them.
          </AppText>
          <View style={styles.offList}>
            <View style={styles.offPoint}>
              <Ionicons name="shield-checkmark-outline" size={16} color={colors.success} />
              <AppText style={styles.offPointText}>
                Read-only checks. Nothing is changed at your providers.
              </AppText>
            </View>
            <View style={styles.offPoint}>
              <Ionicons name="phone-portrait-outline" size={16} color={colors.textMuted} />
              <AppText style={styles.offPointText}>
                Briefs and history stay on this device.
              </AppText>
            </View>
          </View>
          <Button label="Open monitoring settings" onPress={openSettings} />
        </GlassView>
      </ScrollView>
    );
  }

  const focus = selectedBrief?.items[0] ?? null;
  const restItems = selectedBrief?.items.slice(1) ?? [];
  const statusToneColor: Record<SourceTone, string> = {
    success: colors.success,
    warning: colors.warning,
    danger: colors.danger,
    neutral: colors.textFaint,
  };

  return (
    <ScrollView
      contentContainerStyle={contentStyle}
      showsVerticalScrollIndicator={false}
      refreshControl={
        <RefreshControl
          refreshing={refreshing}
          onRefresh={() => {
            if (!paused) void refresh();
          }}
          tintColor={colors.accent}
          colors={[colors.accent]}
        />
      }
    >
      <View style={[styles.grid, wide && styles.gridWide]}>
        <View style={styles.main}>
          <View style={styles.masthead}>
            <View style={styles.mastheadTop}>
              <AppText style={styles.dateLine}>
                {fullDateLabel(selectedBrief?.localDate ?? todayKey, now)}
              </AppText>
              <View style={styles.statusBadge}>
                <View style={[styles.statusDot, { backgroundColor: statusColor }]} />
                <AppText style={[styles.statusText, { color: statusColor }]}>
                  {statusLabel}
                </AppText>
              </View>
            </View>

            <AppText accessibilityRole="header" style={styles.briefTitle}>
              Morning brief
            </AppText>
            <AppText style={styles.deck}>
              {selectedBrief
                ? briefDeck(selectedBrief)
                : briefs.length > 0
                  ? 'No brief yet today. Your latest brief is in history below.'
                  : 'A read-only check of the sources you choose.'}
            </AppText>

            <View style={styles.mastheadMeta}>
              <AppText style={styles.metaText}>
                {lastRun
                  ? `Checked ${formatRelativeTime(lastRun.startedAt, now)}`
                  : 'No scan yet'}
              </AppText>
              <AppText style={styles.metaText}>Brief at {settings.briefTime}</AppText>
              <AppText style={styles.metaText}>
                {enabledSources.length} source{enabledSources.length === 1 ? '' : 's'} on
              </AppText>
            </View>

            <View style={styles.actions}>
              <Button
                label={
                  paused
                    ? 'Paused'
                    : refreshing
                      ? 'Refreshing…'
                      : viewingPast
                        ? 'Refresh today'
                        : 'Refresh brief'
                }
                loading={refreshing}
                disabled={paused}
                onPress={() => void refresh()}
                style={styles.refreshButton}
              />
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Open monitoring settings"
                onPress={openSettings}
                style={({ pressed }) => [styles.settingsButton, pressed && styles.pressed]}
              >
                <Ionicons name="settings-outline" size={17} color={colors.textMuted} />
                <AppText style={styles.settingsText}>Settings</AppText>
              </Pressable>
            </View>

            {viewingPast ? (
              <View style={styles.pastRow}>
                <AppText style={styles.pastText}>Viewing a past brief.</AppText>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="Back to today's brief"
                  onPress={() => selectBrief(null)}
                  style={({ pressed }) => [pressed && styles.pressed]}
                >
                  <AppText style={styles.railLink}>Back to today</AppText>
                </Pressable>
              </View>
            ) : null}
            {!viewingPast && staleSources.length > 0 ? (
              <AppText style={styles.staleNote}>
                This brief was generated before you turned off{' '}
                {staleSources.map((source) => SOURCE_META[source].label).join(', ')}. Refresh
                to rebuild it from your current sources.
              </AppText>
            ) : null}
            {paused ? (
              <AppText style={styles.pausedNote}>
                Scans and delivery are paused. Resume in settings to refresh.
              </AppText>
            ) : quiet ? (
              <AppText style={styles.quietNote}>
                Quiet hours are on. Scans still run; alerts and delivery wait until{' '}
                {settings.quietHours.end}.
              </AppText>
            ) : null}
            {notice ? (
              <AppText
                style={[
                  styles.notice,
                  noticeTone === 'warning' && styles.noticeWarning,
                ]}
              >
                {notice}
              </AppText>
            ) : null}
            {error ? <FormError message={error} onDismiss={() => setError(null)} /> : null}
          </View>

          {selectedBrief ? (
            <>
              {focus ? (
                <GlassView style={styles.focusCard}>
                  <Pressable
                    accessibilityRole={focus.deepLink ? 'button' : undefined}
                    accessibilityLabel={`${cleanTitle(focus)}. ${
                      SOURCE_META[focus.source].label
                    }.`}
                    disabled={!focus.deepLink}
                    onPress={() => openLink(focus.deepLink)}
                    style={({ pressed }) => [styles.focusPress, pressed && styles.pressed]}
                  >
                    <View style={styles.focusBody}>
                      <AppText style={styles.focusKicker}>
                        {viewingPast ? 'Top of this brief' : 'First up'} ·{' '}
                        {GROUP_LABEL[focus.group]}
                      </AppText>
                      <AppText style={styles.focusTitle}>{cleanTitle(focus)}</AppText>
                      <View style={styles.focusMeta}>
                        <Ionicons
                          name={SOURCE_META[focus.source].icon}
                          size={13}
                          color={colors.accent}
                        />
                        <AppText style={styles.focusMetaText}>
                          {SOURCE_META[focus.source].label}
                        </AppText>
                        <AppText style={styles.focusMetaTime}>
                          {formatRelativeTime(focus.occurredAt, now)}
                        </AppText>
                      </View>
                      {focus.detail ? (
                        <AppText style={styles.focusDetail}>{focus.detail}</AppText>
                      ) : null}
                    </View>
                    {focus.deepLink ? (
                      <Ionicons
                        name="chevron-forward"
                        size={18}
                        color={colors.textFaint}
                      />
                    ) : null}
                  </Pressable>
                </GlassView>
              ) : null}

              {selectedBrief.items.length === 0 ? (
                <GlassView style={styles.emptyBriefCard}>
                  <View style={styles.emptyBriefIcon}>
                    <Ionicons
                      name="checkmark-circle-outline"
                      size={24}
                      color={colors.success}
                    />
                  </View>
                  <AppText style={styles.emptyBriefTitle}>A clear morning</AppText>
                  <AppText style={styles.emptyBriefBody}>
                    Nothing needs your attention in the sources you chose.
                  </AppText>
                </GlassView>
              ) : restItems.length > 0 ? (
                <View style={styles.groups}>
                  {GROUP_ORDER.map((group) => {
                    const items = restItems.filter((item) => item.group === group);
                    if (items.length === 0) return null;

                    return (
                      <View key={group} style={styles.group}>
                        <View style={styles.groupHeader}>
                          <AppText accessibilityRole="header" style={styles.groupTitle}>
                            {GROUP_LABEL[group]}
                          </AppText>
                          <AppText style={styles.groupCount}>{items.length}</AppText>
                        </View>
                        {items.map((item) => (
                          <BriefRow
                            key={item.fingerprint}
                            item={item}
                            now={now}
                            onOpen={openLink}
                          />
                        ))}
                      </View>
                    );
                  })}
                </View>
              ) : (
                <AppText style={styles.allClear}>That’s the whole list for now.</AppText>
              )}

              {selectedBrief.aiSummary ? (
                <View style={styles.aiNote}>
                  <View style={styles.aiRule} />
                  <View style={styles.aiBody}>
                    <AppText style={styles.aiLabel}>AI note, not verified</AppText>
                    <AppText style={styles.aiText}>{selectedBrief.aiSummary}</AppText>
                  </View>
                </View>
              ) : null}
            </>
          ) : (
            <GlassView style={styles.emptyBriefCard}>
              <View style={styles.emptyBriefIcon}>
                <Ionicons name="newspaper-outline" size={24} color={colors.accent} />
              </View>
              <AppText style={styles.emptyBriefTitle}>No brief yet</AppText>
              <AppText style={styles.emptyBriefBody}>
                {paused
                  ? 'Resume monitoring in settings, then refresh to create today’s brief.'
                  : 'Refresh to check your sources and write today’s brief.'}
              </AppText>
            </GlassView>
          )}

          {briefs.length > 1 || (briefs.length > 0 && !todayBrief) ? (
            <View style={styles.history}>
              <AppText style={styles.historyTitle}>Brief history</AppText>
              <ScrollView
                horizontal
                contentContainerStyle={styles.historyRow}
                showsHorizontalScrollIndicator={false}
              >
                {briefs.map((brief) => {
                  const selected = brief.localDate === selectedBrief?.localDate;

                  return (
                    <Pressable
                      key={brief.localDate}
                      accessibilityRole="button"
                      accessibilityState={{ selected }}
                      accessibilityLabel={`Show brief for ${dateLabel(
                        brief.localDate,
                        now
                      )}`}
                      onPress={() => selectBrief(brief.localDate)}
                      style={({ pressed }) => [
                        styles.historyChip,
                        selected && styles.historyChipSelected,
                        pressed && styles.pressed,
                      ]}
                    >
                      <AppText
                        style={[
                          styles.historyDate,
                          selected && styles.historyDateSelected,
                        ]}
                      >
                        {dateLabel(brief.localDate, now)}
                      </AppText>
                      <AppText style={styles.historyCount}>{brief.items.length}</AppText>
                    </Pressable>
                  );
                })}
              </ScrollView>
            </View>
          ) : null}
        </View>

        <View style={[styles.rail, wide && styles.railWide]}>
          <GlassView style={styles.railCard}>
            <View style={styles.railHeader}>
              <AppText style={styles.railTitle}>Sources</AppText>
              <AppText style={styles.railHint}>{enabledSources.length} on</AppText>
            </View>

            {enabledSources.length === 0 ? (
              <View style={styles.railEmpty}>
                <AppText style={styles.railBody}>
                  Every source is off. Choose one to give Pulse something to check.
                </AppText>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="Choose monitoring sources"
                  onPress={openSettings}
                  style={({ pressed }) => [pressed && styles.pressed]}
                >
                  <AppText style={styles.railLink}>Choose sources</AppText>
                </Pressable>
              </View>
            ) : (
              enabledSources.map((source) => {
                const meta = SOURCE_META[source];
                const status = sourceStatusMeta(source, settings, statuses, now);

                return (
                  <View key={source} style={styles.sourceRow}>
                    <View
                      style={[
                        styles.sourceDot,
                        { backgroundColor: statusToneColor[status.tone] },
                      ]}
                    />
                    <View style={styles.sourceBody}>
                      <AppText style={styles.sourceLabel}>{meta.label}</AppText>
                      <AppText numberOfLines={2} style={styles.sourceDetail}>
                        {status.detail}
                      </AppText>
                    </View>
                    <AppText
                      style={[
                        styles.sourceState,
                        { color: statusToneColor[status.tone] },
                      ]}
                    >
                      {status.label}
                    </AppText>
                  </View>
                );
              })
            )}

            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Manage monitoring sources"
              onPress={openSettings}
              style={({ pressed }) => [styles.railFooterLink, pressed && styles.pressed]}
            >
              <AppText style={styles.railFooterText}>Manage sources</AppText>
              <Ionicons name="chevron-forward" size={14} color={colors.textFaint} />
            </Pressable>
          </GlassView>

          <GlassView style={styles.railCard}>
            <AppText style={styles.railTitle}>Activity</AppText>
            <View style={styles.activityRow}>
              <AppText style={styles.activityLabel}>Last scan</AppText>
              <AppText style={styles.activityValue}>
                {lastRun ? formatRelativeTime(lastRun.startedAt, now) : 'Never'}
              </AppText>
            </View>
            <View style={styles.activityRow}>
              <AppText style={styles.activityLabel}>Open items</AppText>
              <AppText style={styles.activityValue}>{openItems.length}</AppText>
            </View>
            <View style={styles.activityRow}>
              <AppText style={styles.activityLabel}>Scan interval</AppText>
              <AppText style={styles.activityValue}>Every {settings.intervalHours} h</AppText>
            </View>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Open scan history"
              onPress={openLog}
              style={({ pressed }) => [styles.railFooterLink, pressed && styles.pressed]}
            >
              <AppText style={styles.railFooterText}>Scan history</AppText>
              <Ionicons name="chevron-forward" size={14} color={colors.textFaint} />
            </Pressable>
          </GlassView>

          <AppText style={styles.privacyNote}>
            Monitoring is read-only. Nothing is changed at your providers.
          </AppText>
        </View>
      </View>
    </ScrollView>
  );
}

function BriefRow({
  item,
  now,
  onOpen,
}: {
  item: BriefItem;
  now: number;
  onOpen: (link?: string) => void;
}) {
  const { colors } = useAppTheme();
  const styles = useStyles(makeStyles);
  const meta = SOURCE_META[item.source];

  return (
    <Pressable
      accessibilityRole={item.deepLink ? 'button' : undefined}
      accessibilityLabel={`${cleanTitle(item)}. ${meta.label}.`}
      disabled={!item.deepLink}
      onPress={() => onOpen(item.deepLink)}
      style={({ pressed }) => [styles.itemRow, pressed && styles.pressed]}
    >
      <View style={styles.itemIcon}>
        <Ionicons name={meta.icon} size={15} color={colors.accent} />
      </View>
      <View style={styles.itemBody}>
        <AppText style={styles.itemTitle}>{cleanTitle(item)}</AppText>
        <AppText style={styles.itemMeta}>
          {meta.label}  {formatRelativeTime(item.occurredAt, now)}
        </AppText>
        {item.detail ? (
          <AppText numberOfLines={2} style={styles.itemDetail}>
            {item.detail}
          </AppText>
        ) : null}
      </View>
      {item.deepLink ? (
        <Ionicons name="chevron-forward" size={15} color={colors.textFaint} />
      ) : null}
    </Pressable>
  );
}

const makeStyles = ({ colors }: AppTheme) =>
  StyleSheet.create({
    content: {
      paddingHorizontal: spacing.md,
      paddingTop: spacing.md,
    },
    contentWide: {
      width: '100%',
      maxWidth: 1040,
      alignSelf: 'center',
    },
    grid: {
      gap: spacing.lg,
    },
    gridWide: {
      flexDirection: 'row',
      alignItems: 'flex-start',
      gap: spacing.lg,
    },
    main: {
      flex: 1,
      gap: spacing.lg,
      minWidth: 0,
    },
    rail: {
      gap: spacing.md,
    },
    railWide: {
      width: 286,
      flexShrink: 0,
    },
    masthead: {
      gap: spacing.xs,
    },
    mastheadTop: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      gap: spacing.sm,
    },
    dateLine: {
      color: colors.textFaint,
      fontFamily: fonts.sans,
      fontSize: 12,
      fontWeight: '500',
    },
    statusBadge: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6,
    },
    statusDot: {
      width: 7,
      height: 7,
      borderRadius: 4,
    },
    statusText: {
      fontFamily: fonts.sans,
      fontSize: 12,
      fontWeight: '600',
    },
    briefTitle: {
      color: colors.text,
      fontFamily: fonts.serif,
      fontSize: 28,
      lineHeight: 34,
      fontWeight: '600',
      letterSpacing: -0.4,
      marginTop: 2,
    },
    deck: {
      color: colors.textMuted,
      ...typography.body,
      maxWidth: 560,
      marginTop: 2,
    },
    mastheadMeta: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      gap: 14,
      marginTop: spacing.xs,
    },
    metaText: {
      color: colors.textFaint,
      ...typography.caption,
    },
    actions: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.sm,
      flexWrap: 'wrap',
      marginTop: spacing.sm,
    },
    refreshButton: {
      flexGrow: 1,
      maxWidth: 240,
    },
    settingsButton: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6,
      minHeight: 48,
      paddingHorizontal: spacing.md,
      borderRadius: radius.pill,
      borderWidth: StyleSheet.hairlineWidth,
      borderColor: colors.border,
      backgroundColor: colors.surface,
    },
    settingsText: {
      color: colors.textMuted,
      fontFamily: fonts.medium,
      fontSize: 13,
      fontWeight: '600',
    },
    pausedNote: {
      color: colors.warning,
      ...typography.caption,
      lineHeight: 18,
    },
    pastRow: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      gap: spacing.sm,
      paddingTop: spacing.xs,
    },
    pastText: {
      color: colors.textMuted,
      ...typography.caption,
    },
    staleNote: {
      color: colors.warning,
      ...typography.caption,
      lineHeight: 18,
    },
    quietNote: {
      color: colors.textMuted,
      ...typography.caption,
      lineHeight: 18,
    },
    notice: {
      color: colors.success,
      ...typography.caption,
    },
    noticeWarning: {
      color: colors.warning,
    },
    focusCard: {
      borderLeftWidth: 2,
      borderLeftColor: colors.accent,
      borderRadius: radius.lg,
      backgroundColor: colors.surface,
    },
    focusPress: {
      flexDirection: 'row',
      alignItems: 'flex-start',
      gap: spacing.sm,
      padding: spacing.md,
    },
    focusBody: {
      flex: 1,
      gap: 5,
    },
    focusKicker: {
      color: colors.accent,
      fontFamily: fonts.semibold,
      fontSize: 12,
      fontWeight: '600',
    },
    focusTitle: {
      color: colors.text,
      fontFamily: fonts.serif,
      fontSize: 24,
      lineHeight: 30,
      fontWeight: '600',
      letterSpacing: -0.3,
    },
    focusMeta: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6,
    },
    focusMetaText: {
      color: colors.textMuted,
      ...typography.caption,
      fontWeight: '500',
    },
    focusMetaTime: {
      color: colors.textFaint,
      ...typography.caption,
    },
    focusDetail: {
      color: colors.textMuted,
      ...typography.bodySmall,
      lineHeight: 19,
    },
    groups: {
      gap: spacing.lg,
    },
    group: {
      gap: 0,
    },
    groupHeader: {
      flexDirection: 'row',
      alignItems: 'baseline',
      justifyContent: 'space-between',
      gap: spacing.sm,
      paddingBottom: 6,
      borderBottomWidth: StyleSheet.hairlineWidth,
      borderBottomColor: colors.border,
    },
    groupTitle: {
      color: colors.text,
      fontFamily: fonts.serif,
      fontSize: 19,
      lineHeight: 25,
      fontWeight: '600',
    },
    groupCount: {
      color: colors.textFaint,
      fontFamily: fonts.sans,
      fontSize: 12,
      fontWeight: '600',
    },
    itemRow: {
      flexDirection: 'row',
      alignItems: 'flex-start',
      gap: spacing.sm,
      paddingVertical: 11,
      borderBottomWidth: StyleSheet.hairlineWidth,
      borderBottomColor: colors.border,
    },
    itemIcon: {
      width: 28,
      height: 28,
      borderRadius: 9,
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: colors.surfaceAlt,
      marginTop: 1,
    },
    itemBody: {
      flex: 1,
      gap: 2,
    },
    itemTitle: {
      color: colors.text,
      fontFamily: fonts.sans,
      fontSize: 15,
      lineHeight: 21,
      fontWeight: '500',
    },
    itemMeta: {
      color: colors.textFaint,
      ...typography.caption,
    },
    itemDetail: {
      color: colors.textMuted,
      ...typography.caption,
      lineHeight: 17,
    },
    allClear: {
      color: colors.textMuted,
      ...typography.bodySmall,
    },
    emptyBriefCard: {
      padding: spacing.lg,
      gap: spacing.xs,
      alignItems: 'flex-start',
    },
    emptyBriefIcon: {
      width: 44,
      height: 44,
      borderRadius: 14,
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: colors.surfaceAlt,
      marginBottom: 2,
    },
    emptyBriefTitle: {
      color: colors.text,
      fontFamily: fonts.serif,
      fontSize: 22,
      lineHeight: 28,
      fontWeight: '600',
    },
    emptyBriefBody: {
      color: colors.textMuted,
      ...typography.bodySmall,
      lineHeight: 19,
      maxWidth: 420,
    },
    aiNote: {
      flexDirection: 'row',
      gap: spacing.sm,
      padding: spacing.md,
      borderRadius: radius.md,
      backgroundColor: colors.surfaceAlt,
    },
    aiRule: {
      width: 2,
      borderRadius: 1,
      backgroundColor: colors.accent,
    },
    aiBody: {
      flex: 1,
      gap: 3,
    },
    aiLabel: {
      color: colors.accent,
      fontFamily: fonts.semibold,
      fontSize: 11,
      fontWeight: '700',
    },
    aiText: {
      color: colors.textMuted,
      ...typography.bodySmall,
      lineHeight: 20,
    },
    history: {
      gap: spacing.xs,
    },
    historyTitle: {
      color: colors.textMuted,
      fontFamily: fonts.semibold,
      fontSize: 13,
      fontWeight: '600',
    },
    historyRow: {
      gap: spacing.xs,
      paddingRight: spacing.md,
    },
    historyChip: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 8,
      paddingHorizontal: 12,
      paddingVertical: 8,
      borderRadius: radius.pill,
      borderWidth: StyleSheet.hairlineWidth,
      borderColor: colors.border,
      backgroundColor: colors.surface,
    },
    historyChipSelected: {
      borderColor: colors.accent,
      backgroundColor: colors.accentSoft,
    },
    historyDate: {
      color: colors.textMuted,
      fontFamily: fonts.medium,
      fontSize: 12,
      fontWeight: '600',
    },
    historyDateSelected: {
      color: colors.accent,
    },
    historyCount: {
      color: colors.textFaint,
      fontFamily: fonts.sans,
      fontSize: 10,
      fontWeight: '600',
    },
    railCard: {
      padding: spacing.md,
      gap: spacing.sm,
    },
    railHeader: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      gap: spacing.sm,
    },
    railTitle: {
      color: colors.text,
      fontFamily: fonts.semibold,
      fontSize: 13,
      fontWeight: '700',
    },
    railHint: {
      color: colors.textFaint,
      ...typography.caption,
    },
    railEmpty: {
      gap: spacing.xs,
      paddingVertical: 2,
    },
    railBody: {
      color: colors.textMuted,
      ...typography.caption,
      lineHeight: 18,
    },
    railLink: {
      color: colors.accent,
      fontFamily: fonts.semibold,
      fontSize: 12,
      fontWeight: '600',
    },
    sourceRow: {
      flexDirection: 'row',
      alignItems: 'flex-start',
      gap: 8,
      paddingTop: spacing.sm,
      borderTopWidth: StyleSheet.hairlineWidth,
      borderTopColor: colors.border,
    },
    sourceDot: {
      width: 7,
      height: 7,
      borderRadius: 4,
      marginTop: 5,
    },
    sourceBody: {
      flex: 1,
      gap: 2,
    },
    sourceLabel: {
      color: colors.text,
      fontFamily: fonts.medium,
      fontSize: 13,
      fontWeight: '600',
    },
    sourceDetail: {
      color: colors.textFaint,
      fontSize: 11,
      lineHeight: 16,
    },
    sourceState: {
      fontFamily: fonts.semibold,
      fontSize: 11,
      fontWeight: '600',
      marginTop: 1,
    },
    railFooterLink: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      gap: spacing.sm,
      paddingTop: spacing.sm,
      borderTopWidth: StyleSheet.hairlineWidth,
      borderTopColor: colors.border,
    },
    railFooterText: {
      color: colors.textMuted,
      fontFamily: fonts.medium,
      fontSize: 12,
      fontWeight: '600',
    },
    activityRow: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      gap: spacing.sm,
      paddingVertical: 3,
    },
    activityLabel: {
      color: colors.textMuted,
      ...typography.caption,
    },
    activityValue: {
      color: colors.text,
      fontFamily: fonts.medium,
      fontSize: 12,
      fontWeight: '600',
    },
    privacyNote: {
      color: colors.textFaint,
      fontSize: 11,
      lineHeight: 16,
      paddingHorizontal: 2,
    },
    offPanel: {
      padding: spacing.lg,
      gap: spacing.sm,
      marginTop: spacing.lg,
      borderRadius: radius.lg,
    },
    offIcon: {
      width: 48,
      height: 48,
      borderRadius: 16,
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: colors.accentSoft,
      marginBottom: 2,
    },
    offTitle: {
      color: colors.text,
      fontFamily: fonts.serif,
      fontSize: 24,
      lineHeight: 30,
      fontWeight: '600',
    },
    offBody: {
      color: colors.textMuted,
      ...typography.bodySmall,
      lineHeight: 20,
      maxWidth: 480,
    },
    offList: {
      gap: spacing.xs,
      marginVertical: spacing.xs,
    },
    offPoint: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 8,
    },
    offPointText: {
      flex: 1,
      color: colors.textMuted,
      ...typography.caption,
    },
    loadingState: {
      flex: 1,
      alignItems: 'center',
      justifyContent: 'center',
      gap: spacing.sm,
      padding: spacing.lg,
    },
    loadingText: {
      color: colors.textMuted,
      ...typography.bodySmall,
      textAlign: 'center',
    },
    loadingSkeleton: {
      gap: spacing.sm,
    },
    skeletonTitle: {
      marginTop: 4,
    },
    skeletonLine: {
      marginBottom: spacing.sm,
    },
    skeletonCard: {
      marginTop: spacing.sm,
    },
    skeletonRow: {
      marginTop: spacing.xs,
    },
    pressed: {
      opacity: 0.72,
    },
  });
