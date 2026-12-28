import type { SQLiteDatabase } from 'expo-sqlite';
import { describe, expect, it, vi } from 'vitest';

import { migrateDbIfNeeded } from '@/platform/database/db';

function migrationDb(version: number, columns: string[] = []) {
  const executed: string[] = [];

  const db = {
    getFirstAsync: vi.fn(async () => ({ user_version: version })),
    getAllAsync: vi.fn(async () => columns.map((name) => ({ name }))),
    execAsync: vi.fn(async (sql: string) => {
      executed.push(sql);
    }),
  };

  return { db: db as unknown as SQLiteDatabase, executed, mocks: db };
}

function migrateDb(db: SQLiteDatabase) {
  return migrateDbIfNeeded(db, { loadLegacyPinnedPluginIds: async () => [] });
}

describe('database migration', () => {
  it('adds scoped safety tables without touching a newer schema', async () => {
    const { db, executed } = migrationDb(13, ['id', 'user_id', 'title']);

    await migrateDb(db);

    const sql = executed.join('\n');

    // The v26, v27, v29 and v30 channel migrations each run in one transaction.
    expect(executed.filter((statement) => statement === 'BEGIN')).toHaveLength(6);
    expect(sql).toContain('ALTER TABLE permission_requests ADD COLUMN resource_key');
    expect(sql).toContain('ALTER TABLE permission_grants ADD COLUMN choice');
    expect(sql).toContain('CREATE TABLE IF NOT EXISTS permission_denials');
    expect(sql).toContain('CREATE TABLE IF NOT EXISTS permission_preferences');
    expect(sql).toContain(
      'PRIMARY KEY (user_id, agent_id, tool_name, category, project_id, scope_key, resource_key)'
    );
    expect(sql).toContain('CREATE TABLE IF NOT EXISTS agent_activity');
    expect(sql).toContain('CREATE TABLE IF NOT EXISTS trash_items');
    expect(sql).toContain('CREATE TABLE IF NOT EXISTS active_operations');
    expect(sql).toContain('CREATE TABLE IF NOT EXISTS agent_actions');
    expect(sql).toContain('CREATE TABLE IF NOT EXISTS app_registry');
    expect(sql).toContain('CREATE TABLE IF NOT EXISTS app_deep_links');
    expect(sql).toContain('CREATE TABLE IF NOT EXISTS app_action_audit');
    expect(sql).toContain('ALTER TABLE channels ADD COLUMN icon TEXT');
    expect(sql).toContain('ALTER TABLE channels ADD COLUMN purpose TEXT');
    expect(sql).toContain(
      'ALTER TABLE channels ADD COLUMN only_bound_plugin_tools INTEGER NOT NULL DEFAULT 0'
    );
    expect(sql).toContain('PRAGMA user_version = 34');
    expect(sql).not.toContain('PRAGMA user_version = 15');
  });

  it('applies the older agent migration on the way to v17', async () => {
    const { db, executed } = migrationDb(12, ['id', 'user_id', 'title']);

    await migrateDb(db);

    const sql = executed.join('\n');

    // v13, v26, v27, v29 and v30 each open one transaction on the way to the current schema.
    expect(executed.filter((sql) => sql === 'BEGIN')).toHaveLength(7);
    expect(sql).toContain('ALTER TABLE conversations ADD COLUMN agent_id TEXT');
    expect(sql).toContain("UPDATE conversations SET agent_id = 'master'");
    expect(sql).toContain('CREATE TABLE IF NOT EXISTS agent_configs');
    expect(sql).toContain('PRAGMA user_version = 34');
  });

  it('adds agent action cards when upgrading from v14', async () => {
    const { db, executed } = migrationDb(14);

    await migrateDb(db);

    const sql = executed.join('\n');

    expect(sql).toContain('CREATE TABLE IF NOT EXISTS agent_actions');
    expect(sql).toContain('CREATE TABLE IF NOT EXISTS app_registry');
    expect(sql).toContain('CREATE TABLE IF NOT EXISTS app_deep_links');
    expect(sql).toContain('CREATE TABLE IF NOT EXISTS app_action_audit');
    expect(sql).toContain('CREATE INDEX IF NOT EXISTS idx_agent_actions_user_updated');
    expect(sql).toContain('PRAGMA user_version = 34');
  });

  it('adds durable agent tables and workflow links when upgrading from v15', async () => {
    const { db, executed } = migrationDb(15, ['id', 'user_id', 'workflow_id']);

    await migrateDb(db);

    const sql = executed.join('\n');

    expect(sql).toContain('CREATE TABLE IF NOT EXISTS agent_tasks');
    expect(sql).toContain('CREATE TABLE IF NOT EXISTS agent_task_events');
    expect(sql).toContain('CREATE TABLE IF NOT EXISTS agent_task_attempts');
    expect(sql).toContain('CREATE TABLE IF NOT EXISTS agent_task_schedules');
    expect(sql).toContain('CREATE TABLE IF NOT EXISTS agent_memory');
    expect(sql).toContain('CREATE TABLE IF NOT EXISTS skill_versions');
    expect(sql).toContain('CREATE TABLE IF NOT EXISTS subagent_grants');
    expect(sql).toContain('ALTER TABLE workflow_runs ADD COLUMN agent_task_id TEXT');
    expect(sql).toContain('ALTER TABLE workflow_runs ADD COLUMN schedule_id TEXT');
    expect(sql).toContain('CREATE INDEX IF NOT EXISTS idx_workflow_runs_agent_task');
    expect(sql).toContain('PRAGMA user_version = 34');
  });

  it('adds the local Orbit Calendar when upgrading from v24', async () => {
    const { db, executed } = migrationDb(24);

    await migrateDb(db);

    const sql = executed.join('\n');

    expect(sql).toContain('CREATE TABLE IF NOT EXISTS calendar_events');
    expect(sql).toContain('CREATE INDEX IF NOT EXISTS idx_calendar_events_user_start');
    expect(sql).toContain('CREATE UNIQUE INDEX IF NOT EXISTS idx_calendar_events_external_uid');
    expect(sql).toContain('WHERE external_uid IS NOT NULL');
    expect(sql).toContain('UPDATE agent_configs');
    expect(sql).toContain("UNION SELECT 'calendar_search'");
    expect(sql).toContain("UNION SELECT 'calendar_delete'");
    expect(sql).toContain('PRAGMA user_version = 34');
  });

  it('builds the complete current schema on a fresh install', async () => {
    const { db, executed } = migrationDb(0);

    await migrateDb(db);

    const sql = executed.join('\n');

    expect(sql).toContain('CREATE TABLE IF NOT EXISTS users');
    expect(sql).toContain('CREATE TABLE IF NOT EXISTS workflows');
    expect(sql).toContain('CREATE TABLE IF NOT EXISTS agent_tasks');
    expect(sql).toContain('CREATE TABLE IF NOT EXISTS agent_memory');
    expect(sql).toContain('CREATE INDEX IF NOT EXISTS idx_workflow_runs_agent_task');
    expect(sql).toContain('CREATE TABLE IF NOT EXISTS monitor_items');
    expect(sql).toContain('CREATE TABLE IF NOT EXISTS monitor_runs');
    expect(sql).toContain('CREATE TABLE IF NOT EXISTS brief_log');
    expect(sql).toContain('CREATE TABLE IF NOT EXISTS monitor_source_status');
    expect(sql).toContain('CREATE TABLE IF NOT EXISTS monitor_briefs');
    expect(sql).toContain('CREATE TABLE IF NOT EXISTS calendar_events');
    expect(sql).toContain('CREATE TABLE IF NOT EXISTS skill_lifecycle_events');
    expect(sql).toContain('CREATE TABLE IF NOT EXISTS channel_sets');
    expect(sql).toContain('ALTER TABLE channels ADD COLUMN icon TEXT');
    expect(sql).toContain('ALTER TABLE channels ADD COLUMN purpose TEXT');
    expect(sql).toContain(
      'ALTER TABLE channels ADD COLUMN only_bound_plugin_tools INTEGER NOT NULL DEFAULT 0'
    );
    expect(sql).toContain('ALTER TABLE channels ADD COLUMN set_id TEXT');
    expect(sql).toContain('PRAGMA user_version = 34');
  });

  it('adds channel icon and purpose when upgrading from v26', async () => {
    const { db, executed } = migrationDb(26);

    await migrateDb(db);

    const sql = executed.join('\n');

    expect(sql).toContain('ALTER TABLE channels ADD COLUMN icon TEXT');
    expect(sql).toContain('ALTER TABLE channels ADD COLUMN purpose TEXT');
    expect(sql).toContain(
      'ALTER TABLE channels ADD COLUMN only_bound_plugin_tools INTEGER NOT NULL DEFAULT 0'
    );
    expect(sql).toContain('PRAGMA user_version = 34');
  });

  it('adds only_bound_plugin_tools when upgrading from v27', async () => {
    const { db, executed } = migrationDb(27, ['icon', 'purpose']);

    await migrateDb(db);

    const sql = executed.join('\n');

    expect(sql).toContain(
      'ALTER TABLE channels ADD COLUMN only_bound_plugin_tools INTEGER NOT NULL DEFAULT 0'
    );
    expect(executed.filter((statement) => statement === 'BEGIN')).toHaveLength(5);
    expect(sql).toContain('PRAGMA user_version = 34');
  });

  it('skips the channel ALTERs when icon, purpose and strict flag already exist', async () => {
    const { db, executed } = migrationDb(27, [
      'icon',
      'purpose',
      'only_bound_plugin_tools',
      'owner_agent_id',
      'set_id',
    ]);

    await migrateDb(db);

    const sql = executed.join('\n');

    expect(sql).not.toContain('ALTER TABLE channels ADD COLUMN');
    expect(executed.filter((statement) => statement === 'BEGIN')).toHaveLength(2);
    expect(sql).toContain('PRAGMA user_version = 34');
  });

  it('adds the channel owner and digest table when upgrading from v28', async () => {
    const { db, executed } = migrationDb(28, [
      'icon',
      'purpose',
      'only_bound_plugin_tools',
    ]);

    await migrateDb(db);

    const sql = executed.join('\n');

    expect(sql).toContain('ALTER TABLE channels ADD COLUMN owner_agent_id TEXT');
    expect(sql).toContain('CREATE TABLE IF NOT EXISTS channel_status');
    expect(sql).toContain('idx_channel_status_user_updated');
    expect(executed.filter((statement) => statement === 'BEGIN')).toHaveLength(4);
    expect(sql).toContain('PRAGMA user_version = 34');
  });

  it('adds channel sets and the channel set link when upgrading from v29', async () => {
    const { db, executed } = migrationDb(29, [
      'icon',
      'purpose',
      'only_bound_plugin_tools',
      'owner_agent_id',
    ]);

    await migrateDb(db);

    const sql = executed.join('\n');

    expect(sql).toContain('CREATE TABLE IF NOT EXISTS channel_sets');
    expect(sql).toContain('name TEXT NOT NULL COLLATE NOCASE');
    expect(sql).toContain('FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE');
    expect(sql).toContain('ALTER TABLE channels ADD COLUMN set_id TEXT');
    expect(sql).toContain('REFERENCES channel_sets (id) ON DELETE SET NULL');
    expect(sql).toContain('idx_channel_sets_user_archived_position');
    expect(sql).toContain('idx_channels_user_set');
    expect(executed.filter((statement) => statement === 'BEGIN')).toHaveLength(3);
    expect(sql).toContain('PRAGMA user_version = 34');
  });

  it('skips the channel set link when set_id already exists', async () => {
    const { db, executed } = migrationDb(29, ['set_id']);

    await migrateDb(db);

    const sql = executed.join('\n');

    expect(sql).not.toContain('ALTER TABLE channels ADD COLUMN set_id');
    expect(executed.filter((statement) => statement === 'BEGIN')).toHaveLength(2);
    expect(sql).toContain('PRAGMA user_version = 34');
  });

  it('adds durable skill lifecycle history when upgrading from v25', async () => {
    const { db, executed } = migrationDb(25);

    await migrateDb(db);

    const sql = executed.join('\n');

    expect(sql).toContain('CREATE TABLE IF NOT EXISTS skill_lifecycle_events');
    expect(sql).toContain('CREATE INDEX IF NOT EXISTS idx_skill_lifecycle_skill');
    expect(sql).toContain('PRAGMA user_version = 34');
  });

  it('adds hybrid agent columns and ledgers when upgrading from v16', async () => {
    const { db, executed } = migrationDb(16, ['id', 'status']);

    await migrateDb(db);

    const sql = executed.join('\n');

    expect(sql).toContain('ALTER TABLE agent_tasks ADD COLUMN hybrid_state TEXT');
    expect(sql).toContain('ALTER TABLE agent_tasks ADD COLUMN trace_id TEXT');
    expect(sql).toContain("ALTER TABLE agent_tasks ADD COLUMN plan_json TEXT NOT NULL DEFAULT '{}'");
    expect(sql).toContain("ALTER TABLE agent_tasks ADD COLUMN risk_json TEXT NOT NULL DEFAULT '{}'");
    expect(sql).toContain("WHEN 'awaiting_tool' THEN 'WAITING_FOR_APPROVAL'");
    expect(sql).toContain("WHEN 'needs_review' THEN 'BLOCKED'");
    expect(sql).toContain("WHEN 'completed' THEN 'COMPLETED'");
    expect(sql).toContain('ALTER TABLE agent_task_events ADD COLUMN trace_id TEXT');
    expect(sql).toContain('ALTER TABLE agent_task_events ADD COLUMN hybrid_state TEXT');
    expect(sql).toContain('ALTER TABLE agent_task_attempts ADD COLUMN trace_id TEXT');
    expect(sql).toContain('ALTER TABLE agent_task_attempts ADD COLUMN step_id TEXT');
    expect(sql).toContain('ALTER TABLE agent_task_schedules ADD COLUMN attempt INTEGER NOT NULL DEFAULT 0');
    expect(sql).toContain("ALTER TABLE agent_task_schedules ADD COLUMN backoff_json TEXT NOT NULL DEFAULT '{}'");
    expect(sql).toContain('CREATE TABLE IF NOT EXISTS agent_task_approvals');
    expect(sql).toContain('FOREIGN KEY (task_id) REFERENCES agent_tasks (id) ON DELETE CASCADE');
    expect(sql).toContain('CREATE INDEX IF NOT EXISTS idx_agent_task_approvals_user_state');
    expect(sql).toContain('CREATE TABLE IF NOT EXISTS hybrid_audit_events');
    expect(sql).toContain('CREATE INDEX IF NOT EXISTS idx_hybrid_audit_trace_created');
    expect(sql).toContain('CREATE TABLE IF NOT EXISTS skill_evaluations');
    expect(sql).toContain('CREATE INDEX IF NOT EXISTS idx_skill_evaluations_skill_version');
    expect(sql).toContain('PRAGMA user_version = 34');
  });

  it('skips additive ALTERs when the v17 columns are already present', async () => {
    const { db, executed } = migrationDb(16, [
      'hybrid_state',
      'trace_id',
      'plan_json',
      'risk_json',
      'step_id',
      'attempt',
      'backoff_json',
    ]);

    await migrateDb(db);

    const sql = executed.join('\n');

    expect(sql).not.toContain('ALTER TABLE agent_tasks ADD COLUMN');
    expect(sql).not.toContain('ALTER TABLE agent_task_events ADD COLUMN');
    expect(sql).not.toContain('ALTER TABLE agent_task_attempts ADD COLUMN');
    expect(sql).not.toContain('ALTER TABLE agent_task_schedules ADD COLUMN');
    expect(sql).toContain('CREATE TABLE IF NOT EXISTS agent_task_approvals');
  });

  it('adds the Hermes staged memory-write ledger when upgrading from v17', async () => {
    const { db, executed } = migrationDb(17);

    await migrateDb(db);

    const sql = executed.join('\n');

    expect(sql).toContain('CREATE TABLE IF NOT EXISTS hermes_memory_writes');
    expect(sql).toContain('CREATE INDEX IF NOT EXISTS idx_hermes_memory_writes_user_state');
    expect(sql).toContain('CREATE INDEX IF NOT EXISTS idx_hermes_memory_writes_fingerprint');
    expect(sql).toContain('PRAGMA user_version = 34');
  });

  it('adds artifact key-value storage when upgrading from v18', async () => {
    const { db, executed } = migrationDb(18);

    await migrateDb(db);

    const sql = executed.join('\n');

    expect(sql).toContain('CREATE TABLE IF NOT EXISTS artifact_kv');
    expect(sql).toContain('PRIMARY KEY (user_id, artifact_id, key)');
    expect(sql).toContain(
      'FOREIGN KEY (artifact_id) REFERENCES artifacts (id) ON DELETE CASCADE'
    );
    expect(sql).toContain('FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE');
    expect(sql).toContain('PRAGMA user_version = 34');
  });

  it('adds Buddy companion ledger tables when upgrading from v19', async () => {
    const { db, executed } = migrationDb(19);

    await migrateDb(db);

    const sql = executed.join('\n');

    expect(sql).toContain('CREATE TABLE IF NOT EXISTS buddy_reactions');
    expect(sql).toContain('UNIQUE (user_id, event_key)');
    expect(sql).toContain('CREATE TABLE IF NOT EXISTS buddy_reward_ledger');
    expect(sql).toContain('UNIQUE (user_id, user_buddy_id, source_key)');
    expect(sql).toContain('CREATE TABLE IF NOT EXISTS buddy_daily_counters');
    expect(sql).toContain('CREATE TABLE IF NOT EXISTS buddy_achievements');
    expect(sql).toContain('CREATE TABLE IF NOT EXISTS buddy_character_unlocks');
    expect(sql).toContain('CREATE TABLE IF NOT EXISTS buddy_customization');
    expect(sql).toContain('PRAGMA user_version = 34');
  });

  it('adds the turn idempotency key when upgrading from v20', async () => {
    const { db, executed, mocks } = migrationDb(20, ['id', 'role', 'content', 'meta']);

    await migrateDb(db);

    const sql = executed.join('\n');

    expect(sql).toContain('ALTER TABLE messages ADD COLUMN turn_key TEXT');
    expect(sql).toContain('CREATE UNIQUE INDEX IF NOT EXISTS idx_messages_turn_key');
    expect(sql).toContain('WHERE turn_key IS NOT NULL');
    expect(mocks.execAsync).toHaveBeenCalledWith(expect.stringContaining('PRAGMA user_version = 34'));
  });

  it('skips the turn-key ALTER when the column already exists', async () => {
    const { db, executed } = migrationDb(20, ['id', 'role', 'content', 'meta', 'turn_key']);

    await migrateDb(db);

    expect(executed.join('\n')).not.toContain('ALTER TABLE messages ADD COLUMN turn_key');
  });

  it('adds per-account app settings when upgrading from v33', async () => {
    const { db, executed } = migrationDb(33);

    await migrateDb(db);

    const sql = executed.join('\n');
    expect(sql).toContain('CREATE TABLE IF NOT EXISTS app_settings');
    expect(sql).toContain('FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE');
    expect(sql).toContain('PRAGMA user_version = 34');
  });

  it('applies connection pragmas but runs no migrations when the schema is current', async () => {
    const { db, executed } = migrationDb(34);

    await migrateDb(db);

    expect(executed).toHaveLength(1);
    expect(executed[0]).toContain('PRAGMA foreign_keys = ON');
    expect(executed[0]).not.toContain('PRAGMA user_version = 34');
  });
});
