import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { DEFAULT_ALLOWED_TOOLS } from '@/engine/agent-runtime/agent-settings';
import { policyEngine } from '@/engine/ai/policy';
import { classifyToolAction } from '@/engine/permissions/classifier';
import type { AgentIdentity } from '@/engine/permissions/types';
import { buildToolsets } from '@/engine/hermes/toolsets';
import { validateManifest } from '@/engine/plugins/manifest';
import {
  DATA_TOOLKIT_PLUGIN_ID,
  NATIVE_PLUGIN_MANIFESTS,
} from '@/engine/plugins/native/index';
import { createNativeHarness } from '@/engine/plugins/__tests__/native-harness';
import { createTestDatabase, type TestDatabase } from '@/testing/node-sqlite';

vi.mock('react-native', () => ({
  Platform: { OS: 'android' },
  PermissionsAndroid: {
    PERMISSIONS: {},
    check: vi.fn(async () => true),
    request: vi.fn(async () => 'granted'),
  },
}));
vi.mock('expo-secure-store', () => ({
  getItemAsync: vi.fn(async () => null),
  setItemAsync: vi.fn(async () => null),
  deleteItemAsync: vi.fn(async () => null),
}));
vi.mock('expo-file-system', () => ({}));
vi.mock('expo-constants', () => ({ default: { executionEnvironment: 'storeClient' } }));
vi.mock('expo-auth-session', () => ({ makeRedirectUri: () => 'orbit://oauth' }));
vi.mock('@/engine/plugins/platform', () => ({ getPluginPlatform: () => ({}) }));
vi.mock('@/engine/plugins/demand-runtime', () => ({
  getSmartPluginInstaller: () => ({}),
}));
vi.mock('expo-crypto', () => ({ randomUUID: () => 'uuid-native-test' }));
vi.mock('@/engine/safety/trash', () => ({
  SafetyTrash: class {
    list(): Promise<unknown[]> {
      return Promise.resolve([]);
    }
  },
}));
vi.mock('expo-linking', () => ({ openURL: vi.fn(async () => undefined) }));
vi.mock('@/engine/permissions/devices', () => ({
  listPairedDevices: vi.fn(async () => []),
}));
vi.mock('@/engine/tasks/tasks', () => ({
  listTasks: vi.fn(async () => []),
  getTaskStats: vi.fn(async () => ({
    openCount: 0,
    doneCount: 0,
    dueToday: 0,
    overdue: 0,
    nextReminderAt: null,
  })),
  createTask: vi.fn(),
  updateTask: vi.fn(),
  completeTask: vi.fn(),
  deleteTask: vi.fn(),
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

const AGENT: AgentIdentity = {
  id: 'master',
  name: 'Master',
  role: 'master',
  description: 'Local workspace agent',
  icon: 'sparkles',
};

const TOOL_NAMES = {
  json: 'plugin__orbit_builtin_data_toolkit__json_transform',
  table: 'plugin__orbit_builtin_data_toolkit__table_summarize',
  dedupe: 'plugin__orbit_builtin_data_toolkit__dedupe_compare',
  date: 'plugin__orbit_builtin_data_toolkit__date_time_math',
  text: 'plugin__orbit_builtin_data_toolkit__text_extract',
  hash: 'plugin__orbit_builtin_data_toolkit__hash_encode',
  calc: 'plugin__orbit_builtin_data_toolkit__calculate',
} as const;

type ToolkitTool = keyof typeof TOOL_NAMES;
type Harness = Awaited<ReturnType<typeof createNativeHarness>>;

let db: TestDatabase;

beforeEach(() => {
  db = createTestDatabase();
});

afterEach(() => {
  db.close();
});

async function enableDataToolkit(): Promise<Harness> {
  const harness = await createNativeHarness();
  const manifest = NATIVE_PLUGIN_MANIFESTS.find(
    (entry) => entry.pluginId === DATA_TOOLKIT_PLUGIN_ID
  )!;

  await harness.registry.install(DATA_TOOLKIT_PLUGIN_ID);
  await harness.permissions.grant(
    DATA_TOOLKIT_PLUGIN_ID,
    manifest.permissions,
    'core',
    'test'
  );
  await harness.registry.enable(DATA_TOOLKIT_PLUGIN_ID);
  return harness;
}

async function run(
  harness: Harness,
  tool: ToolkitTool,
  args: Record<string, unknown>
): Promise<{ content: string; trace: string; data: Record<string, unknown> }> {
  const registered = harness.toolHost.tools.get(TOOL_NAMES[tool]);
  expect(registered, `${TOOL_NAMES[tool]} should be registered`).toBeDefined();
  const result = await registered!.execute({ db, userId: 7 }, args);

  return {
    ...result,
    data: JSON.parse(result.content) as Record<string, unknown>,
  };
}

describe('orbit.data-toolkit manifest', () => {
  it('validates as a least-privilege, pure local tool plugin', () => {
    const manifest = NATIVE_PLUGIN_MANIFESTS.find(
      (entry) => entry.pluginId === DATA_TOOLKIT_PLUGIN_ID
    )!;

    expect(validateManifest(manifest).ok).toBe(true);
    expect(manifest.category).toBe('tool');
    expect(manifest.permissions).toEqual(['ai.invoke']);
    expect(manifest.capabilities).toEqual(['tools.ai']);
    expect(manifest.platformSupport).toEqual(['android', 'ios', 'web']);
    expect(manifest.dependencies.map((entry) => entry.pluginId)).toContain(
      'orbit.core.tools'
    );
    expect(manifest.permissions).not.toContain('network.access');
    expect(manifest.permissions).not.toContain('storage.read');
    expect(manifest.permissions).not.toContain('storage.write');
    expect(manifest.permissions).not.toContain('files.read');
  });
});

describe('orbit.data-toolkit registration', () => {
  it('registers exactly the four tools and removes them when disabled', async () => {
    const harness = await enableDataToolkit();

    expect(Array.from(harness.toolHost.tools.keys()).sort()).toEqual(
      Object.values(TOOL_NAMES).sort()
    );

    await harness.registry.disable(DATA_TOOLKIT_PLUGIN_ID);

    for (const name of Object.values(TOOL_NAMES)) {
      expect(harness.toolHost.has(name)).toBe(false);
    }
  });
});

describe('orbit.data-toolkit permission decisions', () => {
  const names = Object.values(TOOL_NAMES);

  it.each(names)('%s is default-allowed, low risk and local-only', (name) => {
    expect(DEFAULT_ALLOWED_TOOLS).toContain(name);
    expect(policyEngine.evaluate(name, {}).decision).toBe('allow');

    const action = classifyToolAction({
      toolName: name,
      args: {},
      agent: AGENT,
      projectId: 'orbit-workspace',
      projectLabel: 'Orbit workspace',
    });

    expect(action.category).toBe('database_operations');
    expect(action.risk).toBe('low');
    expect(action.autoApprove).toBe(true);
    expect(action.metadata).toMatchObject({
      localOnly: true,
      noNetwork: true,
      dataToolkit: true,
    });
  });

  it('groups the tools in their own data toolset, not the generic plugins one', () => {
    const groups = buildToolsets({ toolNames: names });

    expect(groups.find((group) => group.id === 'data')?.tools).toEqual(names);
    expect(groups.find((group) => group.id === 'plugins')).toBeUndefined();
  });
});

describe('json_transform', () => {
  it('renames, filters, reshapes and picks with path expressions only', async () => {
    const harness = await enableDataToolkit();
    const result = await run(harness, 'json', {
      json: JSON.stringify({
        user: { name: 'Ada', age: 36, roles: ['admin', 'dev'] },
        items: [
          { id: 1, status: 'active', score: 10 },
          { id: 2, status: 'inactive', score: 20 },
          { id: 3, status: 'active', score: 30 },
        ],
      }),
      operations: [
        { op: 'rename', from: 'user.age', to: 'user.years' },
        {
          op: 'filter',
          path: 'items',
          where: { path: 'status', op: 'eq', value: 'active' },
        },
        {
          op: 'reshape',
          path: 'items',
          fields: { id: 'id', points: 'score' },
        },
        { op: 'pick', paths: ['user.name', 'user.years', 'items'] },
      ],
    });

    expect(result.data.ok).toBe(true);
    expect(result.data.operationsApplied).toBe(4);
    expect(result.data.result).toEqual({
      user: { name: 'Ada', years: 36 },
      items: [
        { id: 1, points: 10 },
        { id: 3, points: 30 },
      ],
    });
  });

  it('accepts an already-parsed JSON value', async () => {
    const harness = await enableDataToolkit();
    const result = await run(harness, 'json', {
      json: { a: { b: 1 }, keep: true },
      operations: [{ op: 'pick', paths: ['a.b'] }],
    });

    expect(result.data).toMatchObject({ ok: true, result: { a: { b: 1 } } });
  });

  it('rejects malformed, oversized and prototype-polluting documents', async () => {
    const harness = await enableDataToolkit();
    const operations = [{ op: 'pick', paths: ['a'] }];

    const malformed = await run(harness, 'json', { json: '{nope', operations });
    expect(malformed.data.ok).toBe(false);

    const oversized = await run(harness, 'json', {
      json: JSON.stringify({ a: 'x'.repeat(300_000) }),
      operations,
    });
    expect(oversized.data.ok).toBe(false);

    const polluted = await run(harness, 'json', {
      json: '{"__proto__":{"polluted":true},"a":1}',
      operations,
    });
    expect(polluted.data.ok).toBe(false);
    expect(({} as Record<string, unknown>).polluted).toBeUndefined();
  });

  it('rejects unknown operations, bad paths and missing paths', async () => {
    const harness = await enableDataToolkit();
    const document = '{"a":{"b":1}}';

    for (const operations of [
      [{ op: 'execute', paths: ['a'] }],
      [{ op: 'pick', paths: ['a..b'] }],
      [{ op: 'pick', paths: ['a.missing'] }],
      [{ op: 'rename', from: 'a.b', to: '__proto__.x' }],
      [{ op: 'filter', path: 'a', where: { path: 'b', value: 1 } }],
    ]) {
      const result = await run(harness, 'json', { json: document, operations });
      expect(result.data.ok, JSON.stringify(operations)).toBe(false);
    }
  });

  it('rejects array indexes at or beyond the supported array bound', async () => {
    const harness = await enableDataToolkit();
    const result = await run(harness, 'json', {
      json: '{"items":[]}',
      operations: [{ op: 'pick', paths: ['items[10000]'] }],
    });

    expect(result.data.ok).toBe(false);
    expect(String(result.data.error)).toMatch(/invalid array index/);
  });
});

describe('table_summarize', () => {
  const CSV = ['region,sku,amount', 'EU,A,10', 'EU,B,5', 'US,A,7', 'EU,A,2'].join('\n');

  it('groups, sums, sorts and applies top-N over CSV', async () => {
    const harness = await enableDataToolkit();
    const result = await run(harness, 'table', {
      data: CSV,
      groupBy: ['region'],
      sum: ['amount'],
      sortBy: 'sum.amount',
      order: 'desc',
      topN: 1,
    });

    expect(result.data.ok).toBe(true);
    expect(result.data.rowCount).toBe(4);
    expect(result.data.groupCount).toBe(2);
    expect(result.data.truncated).toBe(true);
    expect(result.data.groups).toEqual([
      { key: { region: 'EU' }, count: 3, sums: { amount: 17 } },
    ]);
  });

  it('summarizes JSON rows with a stable sort', async () => {
    const harness = await enableDataToolkit();
    const result = await run(harness, 'table', {
      data: [
        { team: 'red', points: 3 },
        { team: 'blue', points: 5 },
        { team: 'red', points: 4 },
      ],
      groupBy: ['team'],
      sum: ['points'],
      sortBy: 'sum.points',
    });

    expect(result.data.groups).toEqual([
      { key: { team: 'blue' }, count: 1, sums: { points: 5 } },
      { key: { team: 'red' }, count: 2, sums: { points: 7 } },
    ]);
    expect(result.data.truncated).toBe(false);
  });

  it('rejects non-numeric sums, duplicate headers and malformed CSV', async () => {
    const harness = await enableDataToolkit();

    const nonNumeric = await run(harness, 'table', {
      data: 'region,amount\nEU,many',
      sum: ['amount'],
    });
    expect(nonNumeric.data.ok).toBe(false);
    expect(String(nonNumeric.data.error)).toMatch(/not numeric/);

    const duplicate = await run(harness, 'table', {
      data: 'a,a\n1,2',
    });
    expect(duplicate.data.ok).toBe(false);

    const unterminated = await run(harness, 'table', {
      data: 'a,b\n"open,2',
    });
    expect(unterminated.data.ok).toBe(false);

    const unknownColumn = await run(harness, 'table', {
      data: CSV,
      groupBy: ['planet'],
    });
    expect(unknownColumn.data.ok).toBe(false);
  });

  it('rejects oversized tables', async () => {
    const harness = await enableDataToolkit();
    const rows = Array.from({ length: 5_001 }, (_, index) => `r${index}`);
    const result = await run(harness, 'table', {
      data: `id\n${rows.join('\n')}`,
    });

    expect(result.data.ok).toBe(false);
    expect(String(result.data.error)).toMatch(/5000/);
  });
});

describe('dedupe_compare', () => {
  it('removes duplicates by key and by full row', async () => {
    const harness = await enableDataToolkit();
    const byKey = await run(harness, 'dedupe', {
      mode: 'dedupe',
      key: 'id',
      items: [
        { id: 1, name: 'first' },
        { id: 2, name: 'second' },
        { id: 1, name: 'third' },
      ],
    });

    expect(byKey.data).toMatchObject({
      ok: true,
      removedCount: 1,
      inputCount: 3,
      unique: [
        { id: 1, name: 'first' },
        { id: 2, name: 'second' },
      ],
      duplicates: [{ id: 1, name: 'third' }],
    });

    const fullRow = await run(harness, 'dedupe', {
      mode: 'dedupe',
      items: [
        { a: 1, b: 2 },
        { b: 2, a: 1 },
      ],
    });

    expect(fullRow.data).toMatchObject({
      removedCount: 1,
      unique: [{ a: 1, b: 2 }],
    });
  });

  it('diffs two lists as multisets', async () => {
    const harness = await enableDataToolkit();
    const result = await run(harness, 'dedupe', {
      mode: 'diff',
      key: 'id',
      left: [{ id: 1 }, { id: 2 }, { id: 2 }],
      right: [{ id: 2 }, { id: 3 }],
    });

    expect(result.data).toMatchObject({
      ok: true,
      added: [{ id: 3 }],
      removed: [{ id: 1 }, { id: 2 }],
      unchangedCount: 1,
      leftCount: 3,
      rightCount: 2,
    });
  });

  it('rejects oversized lists, missing keys and forbidden key names', async () => {
    const harness = await enableDataToolkit();

    const oversized = await run(harness, 'dedupe', {
      mode: 'dedupe',
      items: Array.from({ length: 5_001 }, (_, index) => index),
    });
    expect(oversized.data.ok).toBe(false);

    const missingKey = await run(harness, 'dedupe', {
      mode: 'dedupe',
      key: 'id',
      items: [{ id: 1 }, { name: 'no id' }],
    });
    expect(missingKey.data.ok).toBe(false);

    const forbidden = await run(harness, 'dedupe', {
      mode: 'dedupe',
      key: '__proto__',
      items: [{ a: 1 }],
    });
    expect(forbidden.data.ok).toBe(false);
  });
});

describe('date_time_math', () => {
  it('adds calendar days across a DST change but exact hours as elapsed time', async () => {
    const harness = await enableDataToolkit();
    const calendar = await run(harness, 'date', {
      operation: 'add',
      date: '2026-03-28T12:00:00',
      timeZone: 'Europe/Berlin',
      duration: { days: 1 },
    });

    expect(calendar.data).toMatchObject({
      ok: true,
      local: '2026-03-29T12:00:00+02:00',
      epochMs: Date.UTC(2026, 2, 29, 10, 0, 0),
    });

    const elapsed = await run(harness, 'date', {
      operation: 'add',
      date: '2026-03-28T12:00:00',
      timeZone: 'Europe/Berlin',
      duration: { hours: 24 },
    });

    expect(elapsed.data).toMatchObject({
      local: '2026-03-29T13:00:00+02:00',
    });
  });

  it('clamps month arithmetic to the end of the month', async () => {
    const harness = await enableDataToolkit();
    const result = await run(harness, 'date', {
      operation: 'add',
      date: '2026-01-31T12:00:00Z',
      duration: { months: 1 },
    });

    expect(result.data).toMatchObject({
      ok: true,
      iso: '2026-02-28T12:00:00.000Z',
      clampedDay: true,
    });
  });

  it('diffs instants and converts to another zone', async () => {
    const harness = await enableDataToolkit();
    const diff = await run(harness, 'date', {
      operation: 'diff',
      date: '2026-01-01T00:00:00Z',
      date2: '2026-01-02T02:03:04Z',
    });

    expect(diff.data).toMatchObject({
      ok: true,
      duration: {
        milliseconds: 93_784_000,
        negative: false,
        days: 1,
        hours: 2,
        minutes: 3,
        seconds: 4,
      },
    });

    const converted = await run(harness, 'date', {
      operation: 'convert',
      date: '2026-01-01T00:00:00Z',
      timeZone: 'Asia/Kolkata',
    });

    expect(converted.data).toMatchObject({
      ok: true,
      local: '2026-01-01T05:30:00+05:30',
      offsetMinutes: 330,
      epochMs: Date.UTC(2026, 0, 1),
    });

    const epoch = await run(harness, 'date', {
      operation: 'convert',
      date: 0,
      timeZone: 'UTC',
    });

    expect(epoch.data).toMatchObject({
      epochMs: 0,
      iso: '1970-01-01T00:00:00.000Z',
      local: '1970-01-01T00:00:00Z',
    });
  });

  it('requires operation-specific inputs in the tool schema before execution', async () => {
    const harness = await enableDataToolkit();
    const missingDuration = await run(harness, 'date', {
      operation: 'add',
      date: '2026-01-01',
    });
    expect(missingDuration.data).toMatchObject({ ok: false });
    expect(String(missingDuration.data.error)).toMatch(/Invalid arguments/);

    const missingDate2 = await run(harness, 'date', {
      operation: 'diff',
      date: '2026-01-01',
    });
    expect(missingDate2.data).toMatchObject({ ok: false });
    expect(String(missingDate2.data.error)).toMatch(/Invalid arguments/);

    const convert = await run(harness, 'date', {
      operation: 'convert',
      date: '2026-01-01',
      timeZone: 'UTC',
    });
    expect(convert.data).toMatchObject({ ok: true });
  });

  it('rejects invalid dates, unknown zones, DST gaps and bad durations', async () => {
    const harness = await enableDataToolkit();
    const attempts: Record<string, unknown>[] = [
      { operation: 'convert', date: '2026-02-30' },
      { operation: 'convert', date: '2026-01-01', timeZone: 'Mars/Olympus' },
      // 02:30 does not exist in Berlin on the spring-forward day.
      {
        operation: 'convert',
        date: '2026-03-29T02:30:00',
        timeZone: 'Europe/Berlin',
      },
      { operation: 'add', date: '2026-01-01', duration: {} },
      { operation: 'add', date: '2026-01-01', duration: { years: 1.5 } },
      { operation: 'diff', date: '2026-01-01' },
    ];

    for (const args of attempts) {
      const result = await run(harness, 'date', args);
      expect(result.data.ok, JSON.stringify(args)).toBe(false);
    }
  });
});

describe('bounded failure behaviour', () => {
  it.each<[ToolkitTool, Record<string, unknown>]>([
    ['json', {}],
    ['json', { json: 42, operations: 'nope' }],
    ['table', {}],
    ['table', { data: 42 }],
    ['dedupe', {}],
    ['dedupe', { mode: 'explode' }],
    ['date', {}],
    ['date', { operation: 'teleport', date: '2026-01-01' }],
  ])('%s never throws on malformed input %#', async (tool, args) => {
    const harness = await enableDataToolkit();
    const result = await run(harness, tool, args);

    expect(result.data.ok).toBe(false);
    expect(typeof result.data.error).toBe('string');
  });
});


describe('orbit.data-toolkit phase 3 tools', () => {
  it('extracts text, links and tables', async () => {
    const harness = await enableDataToolkit();
    const { data } = await run(harness, 'text', {
      content: '<p>Hello</p><a href="https://a.example">A</a>',
    });

    expect(data.text).toContain('Hello');
    expect(data.links).toEqual(['https://a.example']);
  });

  it('hashes and encodes safely', async () => {
    const harness = await enableDataToolkit();
    const { data } = await run(harness, 'hash', { action: 'hash', value: 'abc' });

    expect(data.result).toBe(
      'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad'
    );
  });

  it('calculates without eval', async () => {
    const harness = await enableDataToolkit();
    const { data } = await run(harness, 'calc', { expression: '2+3*4' });

    expect(data.value).toBe(14);
  });
});
