import Ionicons from '@expo/vector-icons/Ionicons';
import { useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, ScrollView, StyleSheet, View } from 'react-native';
import { AppText } from '@/shared/ui/AppText';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useSQLiteContext } from 'expo-sqlite';

import { ScreenHeader } from '@/shared/ui/ScreenHeader';
import { appTopBarHeight, RootTopBar } from '@/features/navigation';
import { useSession } from '@/platform/auth/context';
import { TelemetryStore, type TelemetrySummary } from '@/lib/telemetry';
import {
  getBuddyDiagnostics,
  subscribeBuddyDiagnostics,
  type BuddyDiagnosticEntry,
} from '@/engine/buddy/diagnostics';
import { radius, spacing } from '@/shared/theme/theme';
import { useAppTheme, useStyles, type AppTheme } from '@/shared/theme/context';

export default function TelemetryScreen() {
  const { colors } = useAppTheme();
  const styles = useStyles(makeStyles);
  const db = useSQLiteContext();
  const insets = useSafeAreaInsets();
  const { user } = useSession();
  const [summary, setSummary] = useState<TelemetrySummary | null>(null);
  const [loading, setLoading] = useState(true);
  const [buddyDecisions, setBuddyDecisions] = useState<readonly BuddyDiagnosticEntry[]>(
    () => getBuddyDiagnostics()
  );

  useEffect(() => {
    return subscribeBuddyDiagnostics((next) => setBuddyDecisions(next));
  }, []);

  const load = useCallback(async () => {
    if (!user) {
      return;
    }

    try {
      setLoading(true);
      const store = new TelemetryStore(db);
      const next = await store.getSummary(user.id);
      setSummary(next);
    } catch (loadError) {
      console.warn('Could not load telemetry.', loadError);
    } finally {
      setLoading(false);
    }
  }, [db, user]);

  useFocusEffect(
    useCallback(() => {
      void load();
    }, [load])
  );

  if (!user) {
    return null;
  }

  if (loading) {
    return (
      <View style={styles.loading}>
        <ActivityIndicator color={colors.accent} />
      </View>
    );
  }

  const s = summary!;
  const totalTokens = s.totalTokensIn + s.totalTokensOut;
  const cacheTotal = s.cacheHits + s.cacheMisses;
  const cacheHitRate =
    cacheTotal > 0 ? Math.round((s.cacheHits / cacheTotal) * 100) : 0;

  return (
    <View style={styles.root}>
      <View pointerEvents="none" style={styles.glow} />
      <RootTopBar floating />

      <ScrollView
        contentContainerStyle={[
          styles.content,
          { paddingTop: appTopBarHeight(insets.top) + spacing.md, paddingBottom: spacing.xl },
        ]}
        showsVerticalScrollIndicator={false}
      >
        <ScreenHeader
          eyebrow="OBSERVABILITY"
          title="Telemetry"
          subtitle="Tool durations, token usage and cache hit rates."
        />

        <View style={styles.statsRow}>
          <StatCard value={String(s.totalTurns)} label="Turns" icon="sparkles" />
          <StatCard
            value={String(s.totalToolCalls)}
            label="Tool calls"
            icon="construct-outline"
          />
          <StatCard
            value={`${s.avgDurationMs}ms`}
            label="Avg tool time"
            icon="construct"
          />
          <StatCard
            value={String(totalTokens)}
            label="Tokens"
            icon="send-outline"
          />
        </View>

        <View style={styles.metricRow}>
          <MetricCard
            label="Cache hit rate"
            value={`${cacheHitRate}%`}
            subText={`${s.cacheHits} hits · ${s.cacheMisses} misses`}
            icon="cloud"
          />
          <MetricCard
            label="Steps"
            value={String(s.totalSteps)}
            subText={`~${Math.round((s.totalSteps / Math.max(s.totalTurns, 1)))} per turn`}
            icon="construct"
          />
        </View>

        <View style={styles.section}>
          <AppText style={styles.sectionLabel}>By tool</AppText>
          {Object.entries(s.byTool).length === 0 ? (
            <View style={styles.empty}>
              <Ionicons name="construct-outline" size={32} color={colors.textFaint} />
              <AppText style={styles.emptyText}>No tool calls yet.</AppText>
            </View>
          ) : (
            <View style={styles.list}>
              {Object.entries(s.byTool).map(([name, agg]) => {
                const avg = agg.calls > 0 ? Math.round(agg.totalDurationMs / agg.calls) : 0;
                return (
                  <View key={name} style={styles.toolRow}>
                    <AppText style={styles.toolName}>{name}</AppText>
                    <View style={styles.toolMeta}>
                      <AppText style={styles.toolValue}>{agg.calls}x</AppText>
                      <AppText style={styles.toolValue}>{avg}ms avg</AppText>
                      {agg.errors > 0 && (
                        <AppText style={styles.toolError}>{agg.errors} error{agg.errors > 1 ? 's' : ''}</AppText>
                      )}
                    </View>
                  </View>
                );
              })}
            </View>
          )}
        </View>

        <View style={styles.section} testID="buddy-diagnostics-section">
          <AppText style={styles.sectionLabel}>Buddy decisions</AppText>
          {buddyDecisions.length === 0 ? (
            <View style={styles.empty}>
              <AppText style={styles.emptyText}>No Buddy decisions yet.</AppText>
            </View>
          ) : (
            <View style={styles.list}>
              {buddyDecisions
                .slice()
                .reverse()
                .map((entry, index) => (
                  <View key={`${entry.at}-${index}`} style={styles.toolRow}>
                    <AppText style={styles.toolName}>{entry.reason}</AppText>
                    <View style={styles.toolMeta}>
                      {entry.eventType ? (
                        <AppText style={styles.toolValue}>{entry.eventType}</AppText>
                      ) : null}
                      {entry.mode ? (
                        <AppText style={styles.toolValue}>{entry.mode}</AppText>
                      ) : null}
                    </View>
                  </View>
                ))}
            </View>
          )}
        </View>

        <View style={styles.section}>
          <AppText style={styles.sectionLabel}>Recent calls</AppText>
          {s.recent.length === 0 ? (
            <View style={styles.empty}>
              <AppText style={styles.emptyText}>Abhi koi recent call nahi.</AppText>
            </View>
          ) : (
            <View style={styles.list}>
              {s.recent.slice().reverse().map((call, index) => (
                <View key={`${call.toolName}-${index}`} style={styles.recentRow}>
                  <View style={styles.recentIcon}>
                    <Ionicons
                      name="construct-outline"
                      size={14}
                      color={call.success ? colors.success : colors.danger}
                    />
                  </View>
                  <View style={styles.recentText}>
                    <AppText style={styles.recentName}>{call.toolName}</AppText>
                    <AppText style={styles.recentMeta}>
                      {call.durationMs}ms ·
                      {call.tokensIn ? `~${call.tokensIn} in` : ''}
                      {call.tokensOut ? `· ~${call.tokensOut} out` : ''}
                    </AppText>
                    {!call.success && (
                      <AppText style={styles.recentError}>{call.error ?? 'failed'}</AppText>
                    )}
                  </View>
                </View>
              ))}
            </View>
          )}
        </View>

        <AppText style={styles.footer}>
          Telemetry is derived from the append-only event log — no data is sent to any server.
        </AppText>
      </ScrollView>
    </View>
  );
}

