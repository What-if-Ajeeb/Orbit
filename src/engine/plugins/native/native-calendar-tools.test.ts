import { afterEach, describe, expect, it, vi } from 'vitest';

import {
  BRIEFINGS_PLUGIN_ID,
  NATIVE_PLUGIN_MANIFESTS,
  SCHEDULER_PLUS_PLUGIN_ID,
} from '@/engine/plugins/native/index';
import { createNativeHarness } from '@/engine/plugins/__tests__/native-harness';

vi.mock('expo-crypto', () => ({ randomUUID: () => 'uuid-native-test' }));
vi.mock('expo-linking', () => ({ openURL: vi.fn(async () => undefined) }));
vi.mock('@/engine/safety/trash', () => ({
  SafetyTrash: class {
    list(): Promise<unknown[]> {
      return Promise.resolve([]);
    }
  },
}));
vi.mock('@/engine/permissions/devices', () => ({
  listPairedDevices: vi.fn(async () => []),
}));
vi.mock('@/engine/agent-actions/service', () => ({
  AGENT_ACTION_PROJECT_ID: 'orbit-agent-actions',
}));
vi.mock('@/engine/chat/chat', () => ({
  getChatStore: () => ({ listConversations: vi.fn(async () => []) }),
}));
vi.mock('@/engine/agent-runtime/workflows', () => ({
  WorkflowStore: class {
    list() {
      return Promise.resolve([]);
    }
    listRuns() {
      return Promise.resolve([]);
    }
  },
}));
vi.mock('@/engine/buddy/index', () => ({
  listUserBuddies: vi.fn(async () => []),
  getUserBuddy: vi.fn(async () => null),
  listBuddyActivities: vi.fn(async () => []),
  getInventory: vi.fn(async () => []),
  getEvolutionBranches: vi.fn(() => []),
  canEvolveTo: vi.fn(() => ({ ok: false, missing: [] })),
  getForm: vi.fn(() => undefined),
  setActiveBuddy: vi.fn(async () => undefined),
  tryEvolve: vi.fn(async () => ({ ok: false, error: 'unavailable' })),
}));
vi.mock('@/engine/mcp/registry', () => ({
  getMcpStatuses: vi.fn(() => []),
  getMcpToolCount: vi.fn(() => 0),
  syncMcpTools: vi.fn(async () => ({ statuses: [], toolCount: 0, syncedAt: 0 })),
}));
vi.mock('@/engine/mcp/settings', () => ({
  loadMcpServers: vi.fn(async () => []),
}));

const mocks = vi.hoisted(() => ({
  searchCalendarEvents: vi.fn(),
  listTasks: vi.fn(),
  listChannels: vi.fn(),
}));

vi.mock('@/engine/calendar/calendar', () => ({
  searchCalendarEvents: mocks.searchCalendarEvents,
}));
vi.mock('@/engine/tasks/tasks', () => ({
  listTasks: mocks.listTasks,
}));
vi.mock('@/engine/channels/store', () => ({
  getChannelStore: () => ({ listChannels: mocks.listChannels }),
}));

const originalTz = process.env.TZ;

afterEach(() => {
  process.env.TZ = originalTz;
  vi.restoreAllMocks();
  mocks.searchCalendarEvents.mockReset();
  mocks.listTasks.mockReset();
  mocks.listChannels.mockReset();
});

async function enablePlugin(pluginId: string) {
  const harness = await createNativeHarness();
  const manifest = NATIVE_PLUGIN_MANIFESTS.find(
    (entry) => entry.pluginId === pluginId
  )!;

  await harness.registry.install(pluginId);
  await harness.permissions.grant(pluginId, manifest.permissions, 'core', 'test');
  await harness.registry.enable(pluginId);
  return harness;
}

const context = { db: {} as never, userId: 7 };

