import * as SQLite from 'expo-sqlite';
import type { SQLiteDatabase } from 'expo-sqlite';

import { DATABASE_NAME } from '../db';
import { buildBriefSummary } from './ai-brief';
import { readMonitorPowerState, shouldSkipForBattery } from './battery';
import { buildBrief, formatAlertMessage } from './brief';
import { deliverMonitorMessage } from './delivery';
import {
  cancelDailyBriefNotification,
  isBriefDueAt,
  presentMonitorAlert,
  requestMonitorNotificationPermission,
  scheduleDailyBriefNotification,
} from './notifications';
import { localDayKey, selectAlerts, isWithinQuietHours } from './rules';
import { loadMonitorSettings } from './settings';
import { scanMonitorSources } from './sources';
import { getMonitorStore } from './store';
import type { MonitorFinding, MonitorSettings } from './types';

const HOUR_MS = 60 * 60 * 1000;

export type MonitoringSkipReason =
  | 'disabled'
  | 'paused'
  | 'quiet-hours'
  | 'battery'
  | 'too-soon'
  | 'no-users';

export type MonitoringWorkResult = {
  ran: boolean;
  skipReason: MonitoringSkipReason | null;
  users: number;
  scannedSources: string[];
  findings: number;
  alerts: number;
  briefDelivered: boolean;
  error: string | null;
};

const skipped = (reason: MonitoringSkipReason): MonitoringWorkResult => ({
  ran: false,
  skipReason: reason,
  users: 0,
  scannedSources: [],
  findings: 0,
  alerts: 0,
  briefDelivered: false,
  error: null,
});

type IdRow = { id: number };

async function listUserIds(db: SQLiteDatabase, userId?: number): Promise<number[]> {
  const rows =
    userId === undefined
      ? await db.getAllAsync<IdRow>('SELECT id FROM users ORDER BY id')
      : await db.getAllAsync<IdRow>('SELECT id FROM users WHERE id = ?', userId);
  return rows.map((row) => row.id).filter((id) => Number.isInteger(id) && id > 0);
}

function briefTimeWithinQuietHours(settings: MonitorSettings): boolean {
  const match = /^(\d{1,2}):(\d{2})$/.exec(settings.briefTime.trim());
  if (!match) return false;

  const date = new Date();
  date.setHours(Number(match[1]), Number(match[2]), 0, 0);
  return isWithinQuietHours(date.getTime(), settings.quietHours);
}

function toFinding(row: {
  fingerprint: string;
  source: MonitorFinding['source'];
  kind: MonitorFinding['kind'];
  first_seen_at: number;
}): MonitorFinding {
  return {
    fingerprint: row.fingerprint,
    source: row.source,
    kind: row.kind,
    itemId: row.fingerprint.split(':').slice(1, -1).join(':'),
    title: 'Open item',
    occurredAt: row.first_seen_at,
  };
}

async function runForUser(input: {
  db: SQLiteDatabase;
  userId: number;
  settings: MonitorSettings;
  now: number;
  scanDue: boolean;
  briefDue: boolean;
}): Promise<{
  scannedSources: string[];
  findings: number;
  alerts: number;
  briefDelivered: boolean;
  error: string | null;
}> {
  const { db, userId, settings, now, scanDue, briefDue } = input;
  const store = getMonitorStore(db);
  const startedAt = now;
  let findings: MonitorFinding[] = [];
  let scannedSources: string[] = [];
  let scanError: string | null = null;

  try {
    if (scanDue) {
      const scan = await scanMonitorSources({ db, userId, settings, now });
      findings = scan.findings;
      scannedSources = scan.scannedSources;
      scanError = scan.errors.length > 0 ? scan.errors.join('; ') : null;
      await store.syncFindings(userId, findings, now);
    } else {
      const open = await store.listOpenItems(userId);
      findings = open.map(toFinding);
    }

    const states = Object.fromEntries(
      (await store.listOpenItems(userId)).map((item) => [
        item.fingerprint,
        {
          firstSeenAt: item.first_seen_at,
          lastAlertedAt: item.last_alerted_at,
          snoozedUntil: item.snoozed_until,
          resolvedAt: item.resolved_at,
        },
      ])
    );
    const alertsToday = await store.countAlertsToday(userId, now);
    const muted = await store.listMutedChannelIds(userId);
    const decisions = scanDue
      ? selectAlerts({
          findings,
          states,
          context: { now, settings, alertsToday, mutedChannelIds: muted },
        })
      : [];

    let alerts = 0;
    for (const decision of decisions) {
      if (!decision.alert) continue;
      try {
        const body = formatAlertMessage(
          decision.finding,
          decision.finding.kind === 'unanswered' ? 'gone_quiet' : 'action_required'
        );
        await deliverMonitorMessage({
          db,
          userId,
          content: body,
          kind: 'alert',
          now,
        });
        await presentMonitorAlert({
          fingerprint: decision.finding.fingerprint,
          title: 'Orbit alert',
          body,
        });
        await store.markAlerted(decision.finding.fingerprint, now);
        alerts += 1;
      } catch (error) {
        console.warn('Could not deliver one monitoring alert.', error);
      }
    }

    let briefDelivered = false;
    if (briefDue) {
      const brief = buildBrief({ findings, states, settings, now });
      const summary = await buildBriefSummary({ brief, settings });
      const message = await deliverMonitorMessage({
        db,
        userId,
        content: summary.text,
        kind: 'brief',
        now,
        aiGenerated: summary.usedAi,
      });
      await store.recordBrief({
        userId,
        localDate: brief.localDate,
        messageId: message.id,
      });
      briefDelivered = true;
    }

    if (scanDue) {
      await store.recordScan({
        userId,
        startedAt,
        finishedAt: Date.now(),
        sources: scannedSources,
        foundCount: findings.length,
        error: scanError,
      });
    }

    return { scannedSources, findings: findings.length, alerts, briefDelivered, error: scanError };
  } catch (error) {
    const message = error instanceof Error ? error.message : 'monitoring scan failed';
    if (scanDue) {
      await store
        .recordScan({
          userId,
          startedAt,
          finishedAt: Date.now(),
          sources: scannedSources,
          foundCount: findings.length,
          error: message,
        })
        .catch(() => undefined);
    }
    return { scannedSources, findings: findings.length, alerts: 0, briefDelivered: false, error: message };
  }
}

