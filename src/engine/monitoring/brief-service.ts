import type { SQLiteDatabase } from 'expo-sqlite';

import { buildBriefSummary } from '@/engine/monitoring/ai-brief';
import { buildBrief, formatBriefMessage, type DailyBrief } from '@/engine/monitoring/brief';
import { localDayKey } from '@/engine/monitoring/rules';
import { scanMonitorSources } from '@/engine/monitoring/sources';
import { getMonitorStore } from '@/engine/monitoring/store';
import { loadMonitorSettings } from '@/engine/monitoring/settings';
import type {
  BriefTrigger,
  MonitorFinding,
  MonitorItemRow,
  MonitorItemState,
  MonitorSourceStatus,
  MonitorSettings,
  StoredBrief,
} from '@/engine/monitoring/types';

export type MonitorSnapshot = {
  settings: MonitorSettings;
  /** Findings from the scan that just completed. */
  scanFindings: MonitorFinding[];
  /** Every open, enabled-source finding after the scan was merged. */
  findings: MonitorFinding[];
  states: Record<string, MonitorItemState>;
  statuses: MonitorSourceStatus[];
  scannedSources: string[];
  errors: string[];
};

export type RefreshBriefResult = {
  enabled: boolean;
  /** True when monitoring is explicitly paused and no scan was run. */
  paused: boolean;
  brief: DailyBrief | null;
  stored: StoredBrief | null;
  statuses: MonitorSourceStatus[];
  errors: string[];
  findings: number;
};

export function toMonitorFinding(row: MonitorItemRow): MonitorFinding {
  return {
    fingerprint: row.fingerprint,
    source: row.source,
    kind: row.kind,
    itemId: row.fingerprint.split(':').slice(1, -1).join(':') || row.fingerprint,
    title: row.title ?? 'Open item',
    occurredAt: row.occurredAt ?? row.firstSeenAt,
    ...(row.detail ? { detail: row.detail } : {}),
    ...(row.sourceRef ? { sourceRef: row.sourceRef } : {}),
    ...(row.deepLink ? { deepLink: row.deepLink } : {}),
    priority: row.priority,
  };
}

export function statesFromRows(
  rows: readonly MonitorItemRow[]
): Record<string, MonitorItemState> {
  return Object.fromEntries(
    rows.map((row) => [
      row.fingerprint,
      {
        firstSeenAt: row.firstSeenAt,
        lastAlertedAt: row.lastAlertedAt,
        snoozedUntil: row.snoozedUntil,
        resolvedAt: row.resolvedAt,
      } satisfies MonitorItemState,
    ])
  );
}

/** Scans enabled sources, merges findings, records the run and source health. */
export async function scanAndSyncMonitor(input: {
  db: SQLiteDatabase;
  userId: number;
  settings: MonitorSettings;
  now: number;
}): Promise<MonitorSnapshot> {
  const { db, userId, settings, now } = input;
  const store = getMonitorStore(db);
  const startedAt = Date.now();
  const scan = await scanMonitorSources({ db, userId, settings, now });

  await store.syncFindings(userId, scan.findings, now, {
    scannedSources: scan.scannedSources,
  });
  await store.upsertSourceStatuses(userId, scan.statuses ?? []);

  const open = (await store.listOpenItems(userId)).filter(
    (item) => settings.sources[item.source] && item.resolvedAt == null
  );

  await store.recordScan({
    userId,
    startedAt,
    finishedAt: Date.now(),
    sources: scan.scannedSources,
    foundCount: scan.findings.length,
    error: scan.errors.length > 0 ? scan.errors.join('; ') : null,
  });

  return {
    settings,
    scanFindings: scan.findings,
    findings: open.map(toMonitorFinding),
    states: statesFromRows(open),
    statuses: scan.statuses ?? [],
    scannedSources: scan.scannedSources,
    errors: scan.errors,
  };
}

export function composeBriefMessage(stored: StoredBrief): string {
  return stored.aiSummary
    ? `${stored.verifiedText}\n\nAI note (not verified)\n${stored.aiSummary}`
    : stored.verifiedText;
}

/** Builds, stores (one row per local day) and returns a brief. */
export async function generateBriefRecord(input: {
  db: SQLiteDatabase;
  userId: number;
  settings: MonitorSettings;
  now: number;
  trigger: BriefTrigger;
  findings: readonly MonitorFinding[];
  states: Record<string, MonitorItemState>;
  statuses: readonly MonitorSourceStatus[];
}): Promise<{ brief: DailyBrief; stored: StoredBrief; aiSummary: string | null }> {
  const { db, userId, settings, now, trigger, findings, states, statuses } = input;
  const brief = buildBrief({ findings, states, settings, now });
  const ai = await buildBriefSummary({ brief, settings });
  const aiSummary = ai.usedAi && ai.text ? ai.text : null;
  const stored = await getMonitorStore(db).saveBrief({
    userId,
    localDate: brief.localDate,
    generatedAt: now,
    trigger,
    verifiedText: formatBriefMessage(brief),
    aiSummary,
    items: brief.items,
    sourceStatuses: [...statuses],
  });

  return { brief, stored, aiSummary };
}

/**
 * Explicit user action from Pulse. Runs a fresh scan (including opted-in
 * remote sources), updates today's stored brief and never sends notifications.
 */
export async function refreshMonitorBrief(input: {
  db: SQLiteDatabase;
  userId: number;
  now?: number;
}): Promise<RefreshBriefResult> {
  const now = input.now ?? Date.now();
  const settings = await loadMonitorSettings();

  if (!settings.enabled) {
    return {
      enabled: false,
      paused: false,
      brief: null,
      stored: null,
      statuses: [],
      errors: [],
      findings: 0,
    };
  }

  const paused = settings.pausedUntil != null && now < settings.pausedUntil;
  if (paused) {
    const store = getMonitorStore(input.db);
    return {
      enabled: true,
      paused: true,
      brief: null,
      stored: await store.getBriefForDate(input.userId, localDayKey(now)),
      statuses: await store.listSourceStatuses(input.userId),
      errors: [],
      findings: 0,
    };
  }

  const snapshot = await scanAndSyncMonitor({
    db: input.db,
    userId: input.userId,
    settings,
    now,
  });
  const generated = await generateBriefRecord({
    db: input.db,
    userId: input.userId,
    settings,
    now,
    trigger: 'manual',
    findings: snapshot.findings,
    states: snapshot.states,
    statuses: snapshot.statuses,
  });

  return {
    enabled: true,
    paused: false,
    brief: generated.brief,
    stored: generated.stored,
    statuses: snapshot.statuses,
    errors: snapshot.errors,
    findings: snapshot.findings.length,
  };
}