describe('ORBIT Scheduler Plus native plugin', () => {
  it('parses date-only windows as local midnight, including across DST', async () => {
    process.env.TZ = 'America/New_York';
    mocks.searchCalendarEvents.mockResolvedValue({
      events: [],
      from: 0,
      to: 0,
      truncated: false,
    });
    const harness = await enablePlugin(SCHEDULER_PLUS_PLUGIN_ID);
    const tool = harness.toolHost.tools.get(
      'plugin__orbit_builtin_scheduler_plus__find_free_slots'
    )!;

    const result = JSON.parse(
      (
        await tool.execute(context, {
          from: '2026-03-08',
          to: '2026-03-09',
          dayStartHour: 9,
          dayEndHour: 10,
        })
      ).content
    ) as Record<string, unknown>;

    const localStart = new Date(2026, 2, 8, 0, 0, 0, 0).getTime();
    const localEnd = new Date(2026, 2, 9, 0, 0, 0, 0).getTime();
    expect(result.ok).toBe(true);
    expect(result.from).toBe(new Date(localStart).toISOString());
    expect(result.to).toBe(new Date(localEnd).toISOString());
    expect(mocks.searchCalendarEvents).toHaveBeenCalledWith(
      context.db,
      7,
      expect.objectContaining({ from: localStart, to: localEnd })
    );
    expect(result.slots).toEqual([
      expect.objectContaining({
        startAt: new Date(2026, 2, 8, 9, 0, 0, 0).toISOString(),
      }),
    ]);
  });
});

describe('ORBIT Briefings native plugin', () => {
  it('uses local calendar-day boundaries across a DST change', async () => {
    process.env.TZ = 'America/New_York';
    mocks.searchCalendarEvents.mockResolvedValue({
      events: [],
      from: 0,
      to: 0,
      truncated: false,
    });
    mocks.listTasks.mockResolvedValue([]);
    mocks.listChannels.mockResolvedValue([]);
    const harness = await enablePlugin(BRIEFINGS_PLUGIN_ID);
    const morning = harness.toolHost.tools.get(
      'plugin__orbit_builtin_briefings__morning_brief'
    )!;
    const evening = harness.toolHost.tools.get(
      'plugin__orbit_builtin_briefings__evening_report'
    )!;
    const now = new Date(2026, 2, 8, 12, 0, 0, 0).getTime();
    vi.spyOn(Date, 'now').mockReturnValue(now);

    const start = new Date(2026, 2, 8, 0, 0, 0, 0).getTime();
    const tomorrow = new Date(2026, 2, 9, 0, 0, 0, 0).getTime();
    const dayAfter = new Date(2026, 2, 10, 0, 0, 0, 0).getTime();

    await morning.execute(context, {});
    expect(mocks.searchCalendarEvents).toHaveBeenLastCalledWith(
      context.db,
      7,
      expect.objectContaining({ from: start, to: tomorrow, limit: 20 })
    );

    mocks.listTasks.mockImplementation(async (_db, _userId, options) => {
      if (options?.status === 'done') {
        return [
          {
            id: 1,
            userId: 7,
            title: 'Finished today',
            notes: null,
            dueAt: null,
            remindAt: null,
            priority: 'normal',
            status: 'done',
            notificationId: null,
            createdAt: 1,
            updatedAt: 2,
            completedAt: now,
          },
          {
            id: 2,
            userId: 7,
            title: 'Finished at midnight tomorrow',
            notes: null,
            dueAt: null,
            remindAt: null,
            priority: 'normal',
            status: 'done',
            notificationId: null,
            createdAt: 1,
            updatedAt: 2,
            completedAt: tomorrow,
          },
        ];
      }

      return [];
    });

    const report = JSON.parse((await evening.execute(context, {})).content) as {
      ok: boolean;
      doneCount: number;
      tomorrowCount: number;
    };
    expect(report).toMatchObject({ ok: true, doneCount: 1, tomorrowCount: 0 });
    expect(mocks.searchCalendarEvents).toHaveBeenLastCalledWith(
      context.db,
      7,
      expect.objectContaining({ from: tomorrow, to: dayAfter, limit: 10 })
    );
  });
});