/**
 * One shared local scan used by foreground catch-up and the existing Android
 * recovery worker. It never calls the agent or the network by default.
 */
export async function runMonitoringWork(input: {
  db?: SQLiteDatabase;
  userId?: number;
  now?: number;
  foreground?: boolean;
} = {}): Promise<MonitoringWorkResult> {
  const ownsDb = !input.db;
  const db = input.db ?? (await SQLite.openDatabaseAsync(DATABASE_NAME));
  const now = input.now ?? Date.now();

  try {
    const settings = await loadMonitorSettings();
    if (!settings.enabled) {
      if (input.foreground) await cancelDailyBriefNotification();
      return skipped('disabled');
    }
    if (settings.pausedUntil != null && now < settings.pausedUntil) return skipped('paused');
    if (isWithinQuietHours(now, settings.quietHours)) return skipped('quiet-hours');

    const power = await readMonitorPowerState();
    if (power && shouldSkipForBattery(power)) return skipped('battery');

    if (input.foreground) {
      await requestMonitorNotificationPermission();
    }
    await scheduleDailyBriefNotification(settings.briefTime);

    const userIds = await listUserIds(db, input.userId);
    if (userIds.length === 0) return skipped('no-users');

    const localDate = localDayKey(now);
    const results: MonitoringWorkResult[] = [];

    for (const userId of userIds) {
      const store = getMonitorStore(db);
      const [lastRun, hasBrief] = await Promise.all([
        store.listRuns(userId, 1),
        store.hasBriefForDate(userId, localDate),
      ]);
      const intervalMs = settings.intervalHours * HOUR_MS;
      const scanDue =
        lastRun.length === 0 || now - (lastRun[0].startedAt ?? 0) >= intervalMs;
      const briefDue =
        isBriefDueAt(now, settings.briefTime) &&
        !hasBrief &&
        !briefTimeWithinQuietHours(settings);

      if (!scanDue && !briefDue) {
        results.push(skipped('too-soon'));
        continue;
      }

      const result = await runForUser({
        db,
        userId,
        settings,
        now,
        scanDue,
        briefDue,
      });
      results.push({
        ran: true,
        skipReason: null,
        users: 1,
        scannedSources: result.scannedSources,
        findings: result.findings,
        alerts: result.alerts,
        briefDelivered: result.briefDelivered,
        error: result.error,
      });
    }

    return {
      ran: results.some((result) => result.ran),
      skipReason: results.every((result) => result.skipReason === 'too-soon') ? 'too-soon' : null,
      users: userIds.length,
      scannedSources: results.flatMap((result) => result.scannedSources),
      findings: results.reduce((sum, result) => sum + result.findings, 0),
      alerts: results.reduce((sum, result) => sum + result.alerts, 0),
      briefDelivered: results.some((result) => result.briefDelivered),
      error: results.find((result) => result.error != null)?.error ?? null,
    };
  } catch (error) {
    return {
      ...skipped('no-users'),
      error: error instanceof Error ? error.message : 'monitoring worker failed',
    };
  } finally {
    if (ownsDb) {
      await db.closeAsync().catch(() => undefined);
    }
  }
}

export async function runMonitoringBackgroundWork(): Promise<MonitoringWorkResult> {
  return runMonitoringWork();
}

export async function runMonitoringCatchUp(
  db: SQLiteDatabase,
  userId?: number
): Promise<MonitoringWorkResult> {
  return runMonitoringWork({ db, userId, foreground: true });
}