function StatCard({
  value,
  label,
  icon,
}: {
  value: string;
  label: string;
  icon: keyof typeof Ionicons.glyphMap;
}) {
  const { colors } = useAppTheme();
  const styles = useStyles(makeStyles);
  return (
    <View style={styles.statCard}>
      <View style={styles.statTop}>
        <AppText style={styles.statLabel}>{label}</AppText>
        <Ionicons name={icon} size={15} color={colors.accent} />
      </View>
      <AppText style={styles.statValue}>{value}</AppText>
    </View>
  );
}

function MetricCard({
  label,
  value,
  subText,
  icon,
}: {
  label: string;
  value: string;
  subText: string;
  icon: keyof typeof Ionicons.glyphMap;
}) {
  const { colors } = useAppTheme();
  const styles = useStyles(makeStyles);
  return (
    <View style={styles.metricCard}>
      <View style={styles.metricTop}>
        <AppText style={styles.metricLabel}>{label}</AppText>
        <Ionicons name={icon} size={15} color={colors.accent} />
      </View>
      <AppText style={styles.metricValue}>{value}</AppText>
      <AppText style={styles.metricSub}>{subText}</AppText>
    </View>
  );
}

const makeStyles = ({ colors }: AppTheme) =>
  StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: colors.background,
  },
  glow: {
    position: 'absolute',
    top: -170,
    right: -110,
    width: 300,
    height: 300,
    borderRadius: 150,
    backgroundColor: colors.accentSoft,
  },
  content: {
    flexGrow: 1,
    paddingHorizontal: spacing.lg,
  },
  statsRow: {
    flexDirection: 'row',
    gap: spacing.xs,
    marginTop: spacing.lg,
  },
  statCard: {
    flex: 1,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.md,
    paddingVertical: spacing.md,
    paddingHorizontal: spacing.sm,
    alignItems: 'center',
  },
  statTop: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: spacing.xs,
  },
  statLabel: {
    color: colors.textFaint,
    fontSize: 10,
    fontWeight: '700',
    letterSpacing: 1.2,
  },
  statValue: {
    color: colors.text,
    fontSize: 20,
    fontWeight: '700',
  },
  metricRow: {
    flexDirection: 'row',
    gap: spacing.xs,
    marginTop: spacing.xs,
  },
  metricCard: {
    flex: 1,
    backgroundColor: colors.backgroundElevated,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.md,
    paddingVertical: spacing.md,
    paddingHorizontal: spacing.sm,
  },
  metricTop: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: spacing.xs,
  },
  metricLabel: {
    color: colors.textFaint,
    fontSize: 10,
    fontWeight: '700',
    letterSpacing: 1.2,
  },
  metricValue: {
    color: colors.accent,
    fontSize: 20,
    fontWeight: '700',
  },
  metricSub: {
    color: colors.textFaint,
    fontSize: 10,
    marginTop: 2,
  },
  section: {
    marginTop: spacing.lg,
  },
  sectionLabel: {
    color: colors.textFaint,
    fontSize: 11,
    fontWeight: '700',
    letterSpacing: 1.6,
    marginBottom: spacing.xs,
  },
  list: {
    gap: spacing.xs,
  },
  empty: {
    alignItems: 'center',
    paddingVertical: spacing.lg,
    gap: spacing.xs,
  },
  emptyText: {
    color: colors.textMuted,
    fontSize: 12,
    lineHeight: 18,
    textAlign: 'center',
  },
  toolRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.md,
    paddingVertical: spacing.sm,
    paddingHorizontal: spacing.md,
  },
  toolName: {
    color: colors.text,
    fontSize: 13,
    fontWeight: '600',
  },
  toolMeta: {
    flexDirection: 'row',
    gap: spacing.sm,
  },
  toolValue: {
    color: colors.textMuted,
    fontSize: 12,
    fontWeight: '600',
  },
  toolError: {
    color: colors.danger,
    fontSize: 12,
    fontWeight: '600',
  },
  recentRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.md,
    paddingVertical: spacing.sm,
    paddingHorizontal: spacing.md,
  },
  recentIcon: {
    width: 28,
    height: 28,
    borderRadius: 9,
    backgroundColor: colors.accentSoft,
    alignItems: 'center',
    justifyContent: 'center',
  },
  recentText: {
    flex: 1,
    gap: 2,
  },
  recentName: {
    color: colors.text,
    fontSize: 13,
    fontWeight: '600',
  },
  recentMeta: {
    color: colors.textMuted,
    fontSize: 11,
    lineHeight: 16,
  },
  recentError: {
    color: colors.danger,
    fontSize: 11,
    fontWeight: '600',
  },
  footer: {
    color: colors.textFaint,
    fontSize: 11,
    textAlign: 'center',
    marginTop: spacing.xl,
  },
  loading: {
    paddingVertical: spacing.xl,
    alignItems: 'center',
  },
});
