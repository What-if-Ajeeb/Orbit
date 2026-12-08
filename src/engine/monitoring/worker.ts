import * as SQLite from 'expo-sqlite';
import type { SQLiteDatabase } from 'expo-sqlite';

import { DATABASE_NAME } from '@/platform/database/db';
import {
  composeBriefMessage,
  generateBriefRecord,
  scanAndSyncMonitor,
  statesFromRows,
  toMonitorFinding,
} from '@/engine/monitoring/brief-service';
import { readMonitorPowerState, shouldSkipForBattery } from '@/engine/monitoring/battery';
import { formatAlertMessage } from '@/engine/monitoring/brief';
import { deliverMonitorMessage } from '@/engine/monitoring/delivery';
import {
  cancelDailyBriefNotification,
  isBriefDueAt,
  presentMonitorAlert,
  requestMonitorNotificationPermission,
  scheduleDailyBriefNotification,
} from '@/engine/monitoring/notifications';
import { isWithinQuietHours, localDayKey, selectAlerts } from '@/engine/monitoring/rules';
import { loadMonitorSettings } from '@/engine/monitoring/settings';
import { getMonitorStore } from '@/engine/monitoring/store';
import type { MonitorFinding, MonitorSettings } from '@/engine/monitoring/types';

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
  briefGenerated: boolean;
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
  briefGenerated: false,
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
  briefGenerated: boolean;
  briefDelivered: boolean;
  error: string | null;
}> {
  const { db, userId, settings, now, scanDue, briefDue } = input;
  const store = getMonitorStore(db);
  const quiet = isWithinQuietHours(now, settings.quietHours);
  let findings: MonitorFinding[] = [];
  let scannedSources: string[] = [];
  let scanError: string | null = null;
  let alerts = 0;
  let statuses = await store.listSourceStatuses(userId);

  if (scanDue) {
    const snapshot = await scanAndSyncMonitor({ db, userId, settings, now });
    findings = snapshot.scanFindings;
    scannedSources = snapshot.scannedSources;
    statuses = snapshot.statuses;
    scanError = snapshot.errors.length > 0 ? snapshot.errors.join('; ') : null;

    const [alertsToday, muted] = await Promise.all([
      store.countAlertsToday(userId, now),
      store.listMutedChannelIds(userId),
    ]);
    const decisions = selectAlerts({
      findings: snapshot.scanFindings,
      states: snapshot.states,
      context: { now, settings, alertsToday, mutedChannelIds: muted },
    });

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
        await store.markAlerted(userId, decision.finding.fingerprint, now);
        alerts += 1;
      } catch (error) {
        console.warn('Could not deliver one monitoring alert.', error);
      }
    }
  }

  const localDate = localDayKey(now);
  let brief = scanDue || briefDue ? await store.getBriefForDate(userId, localDate) : null;
  let briefGenerated = false;
  let briefDelivered = false;

  if (briefDue && !brief) {
    const openRows = (await store.listOpenItems(userId)).filter(
      (item) => settings.sources[item.source] && item.resolvedAt == null
    );
    const openFindings = openRows.map(toMonitorFinding);
    const generated = await generateBriefRecord({
      db,
      userId,
      settings,
      now,
      trigger: 'scheduled',
      findings: openFindings,
      states: statesFromRows(openRows),
      statuses,
    });
    brief = generated.stored;
    briefGenerated = true;
  }

  // A brief generated during quiet hours is stored immediately and delivered
  // by the first later run, so the morning brief never becomes lost work.
  if (briefDue && brief && brief.messageId == null && !quiet) {
    try {
      const message = await deliverMonitorMessage({
        db,
        userId,
        content: composeBriefMessage(brief),
        kind: 'brief',
        now,
        aiGenerated: brief.aiSummary != null,
      });
      await store.markBriefDelivered({
        userId,
        localDate: brief.localDate,
        messageId: message.id,
      });
      briefDelivered = true;
    } catch (error) {
      console.warn('Could not deliver the morning brief.', error);
    }
  }

  return {
    scannedSources,
    findings: findings.length,
    alerts,
    briefGenerated,
    briefDelivered,
    error: scanError,
  };
}

/**
 * One shared local scan used by foreground catch-up and the existing Android
 * recovery worker. Remote reads happen only for connected sources the user
 * opted into; a failure is recorded and never blocks the rest of the run.
 */
export async function runMonitoringWork(
  input: {
    db?: SQLiteDatabase;
    userId?: number;
    now?: number;
    foreground?: boolean;
    /** Explicit user action: ignore the normal scan interval. */
    force?: boolean;
  } = {}
): Promise<MonitoringWorkResult> {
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

    const power = await readMonitorPowerState();
    if (power && shouldSkipForBattery(power)) return skipped('battery');

    if (input.foreground) {
      await requestMonitorNotificationPermission();
    }
    await scheduleDailyBriefNotification(settings.briefTime, settings.quietHours);

    const userIds = await listUserIds(db, input.userId);
    if (userIds.length === 0) return skipped('no-users');

    const localDate = localDayKey(now);
    const results: MonitoringWorkResult[] = [];

    for (const userId of userIds) {
      const store = getMonitorStore(db);
      const [lastRun, storedBrief] = await Promise.all([
        store.listRuns(userId, 1),
        store.getBriefForDate(userId, localDate),
      ]);
      const intervalMs = settings.intervalHours * HOUR_MS;
      const scanDue =
        input.force === true ||
        lastRun.length === 0 ||
        now - (lastRun[0].startedAt ?? 0) >= intervalMs;
      const briefDue = isBriefDueAt(now, settings.briefTime);
      const pendingDelivery = briefDue && storedBrief != null && storedBrief.messageId == null;

      if (!scanDue && !pendingDelivery) {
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
        briefGenerated: result.briefGenerated,
        briefDelivered: result.briefDelivered,
        error: result.error,
      });
    }

    return {
      ran: results.some((result) => result.ran),
      skipReason: results.every((result) => result.skipReason === 'too-soon')
        ? 'too-soon'
        : null,
      users: userIds.length,
      scannedSources: results.flatMap((result) => result.scannedSources),
      findings: results.reduce((sum, result) => sum + result.findings, 0),
      alerts: results.reduce((sum, result) => sum + result.alerts, 0),
      briefGenerated: results.some((result) => result.briefGenerated),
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
