import type { SQLiteDatabase } from 'expo-sqlite';

import { refreshMonitorBrief, type RefreshBriefResult } from '@/engine/monitoring/brief-service';
import { loadMonitorSettings } from '@/engine/monitoring/settings';
import { getMonitorStore } from '@/engine/monitoring/store';
import type {
  MonitorItemRow,
  MonitorRun,
  MonitorSettings,
  MonitorSourceStatus,
  StoredBrief,
} from '@/engine/monitoring/types';

export type PulseSnapshot = {
  settings: MonitorSettings;
  latestBrief: StoredBrief | null;
  briefs: StoredBrief[];
  openItems: MonitorItemRow[];
  runs: MonitorRun[];
  statuses: MonitorSourceStatus[];
  now: number;
};

/**
 * Read model for the Pulse tab. Items from a source the user has switched off
 * stay in the database for honest history but are not surfaced as active.
 */
export async function loadPulseSnapshot(
  db: SQLiteDatabase,
  userId: number
): Promise<PulseSnapshot> {
  const store = getMonitorStore(db);
  const [settings, briefs, openItems, runs, statuses] = await Promise.all([
    loadMonitorSettings(),
    store.listBriefs(userId, 14),
    store.listOpenItems(userId),
    store.listRuns(userId, 5),
    store.listSourceStatuses(userId),
  ]);

  return {
    settings,
    latestBrief: briefs[0] ?? null,
    briefs,
    openItems: openItems.filter((item) => settings.sources[item.source]),
    runs,
    statuses,
    now: Date.now(),
  };
}

/** Manual refresh from Pulse: fresh scan, fresh brief, no notification send. */
export async function refreshPulseBrief(
  db: SQLiteDatabase,
  userId: number
): Promise<RefreshBriefResult> {
  return refreshMonitorBrief({ db, userId });
}
