import type { SQLiteDatabase } from 'expo-sqlite';

import { runInTransaction } from '@/platform/database/db-transaction';
import { migratePinnedPluginsToChannels } from '@/platform/database/migrations/channel-migration';
import { applyConnectionPragmas } from '@/platform/database/pragmas';

export const DATABASE_NAME = 'orbit.db';

export type DbMigrationOptions = {
  /**
   * Injected by tests (and available to headless tooling) so migration never
   * touches SecureStore while running a hermetic database check.
   */
  loadLegacyPinnedPluginIds?: () => Promise<readonly string[]>;
  now?: () => number;
};

async function loadLegacyPinnedPluginIdsFromDevice(): Promise<readonly string[]> {
  try {
    const { loadPinnedPluginIds } = await import('./pinned-plugins');
    return await loadPinnedPluginIds();
  } catch (error) {
    console.warn('Could not read legacy pinned plugins for migration.', error);
    return [];
  }
}

/**
 * Creates the local-only backend schema. Everything (accounts, sessions,
 * tasks and the agent conversation) lives in SQLite on the device.
 */
export async function migrateDbIfNeeded(
  db: SQLiteDatabase,
  options: DbMigrationOptions = {}
): Promise<void> {
  const DATABASE_VERSION = 34;

  // Connection pragmas are per connection (except WAL, which persists in the
  // file). Apply them before the version check so returning installs also get
  // foreign key enforcement and busy timeout.
  await applyConnectionPragmas(db);

  const result = await db.getFirstAsync<{ user_version: number }>('PRAGMA user_version');
  let currentDbVersion = result?.user_version ?? 0;

  if (currentDbVersion >= DATABASE_VERSION) {
    return;
  }

  if (currentDbVersion === 0) {
    await db.execAsync(`
      PRAGMA journal_mode = WAL;
      PRAGMA foreign_keys = ON;

      CREATE TABLE IF NOT EXISTS users (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        name TEXT NOT NULL,
        email TEXT NOT NULL UNIQUE COLLATE NOCASE,
        password_hash TEXT NOT NULL,
        password_salt TEXT NOT NULL,
        created_at INTEGER NOT NULL
      );

      CREATE TABLE IF NOT EXISTS sessions (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        user_id INTEGER NOT NULL,
        token_hash TEXT NOT NULL UNIQUE,
        created_at INTEGER NOT NULL,
        expires_at INTEGER NOT NULL,
        FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE
      );

      CREATE INDEX IF NOT EXISTS idx_sessions_token_hash ON sessions (token_hash);
      CREATE INDEX IF NOT EXISTS idx_sessions_user_id ON sessions (user_id);
    `);

    currentDbVersion = 1;
  }

  if (currentDbVersion === 1) {
    await db.execAsync(`
      CREATE TABLE IF NOT EXISTS tasks (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        user_id INTEGER NOT NULL,
        title TEXT NOT NULL,
        notes TEXT,
        due_at INTEGER,
        remind_at INTEGER,
        priority TEXT NOT NULL DEFAULT 'normal',
        status TEXT NOT NULL DEFAULT 'open',
        notification_id TEXT,
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL,
        completed_at INTEGER,
        FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE
      );

      CREATE INDEX IF NOT EXISTS idx_tasks_user_status_due
        ON tasks (user_id, status, due_at);

      CREATE TABLE IF NOT EXISTS messages (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        user_id INTEGER NOT NULL,
        role TEXT NOT NULL,
        content TEXT NOT NULL,
        meta TEXT,
        created_at INTEGER NOT NULL,
        FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE
      );

      CREATE INDEX IF NOT EXISTS idx_messages_user_created
        ON messages (user_id, created_at);
    `);

    currentDbVersion = 2;
  }

  if (currentDbVersion === 2) {
    const messageColumns = await db.getAllAsync<{ name: string }>('PRAGMA table_info(messages)');
    const hasConversationId = messageColumns.some(
      (column) => column.name === 'conversation_id'
    );

    await db.execAsync(`
      CREATE TABLE IF NOT EXISTS conversations (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        user_id INTEGER NOT NULL,
        title TEXT NOT NULL,
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL,
        FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE
      );

      CREATE INDEX IF NOT EXISTS idx_conversations_user_updated
        ON conversations (user_id, updated_at DESC);
    `);

    if (!hasConversationId) {
      await db.execAsync(`
        ALTER TABLE messages ADD COLUMN conversation_id INTEGER
          REFERENCES conversations (id) ON DELETE CASCADE;
      `);
    }

    await db.execAsync(`
      CREATE INDEX IF NOT EXISTS idx_messages_conversation_created
        ON messages (conversation_id, id);

      INSERT INTO conversations (user_id, title, created_at, updated_at)
      SELECT m.user_id, 'Earlier chat', MIN(m.created_at), MAX(m.created_at)
      FROM messages m
      WHERE NOT EXISTS (
        SELECT 1 FROM conversations c WHERE c.user_id = m.user_id
      )
      GROUP BY m.user_id;

      UPDATE messages
      SET conversation_id = (
        SELECT c.id
        FROM conversations c
        WHERE c.user_id = messages.user_id
        ORDER BY c.id ASC
        LIMIT 1
      )
      WHERE conversation_id IS NULL;
    `);

    currentDbVersion = 3;
  }

  if (currentDbVersion === 3) {
    await db.execAsync(`
      CREATE TABLE IF NOT EXISTS events (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        conversation_id INTEGER NOT NULL,
        user_id INTEGER NOT NULL,
        type TEXT NOT NULL,
        payload TEXT NOT NULL,
        created_at INTEGER NOT NULL,
        sequence_number INTEGER NOT NULL,
        FOREIGN KEY (conversation_id) REFERENCES conversations (id) ON DELETE CASCADE,
        FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE
      );

      CREATE INDEX IF NOT EXISTS idx_events_conversation_sequence
        ON events (conversation_id, sequence_number);
      CREATE INDEX IF NOT EXISTS idx_events_type
        ON events (type);
      CREATE INDEX IF NOT EXISTS idx_events_created
        ON events (created_at);
    `);

    currentDbVersion = 4;
  }

  if (currentDbVersion === 4) {
    await db.execAsync(`
      CREATE TABLE IF NOT EXISTS plugins (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        name TEXT NOT NULL,
        type TEXT NOT NULL,
        code TEXT NOT NULL,
        config TEXT,
        enabled INTEGER NOT NULL DEFAULT 1,
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL
      );

      CREATE INDEX IF NOT EXISTS idx_plugins_type_enabled
        ON plugins (type, enabled);

      CREATE TABLE IF NOT EXISTS overlays (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        slot TEXT NOT NULL,
        name TEXT NOT NULL,
        code TEXT NOT NULL,
        enabled INTEGER NOT NULL DEFAULT 1,
        created_at INTEGER NOT NULL
      );

      CREATE INDEX IF NOT EXISTS idx_overlays_slot_enabled
        ON overlays (slot, enabled);
    `);

    currentDbVersion = 5;
  }

  if (currentDbVersion === 5) {
    await db.execAsync(`
      CREATE TABLE IF NOT EXISTS skills (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        description TEXT NOT NULL,
        version TEXT NOT NULL,
        capabilities TEXT NOT NULL,
        enabled INTEGER NOT NULL DEFAULT 1,
        auto_load INTEGER NOT NULL DEFAULT 0,
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL
      );

      CREATE TABLE IF NOT EXISTS hooks (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        description TEXT NOT NULL,
        hook_type TEXT NOT NULL,
        enabled INTEGER NOT NULL DEFAULT 1,
        code TEXT NOT NULL,
        priority INTEGER NOT NULL DEFAULT 0,
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL
      );

      CREATE INDEX IF NOT EXISTS idx_hooks_type_enabled
        ON hooks (hook_type, enabled);

      CREATE TABLE IF NOT EXISTS subagents (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        description TEXT NOT NULL,
        version TEXT NOT NULL,
        capabilities TEXT NOT NULL,
        enabled INTEGER NOT NULL DEFAULT 1,
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL
      );

      CREATE TABLE IF NOT EXISTS subagent_tasks (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        description TEXT NOT NULL,
        status TEXT NOT NULL DEFAULT 'idle',
        input TEXT NOT NULL,
        output TEXT,
        error TEXT,
        created_at INTEGER NOT NULL,
        started_at INTEGER,
        completed_at INTEGER,
        parent_conversation_id INTEGER,
        agent_id TEXT,
        FOREIGN KEY (parent_conversation_id) REFERENCES conversations (id) ON DELETE CASCADE
      );

      CREATE INDEX IF NOT EXISTS idx_subagent_tasks_parent
        ON subagent_tasks (parent_conversation_id);
      CREATE INDEX IF NOT EXISTS idx_subagent_tasks_status
        ON subagent_tasks (status);
    `);

    currentDbVersion = 6;
  }

  if (currentDbVersion === 6) {
    await db.execAsync(`
      CREATE TABLE IF NOT EXISTS permission_agents (
        id TEXT PRIMARY KEY,
        user_id INTEGER NOT NULL,
        name TEXT NOT NULL,
        role TEXT NOT NULL,
        description TEXT NOT NULL,
        icon TEXT,
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL,
        FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE
      );

      CREATE INDEX IF NOT EXISTS idx_permission_agents_user
        ON permission_agents (user_id);

      CREATE TABLE IF NOT EXISTS permission_requests (
        id TEXT PRIMARY KEY,
        user_id INTEGER NOT NULL,
        agent_id TEXT NOT NULL,
        agent_name TEXT NOT NULL,
        agent_role TEXT NOT NULL,
        category TEXT NOT NULL,
        risk TEXT NOT NULL,
        tool_name TEXT NOT NULL,
        project_id TEXT NOT NULL,
        project_label TEXT NOT NULL,
        conversation_id INTEGER,
        title TEXT NOT NULL,
        summary TEXT NOT NULL,
        actions TEXT NOT NULL,
        target TEXT NOT NULL,
        reason TEXT NOT NULL,
        command_preview TEXT,
        scope_key TEXT NOT NULL,
        allow_always INTEGER NOT NULL DEFAULT 0,
        status TEXT NOT NULL,
        resolution TEXT,
        created_at INTEGER NOT NULL,
        expires_at INTEGER NOT NULL,
        resolved_at INTEGER,
        metadata TEXT NOT NULL,
        FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE,
        FOREIGN KEY (conversation_id) REFERENCES conversations (id) ON DELETE SET NULL
      );

      CREATE INDEX IF NOT EXISTS idx_permission_requests_user_created
        ON permission_requests (user_id, created_at DESC);
      CREATE INDEX IF NOT EXISTS idx_permission_requests_status
        ON permission_requests (status);
      CREATE INDEX IF NOT EXISTS idx_permission_requests_agent
        ON permission_requests (agent_id);

      CREATE TABLE IF NOT EXISTS permission_grants (
        id TEXT PRIMARY KEY,
        user_id INTEGER NOT NULL,
        request_id TEXT,
        agent_id TEXT NOT NULL,
        agent_name TEXT NOT NULL,
        tool_name TEXT NOT NULL,
        category TEXT NOT NULL,
        scope_key TEXT NOT NULL,
        project_id TEXT NOT NULL,
        project_label TEXT NOT NULL,
        scope TEXT NOT NULL,
        risk TEXT NOT NULL,
        title TEXT NOT NULL,
        created_at INTEGER NOT NULL,
        expires_at INTEGER,
        last_used_at INTEGER,
        use_count INTEGER NOT NULL DEFAULT 0,
        max_uses INTEGER,
        revoked_at INTEGER,
        status TEXT NOT NULL DEFAULT 'active',
        FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE
      );

      CREATE INDEX IF NOT EXISTS idx_permission_grants_user_status
        ON permission_grants (user_id, status);
      CREATE INDEX IF NOT EXISTS idx_permission_grants_scope
        ON permission_grants (
          user_id, agent_id, tool_name, category, project_id, scope_key, status
        );

      CREATE TABLE IF NOT EXISTS permission_audit (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        user_id INTEGER NOT NULL,
        request_id TEXT,
        grant_id TEXT,
        agent_id TEXT,
        event TEXT NOT NULL,
        category TEXT,
        risk TEXT,
        tool_name TEXT,
        project_id TEXT,
        detail TEXT NOT NULL,
        created_at INTEGER NOT NULL,
        FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE
      );

      CREATE INDEX IF NOT EXISTS idx_permission_audit_user_created
        ON permission_audit (user_id, created_at DESC);
      CREATE INDEX IF NOT EXISTS idx_permission_audit_request
        ON permission_audit (request_id);

      CREATE TABLE IF NOT EXISTS paired_devices (
        id TEXT PRIMARY KEY,
        user_id INTEGER NOT NULL,
        name TEXT NOT NULL,
        platform TEXT NOT NULL,
        endpoint TEXT NOT NULL,
        fingerprint TEXT NOT NULL,
        status TEXT NOT NULL DEFAULT 'paired',
        capabilities TEXT NOT NULL,
        paired_at INTEGER NOT NULL,
        last_seen_at INTEGER,
        FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE
      );

      CREATE INDEX IF NOT EXISTS idx_paired_devices_user_status
        ON paired_devices (user_id, status);

      CREATE TABLE IF NOT EXISTS permission_state (
        key TEXT PRIMARY KEY,
        value TEXT NOT NULL,
        updated_at INTEGER NOT NULL
      );
    `);

    currentDbVersion = 7;
  }

  if (currentDbVersion === 7) {
    // Phase 1: Buddy System tables
    await db.execAsync(`
      -- User's owned buddies + progression
      CREATE TABLE IF NOT EXISTS user_buddies (
        id TEXT PRIMARY KEY,
        user_id INTEGER NOT NULL,
        species_id TEXT NOT NULL,          -- e.g. 'fox', 'raven'
        nickname TEXT,                   -- optional custom name (default = species name)
        current_form_id TEXT NOT NULL,   -- e.g. 'fox_base', 'fox_aether'
        level INTEGER NOT NULL DEFAULT 1,
        xp INTEGER NOT NULL DEFAULT 0,
        bond INTEGER NOT NULL DEFAULT 0,  -- 0-100
        is_active INTEGER NOT NULL DEFAULT 0, -- only one active at a time
        unlocked_forms TEXT NOT NULL DEFAULT '[]', -- JSON array of form_ids
        stats_override TEXT,             -- optional JSON for custom stats
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL,
        last_interacted_at INTEGER,
        FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE
      );

      CREATE INDEX IF NOT EXISTS idx_user_buddies_user
        ON user_buddies (user_id);
      CREATE INDEX IF NOT EXISTS idx_user_buddies_active
        ON user_buddies (user_id, is_active);
      CREATE INDEX IF NOT EXISTS idx_user_buddies_species
        ON user_buddies (user_id, species_id);

      -- Evolution history / log
      CREATE TABLE IF NOT EXISTS buddy_evolution_log (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        user_id INTEGER NOT NULL,
        user_buddy_id TEXT NOT NULL,
        from_form_id TEXT NOT NULL,
        to_form_id TEXT NOT NULL,
        level_at INTEGER NOT NULL,
        bond_at INTEGER NOT NULL,
        method TEXT NOT NULL,              -- 'level', 'item', 'bond', 'event', 'branch'
        created_at INTEGER NOT NULL,
        FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE,
        FOREIGN KEY (user_buddy_id) REFERENCES user_buddies (id) ON DELETE CASCADE
      );

      CREATE INDEX IF NOT EXISTS idx_buddy_evolution_log_user
        ON buddy_evolution_log (user_id, created_at DESC);

      -- Simple inventory for evolution items (Core, Orb, etc.)
      CREATE TABLE IF NOT EXISTS buddy_inventory (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        user_id INTEGER NOT NULL,
        item_id TEXT NOT NULL,             -- 'evolution_core', 'spirit_orb', 'mythic_shard'...
        quantity INTEGER NOT NULL DEFAULT 0,
        updated_at INTEGER NOT NULL,
        UNIQUE(user_id, item_id),
        FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE
      );

      CREATE INDEX IF NOT EXISTS idx_buddy_inventory_user
        ON buddy_inventory (user_id);
    `);

    currentDbVersion = 8;
  }

  if (currentDbVersion === 8) {
    // Workflows: saved, reusable instructions the agent can run on demand.
    await db.execAsync(`
      CREATE TABLE IF NOT EXISTS workflows (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        user_id INTEGER NOT NULL,
        name TEXT NOT NULL,
        instruction TEXT NOT NULL,
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL,
        FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE
      );

      CREATE INDEX IF NOT EXISTS idx_workflows_user_updated
        ON workflows (user_id, updated_at DESC);

      CREATE TABLE IF NOT EXISTS workflow_runs (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        user_id INTEGER NOT NULL,
        workflow_id INTEGER NOT NULL,
        conversation_id INTEGER,
        status TEXT NOT NULL DEFAULT 'running',
        started_at INTEGER NOT NULL,
        finished_at INTEGER,
        summary TEXT NOT NULL DEFAULT '',
        traces TEXT NOT NULL DEFAULT '[]',
        FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE,
        FOREIGN KEY (workflow_id) REFERENCES workflows (id) ON DELETE CASCADE
      );

      CREATE INDEX IF NOT EXISTS idx_workflow_runs_user_started
        ON workflow_runs (user_id, started_at DESC);
      CREATE INDEX IF NOT EXISTS idx_workflow_runs_workflow
        ON workflow_runs (workflow_id, id DESC);
    `);

    currentDbVersion = 9;
  }

  if (currentDbVersion === 9) {
    // Artifacts: substantial self-contained content produced by the agent.
    await db.execAsync(`
      CREATE TABLE IF NOT EXISTS artifacts (
        id TEXT PRIMARY KEY,
        user_id INTEGER NOT NULL,
        conversation_id INTEGER,
        title TEXT NOT NULL,
        type TEXT NOT NULL,
        language TEXT,
        current_version INTEGER NOT NULL DEFAULT 1,
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL,
        FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE,
        FOREIGN KEY (conversation_id) REFERENCES conversations (id) ON DELETE SET NULL
      );

      CREATE INDEX IF NOT EXISTS idx_artifacts_user_updated
        ON artifacts (user_id, updated_at DESC);

      CREATE TABLE IF NOT EXISTS artifact_versions (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        artifact_id TEXT NOT NULL,
        version INTEGER NOT NULL,
        content TEXT NOT NULL,
        summary TEXT,
        created_at INTEGER NOT NULL,
        FOREIGN KEY (artifact_id) REFERENCES artifacts (id) ON DELETE CASCADE,
        UNIQUE (artifact_id, version)
      );

      CREATE INDEX IF NOT EXISTS idx_artifact_versions_artifact_version
        ON artifact_versions (artifact_id, version DESC);
    `);

    currentDbVersion = 10;
  }

  if (currentDbVersion === 10) {
    await db.execAsync(`
      ALTER TABLE user_buddies ADD COLUMN mood TEXT NOT NULL DEFAULT 'calm';

      CREATE TABLE IF NOT EXISTS buddy_activity_log (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        user_id INTEGER NOT NULL,
        user_buddy_id TEXT NOT NULL,
        activity TEXT NOT NULL,
        xp_gained INTEGER NOT NULL DEFAULT 0,
        bond_gained INTEGER NOT NULL DEFAULT 0,
        created_at INTEGER NOT NULL,
        FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE,
        FOREIGN KEY (user_buddy_id) REFERENCES user_buddies (id) ON DELETE CASCADE
      );

      CREATE INDEX IF NOT EXISTS idx_buddy_activity_log_user
        ON buddy_activity_log (user_id, created_at DESC);
      CREATE INDEX IF NOT EXISTS idx_buddy_activity_log_buddy
        ON buddy_activity_log (user_buddy_id, created_at DESC);
    `);

    currentDbVersion = 11;
  }

  if (currentDbVersion === 11) {
    await db.execAsync(`
      CREATE TABLE IF NOT EXISTS plugin_records (
        plugin_id TEXT PRIMARY KEY NOT NULL,
        name TEXT NOT NULL,
        version TEXT NOT NULL,
        manifest TEXT NOT NULL,
        trust_level TEXT NOT NULL,
        source TEXT NOT NULL,
        status TEXT NOT NULL,
        enabled INTEGER NOT NULL DEFAULT 0,
        installed_at INTEGER NOT NULL DEFAULT 0,
        updated_at INTEGER NOT NULL DEFAULT 0,
        last_started_at INTEGER,
        last_stopped_at INTEGER,
        error TEXT,
        health_json TEXT,
        data_schema_version INTEGER NOT NULL DEFAULT 1,
        legacy INTEGER NOT NULL DEFAULT 0
      );

      CREATE INDEX IF NOT EXISTS idx_plugin_records_status
        ON plugin_records (status, enabled);
      CREATE INDEX IF NOT EXISTS idx_plugin_records_legacy
        ON plugin_records (legacy);

      CREATE TABLE IF NOT EXISTS plugin_versions (
        plugin_id TEXT NOT NULL,
        version TEXT NOT NULL,
        manifest TEXT NOT NULL,
        source TEXT NOT NULL,
        installed_at INTEGER NOT NULL,
        PRIMARY KEY (plugin_id, version),
        FOREIGN KEY (plugin_id) REFERENCES plugin_records (plugin_id) ON DELETE CASCADE
      );

      CREATE TABLE IF NOT EXISTS plugin_dependencies (
        plugin_id TEXT NOT NULL,
        dependency_id TEXT NOT NULL,
        version_range TEXT NOT NULL,
        optional INTEGER NOT NULL DEFAULT 0,
        PRIMARY KEY (plugin_id, dependency_id),
        FOREIGN KEY (plugin_id) REFERENCES plugin_records (plugin_id) ON DELETE CASCADE
      );

      CREATE TABLE IF NOT EXISTS plugin_permissions (
        plugin_id TEXT NOT NULL,
        permission TEXT NOT NULL,
        granted INTEGER NOT NULL DEFAULT 0,
        source TEXT NOT NULL,
        granted_at INTEGER NOT NULL DEFAULT 0,
        revoked_at INTEGER,
        PRIMARY KEY (plugin_id, permission)
      );

      CREATE TABLE IF NOT EXISTS plugin_permission_audit (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        plugin_id TEXT NOT NULL,
        event TEXT NOT NULL,
        permissions TEXT NOT NULL,
        source TEXT NOT NULL,
        detail TEXT NOT NULL,
        created_at INTEGER NOT NULL
      );

      CREATE INDEX IF NOT EXISTS idx_plugin_permission_audit_plugin
        ON plugin_permission_audit (plugin_id, id DESC);

      CREATE TABLE IF NOT EXISTS plugin_install_history (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        plugin_id TEXT NOT NULL,
        action TEXT NOT NULL,
        from_version TEXT,
        to_version TEXT,
        status TEXT NOT NULL,
        detail TEXT NOT NULL,
        created_at INTEGER NOT NULL
      );

      CREATE INDEX IF NOT EXISTS idx_plugin_install_history_plugin
        ON plugin_install_history (plugin_id, id DESC);
      CREATE INDEX IF NOT EXISTS idx_plugin_install_history_created
        ON plugin_install_history (created_at DESC);

      CREATE TABLE IF NOT EXISTS plugin_settings (
        plugin_id TEXT NOT NULL,
        key TEXT NOT NULL,
        value TEXT NOT NULL,
        updated_at INTEGER NOT NULL,
        PRIMARY KEY (plugin_id, key)
      );

      CREATE TABLE IF NOT EXISTS plugin_kv (
        plugin_id TEXT NOT NULL,
        key TEXT NOT NULL,
        value TEXT NOT NULL,
        updated_at INTEGER NOT NULL,
        bytes INTEGER NOT NULL DEFAULT 0,
        PRIMARY KEY (plugin_id, key)
      );

      CREATE INDEX IF NOT EXISTS idx_plugin_kv_plugin
        ON plugin_kv (plugin_id);

      CREATE TABLE IF NOT EXISTS plugin_backups (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        plugin_id TEXT NOT NULL,
        from_version TEXT NOT NULL,
        to_version TEXT NOT NULL,
        data TEXT NOT NULL,
        created_at INTEGER NOT NULL
      );

      CREATE INDEX IF NOT EXISTS idx_plugin_backups_plugin
        ON plugin_backups (plugin_id, id DESC);

      CREATE TABLE IF NOT EXISTS plugin_meta (
        key TEXT PRIMARY KEY NOT NULL,
        value TEXT NOT NULL,
        updated_at INTEGER NOT NULL
      );
    `);

    currentDbVersion = 12;
  }

  // Agent chat v13: conversations are owned by an agent, and per-agent
  // instructions/tool access live in the same encrypted-on-device SQLite DB.
  if (currentDbVersion === 12) {
    const conversationColumns = await db.getAllAsync<{ name: string }>(
      'PRAGMA table_info(conversations)'
    );
    const hasAgentId = conversationColumns.some((column) => column.name === 'agent_id');

    // One transaction keeps the column, backfill, and supporting tables in
    // lockstep. A crash mid-migration must not leave agent_id NULL forever.
    await runInTransaction(db, async () => {
      if (!hasAgentId) {
        await db.execAsync(`
          ALTER TABLE conversations ADD COLUMN agent_id TEXT;
          UPDATE conversations SET agent_id = 'master' WHERE agent_id IS NULL;
        `);
      }

      await db.execAsync(`
        CREATE TABLE IF NOT EXISTS agent_configs (
          user_id INTEGER NOT NULL,
          agent_id TEXT NOT NULL,
          instructions TEXT NOT NULL DEFAULT '',
          memory TEXT NOT NULL DEFAULT '',
          tool_access_mode TEXT NOT NULL DEFAULT 'selected',
          allowed_tools TEXT NOT NULL DEFAULT '[]',
          created_at INTEGER NOT NULL,
          updated_at INTEGER NOT NULL,
          PRIMARY KEY (user_id, agent_id),
          FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE
        );

        CREATE INDEX IF NOT EXISTS idx_agent_configs_user
          ON agent_configs (user_id);

        CREATE INDEX IF NOT EXISTS idx_conversations_user_agent
          ON conversations (user_id, agent_id, updated_at DESC);
      `);
    });

    currentDbVersion = 13;
  }

  // Agent Safety v14: scoped/expiring grants, persistent denials, a hash-linked
  // activity journal, real trash entries and cancellable operation tracking.
  if (currentDbVersion === 13) {
    await db.execAsync(`
      ALTER TABLE permission_requests ADD COLUMN resource_key TEXT NOT NULL DEFAULT '';
      ALTER TABLE permission_requests ADD COLUMN fingerprint TEXT NOT NULL DEFAULT '';
      ALTER TABLE permission_requests ADD COLUMN fresh_confirmation INTEGER NOT NULL DEFAULT 0;
      ALTER TABLE permission_requests ADD COLUMN reversible INTEGER NOT NULL DEFAULT 1;
      ALTER TABLE permission_requests ADD COLUMN external INTEGER NOT NULL DEFAULT 0;

      ALTER TABLE permission_grants ADD COLUMN resource_key TEXT NOT NULL DEFAULT '';
      ALTER TABLE permission_grants ADD COLUMN fingerprint TEXT NOT NULL DEFAULT '';
      ALTER TABLE permission_grants ADD COLUMN session_id TEXT NOT NULL DEFAULT '';
      ALTER TABLE permission_grants ADD COLUMN choice TEXT NOT NULL DEFAULT 'always_allow';
      ALTER TABLE permission_grants ADD COLUMN narrow INTEGER NOT NULL DEFAULT 1;

      CREATE TABLE IF NOT EXISTS permission_denials (
        id TEXT PRIMARY KEY,
        user_id INTEGER NOT NULL,
        agent_id TEXT NOT NULL,
        tool_name TEXT NOT NULL,
        category TEXT NOT NULL,
        project_id TEXT NOT NULL,
        scope_key TEXT NOT NULL,
        resource_key TEXT NOT NULL DEFAULT '',
        reason TEXT NOT NULL DEFAULT 'never_allow',
        created_at INTEGER NOT NULL,
        revoked_at INTEGER,
        FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE
      );
      CREATE INDEX IF NOT EXISTS idx_permission_denials_scope
        ON permission_denials (user_id, agent_id, tool_name, category, project_id, scope_key);
      CREATE INDEX IF NOT EXISTS idx_permission_denials_user
        ON permission_denials (user_id, revoked_at);

      CREATE TABLE IF NOT EXISTS permission_preferences (
        user_id INTEGER NOT NULL,
        agent_id TEXT NOT NULL,
        tool_name TEXT NOT NULL,
        category TEXT NOT NULL,
        project_id TEXT NOT NULL,
        scope_key TEXT NOT NULL,
        resource_key TEXT NOT NULL DEFAULT '',
        choice TEXT NOT NULL,
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL,
        revoked_at INTEGER,
        PRIMARY KEY (user_id, agent_id, tool_name, category, project_id, scope_key, resource_key),
        FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE
      );
      CREATE INDEX IF NOT EXISTS idx_permission_preferences_user
        ON permission_preferences (user_id, revoked_at);

      CREATE TABLE IF NOT EXISTS agent_activity (
        id TEXT PRIMARY KEY,
        sequence INTEGER NOT NULL UNIQUE,
        user_id INTEGER NOT NULL,
        conversation_id INTEGER,
        agent_id TEXT NOT NULL,
        agent_name TEXT NOT NULL,
        tool_name TEXT NOT NULL,
        action TEXT NOT NULL,
        resource_key TEXT NOT NULL DEFAULT '',
        resource_label TEXT NOT NULL DEFAULT '',
        permission_used TEXT NOT NULL DEFAULT '',
        status TEXT NOT NULL,
        result TEXT NOT NULL DEFAULT '',
        error TEXT NOT NULL DEFAULT '',
        category TEXT,
        risk TEXT,
        request_id TEXT,
        grant_id TEXT,
        reversible INTEGER NOT NULL DEFAULT 0,
        external INTEGER NOT NULL DEFAULT 0,
        created_at INTEGER NOT NULL,
        metadata TEXT NOT NULL DEFAULT '{}',
        previous_hash TEXT NOT NULL DEFAULT '',
        hash TEXT NOT NULL,
        FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE
      );
      CREATE INDEX IF NOT EXISTS idx_agent_activity_user_created
        ON agent_activity (user_id, created_at DESC);
      CREATE INDEX IF NOT EXISTS idx_agent_activity_conversation
        ON agent_activity (user_id, conversation_id, sequence DESC);
      CREATE INDEX IF NOT EXISTS idx_agent_activity_agent
        ON agent_activity (user_id, agent_id, sequence DESC);
      CREATE INDEX IF NOT EXISTS idx_agent_activity_request
        ON agent_activity (request_id);

      CREATE TABLE IF NOT EXISTS trash_items (
        id TEXT PRIMARY KEY,
        user_id INTEGER NOT NULL,
        conversation_id INTEGER,
        agent_id TEXT NOT NULL,
        tool_name TEXT NOT NULL,
        original_path TEXT NOT NULL,
        stored_path TEXT NOT NULL,
        kind TEXT NOT NULL,
        name TEXT NOT NULL,
        size INTEGER NOT NULL DEFAULT 0,
        mime_type TEXT NOT NULL DEFAULT '',
        metadata TEXT NOT NULL DEFAULT '{}',
        deleted_at INTEGER NOT NULL,
        expires_at INTEGER NOT NULL,
        restored_at INTEGER,
        purged_at INTEGER,
        status TEXT NOT NULL DEFAULT 'trashed',
        failure_reason TEXT,
        FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE
      );
      CREATE INDEX IF NOT EXISTS idx_trash_items_user_status
        ON trash_items (user_id, status, deleted_at DESC);
      CREATE INDEX IF NOT EXISTS idx_trash_items_expiry
        ON trash_items (status, expires_at);

      CREATE TABLE IF NOT EXISTS active_operations (
        id TEXT PRIMARY KEY,
        user_id INTEGER NOT NULL,
        conversation_id INTEGER,
        agent_id TEXT NOT NULL,
        agent_name TEXT NOT NULL,
        tool_name TEXT NOT NULL,
        status TEXT NOT NULL,
        cancellable INTEGER NOT NULL DEFAULT 0,
        external INTEGER NOT NULL DEFAULT 0,
        started_at INTEGER NOT NULL,
        finished_at INTEGER,
        detail TEXT NOT NULL DEFAULT '',
        FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE
      );
      CREATE INDEX IF NOT EXISTS idx_active_operations_user
        ON active_operations (user_id, status, started_at DESC);
    `);

    currentDbVersion = 14;
  }

  // Agent Action Cards v15: typed, idempotent action drafts with explicit
  // approval state and real execution results. Sensitive execution still goes
  // through the existing permission executor and activity journal.
  if (currentDbVersion === 14) {
    await db.execAsync(`
      CREATE TABLE IF NOT EXISTS agent_actions (
        id TEXT PRIMARY KEY,
        user_id INTEGER NOT NULL,
        conversation_id INTEGER,
        agent_id TEXT NOT NULL,
        agent_name TEXT NOT NULL,
        kind TEXT NOT NULL,
        tool_name TEXT NOT NULL,
        status TEXT NOT NULL,
        title TEXT NOT NULL,
        target TEXT NOT NULL DEFAULT '',
        payload TEXT NOT NULL DEFAULT '{}',
        tool_args TEXT NOT NULL DEFAULT '{}',
        fingerprint TEXT NOT NULL,
        permission_request_id TEXT,
        risk TEXT NOT NULL DEFAULT 'medium',
        category TEXT NOT NULL DEFAULT 'background_automation',
        approval_fingerprint TEXT,
        approved_at INTEGER,
        result TEXT,
        error TEXT,
        trace TEXT,
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL,
        FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE
      );
      CREATE INDEX IF NOT EXISTS idx_agent_actions_user_updated
        ON agent_actions (user_id, updated_at DESC);
      CREATE INDEX IF NOT EXISTS idx_agent_actions_conversation
        ON agent_actions (user_id, conversation_id, updated_at DESC);
      CREATE INDEX IF NOT EXISTS idx_agent_actions_status
        ON agent_actions (user_id, status);
    `);

    currentDbVersion = 15;
  }

  // Autonomous Agent v16: durable orchestration state. The existing task list,
  // workflows, skills and subagent definitions are preserved; these tables add
  // recoverable turn/subagent state, scoped memory, versioned skill manifests,
  // explicit delegation grants and persistent background triggers.
  if (currentDbVersion === 15) {
    await db.execAsync(`
      CREATE TABLE IF NOT EXISTS agent_tasks (
        id TEXT PRIMARY KEY,
        user_id INTEGER NOT NULL,
        conversation_id INTEGER,
        project_id TEXT NOT NULL DEFAULT 'orbit-workspace',
        parent_task_id TEXT,
        subagent_id TEXT,
        kind TEXT NOT NULL DEFAULT 'turn',
        title TEXT NOT NULL DEFAULT '',
        status TEXT NOT NULL DEFAULT 'queued',
        phase TEXT NOT NULL DEFAULT 'system',
        input_json TEXT NOT NULL DEFAULT '{}',
        result_json TEXT,
        verification_json TEXT,
        error TEXT,
        attempts INTEGER NOT NULL DEFAULT 0,
        max_attempts INTEGER NOT NULL DEFAULT 2,
        priority INTEGER NOT NULL DEFAULT 0,
        idempotency_key TEXT,
        lease_owner TEXT,
        lease_until INTEGER,
        budget_json TEXT NOT NULL DEFAULT '{}',
        grants_json TEXT NOT NULL DEFAULT '[]',
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL,
        started_at INTEGER,
        finished_at INTEGER,
        next_run_at INTEGER,
        FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE,
        FOREIGN KEY (conversation_id) REFERENCES conversations (id) ON DELETE SET NULL,
        FOREIGN KEY (parent_task_id) REFERENCES agent_tasks (id) ON DELETE CASCADE
      );
      CREATE INDEX IF NOT EXISTS idx_agent_tasks_user_status
        ON agent_tasks (user_id, status, created_at DESC);
      CREATE INDEX IF NOT EXISTS idx_agent_tasks_conversation
        ON agent_tasks (user_id, conversation_id, created_at DESC);
      CREATE INDEX IF NOT EXISTS idx_agent_tasks_parent
        ON agent_tasks (parent_task_id);
      CREATE INDEX IF NOT EXISTS idx_agent_tasks_lease
        ON agent_tasks (status, lease_until);
      CREATE INDEX IF NOT EXISTS idx_agent_tasks_idempotency
        ON agent_tasks (user_id, idempotency_key);

      CREATE TABLE IF NOT EXISTS agent_task_events (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        task_id TEXT NOT NULL,
        sequence INTEGER NOT NULL UNIQUE,
        user_id INTEGER NOT NULL,
        type TEXT NOT NULL,
        payload TEXT NOT NULL DEFAULT '{}',
        created_at INTEGER NOT NULL,
        previous_hash TEXT NOT NULL DEFAULT '',
        hash TEXT NOT NULL,
        FOREIGN KEY (task_id) REFERENCES agent_tasks (id) ON DELETE CASCADE,
        FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE
      );
      CREATE INDEX IF NOT EXISTS idx_agent_task_events_task
        ON agent_task_events (task_id, sequence);
      CREATE INDEX IF NOT EXISTS idx_agent_task_events_user
        ON agent_task_events (user_id, created_at DESC);

      CREATE TABLE IF NOT EXISTS agent_task_attempts (
        id TEXT PRIMARY KEY,
        task_id TEXT NOT NULL,
        attempt INTEGER NOT NULL,
        tool_name TEXT NOT NULL,
        status TEXT NOT NULL,
        started_at INTEGER NOT NULL,
        finished_at INTEGER,
        duration_ms INTEGER NOT NULL DEFAULT 0,
        error_code TEXT,
        error TEXT,
        verification TEXT,
        metadata TEXT NOT NULL DEFAULT '{}',
        FOREIGN KEY (task_id) REFERENCES agent_tasks (id) ON DELETE CASCADE
      );
      CREATE INDEX IF NOT EXISTS idx_agent_task_attempts_task
        ON agent_task_attempts (task_id, attempt, started_at);

      CREATE TABLE IF NOT EXISTS agent_task_schedules (
        id TEXT PRIMARY KEY,
        user_id INTEGER NOT NULL,
        owner_type TEXT NOT NULL,
        owner_id TEXT NOT NULL,
        task_id TEXT,
        title TEXT NOT NULL DEFAULT '',
        input_json TEXT NOT NULL DEFAULT '{}',
        enabled INTEGER NOT NULL DEFAULT 1,
        interval_ms INTEGER,
        next_run_at INTEGER NOT NULL,
        last_run_at INTEGER,
        lease_owner TEXT,
        lease_until INTEGER,
        idempotency_key TEXT NOT NULL,
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL,
        FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE,
        FOREIGN KEY (task_id) REFERENCES agent_tasks (id) ON DELETE CASCADE
      );
      CREATE INDEX IF NOT EXISTS idx_agent_task_schedules_due
        ON agent_task_schedules (enabled, next_run_at, lease_until);
      CREATE INDEX IF NOT EXISTS idx_agent_task_schedules_owner
        ON agent_task_schedules (user_id, owner_type, owner_id);

      CREATE TABLE IF NOT EXISTS agent_memory (
        id TEXT PRIMARY KEY,
        user_id INTEGER NOT NULL,
        agent_id TEXT NOT NULL DEFAULT 'master',
        project_key TEXT NOT NULL DEFAULT '',
        project_id TEXT,
        scope TEXT NOT NULL DEFAULT 'agent',
        key TEXT NOT NULL,
        value TEXT NOT NULL,
        source TEXT NOT NULL DEFAULT 'agent',
        confidence REAL NOT NULL DEFAULT 1,
        version INTEGER NOT NULL DEFAULT 1,
        expires_at INTEGER,
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL,
        FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE,
        UNIQUE (user_id, agent_id, project_key, scope, key)
      );
      CREATE INDEX IF NOT EXISTS idx_agent_memory_scope
        ON agent_memory (user_id, agent_id, project_key, scope, updated_at DESC);
      CREATE INDEX IF NOT EXISTS idx_agent_memory_expiry
        ON agent_memory (expires_at);

      CREATE TABLE IF NOT EXISTS skill_versions (
        skill_id TEXT NOT NULL,
        version TEXT NOT NULL,
        manifest TEXT NOT NULL,
        manifest_hash TEXT NOT NULL,
        source TEXT NOT NULL DEFAULT 'builtin',
        created_at INTEGER NOT NULL,
        PRIMARY KEY (skill_id, version),
        FOREIGN KEY (skill_id) REFERENCES skills (id) ON DELETE CASCADE
      );
      CREATE INDEX IF NOT EXISTS idx_skill_versions_skill
        ON skill_versions (skill_id, created_at DESC);

      CREATE TABLE IF NOT EXISTS subagent_grants (
        id TEXT PRIMARY KEY,
        user_id INTEGER NOT NULL,
        parent_task_id TEXT NOT NULL,
        subagent_id TEXT NOT NULL,
        tool_name TEXT NOT NULL,
        category TEXT NOT NULL DEFAULT '',
        resource_key TEXT NOT NULL DEFAULT '',
        status TEXT NOT NULL DEFAULT 'active',
        expires_at INTEGER,
        created_at INTEGER NOT NULL,
        revoked_at INTEGER,
        FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE,
        FOREIGN KEY (parent_task_id) REFERENCES agent_tasks (id) ON DELETE CASCADE
      );
      CREATE INDEX IF NOT EXISTS idx_subagent_grants_task
        ON subagent_grants (parent_task_id, status);
      CREATE INDEX IF NOT EXISTS idx_subagent_grants_tool
        ON subagent_grants (user_id, subagent_id, tool_name, status);
    `);

    // Existing workflow history stays readable; each run can now point at its
    // durable orchestration task and the schedule that triggered it.
    const runColumns = await db.getAllAsync<{ name: string }>('PRAGMA table_info(workflow_runs)');
    if (!runColumns.some((column) => column.name === 'agent_task_id')) {
      await db.execAsync('ALTER TABLE workflow_runs ADD COLUMN agent_task_id TEXT');
    }
    if (!runColumns.some((column) => column.name === 'schedule_id')) {
      await db.execAsync('ALTER TABLE workflow_runs ADD COLUMN schedule_id TEXT');
    }
    await db.execAsync(`
      CREATE INDEX IF NOT EXISTS idx_workflow_runs_agent_task
        ON workflow_runs (agent_task_id);
      CREATE INDEX IF NOT EXISTS idx_workflow_runs_schedule
        ON workflow_runs (schedule_id);
    `);

    currentDbVersion = 16;
  }

  // Hybrid Autonomous Agent v17: additive hybrid state, trace linkage and
  // approval/audit/evaluation ledgers. Every v16 table and row is preserved.
  if (currentDbVersion === 16) {
    const taskColumns = await db.getAllAsync<{ name: string }>(
      'PRAGMA table_info(agent_tasks)'
    );
    const eventColumns = await db.getAllAsync<{ name: string }>(
      'PRAGMA table_info(agent_task_events)'
    );
    const attemptColumns = await db.getAllAsync<{ name: string }>(
      'PRAGMA table_info(agent_task_attempts)'
    );
    const scheduleColumns = await db.getAllAsync<{ name: string }>(
      'PRAGMA table_info(agent_task_schedules)'
    );

    await db.execAsync(`
      CREATE TABLE IF NOT EXISTS agent_task_approvals (
        id TEXT PRIMARY KEY,
        task_id TEXT NOT NULL,
        step_id TEXT NOT NULL,
        user_id INTEGER NOT NULL,
        permission_request_id TEXT,
        binding TEXT NOT NULL,
        state TEXT NOT NULL,
        operation_fingerprint TEXT NOT NULL,
        policy_version TEXT,
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL,
        resolved_at INTEGER,
        FOREIGN KEY (task_id) REFERENCES agent_tasks (id) ON DELETE CASCADE,
        FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE
      );
      CREATE INDEX IF NOT EXISTS idx_agent_task_approvals_task
        ON agent_task_approvals (task_id);
      CREATE INDEX IF NOT EXISTS idx_agent_task_approvals_user_state
        ON agent_task_approvals (user_id, state);

      CREATE TABLE IF NOT EXISTS hybrid_audit_events (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        trace_id TEXT NOT NULL,
        task_id TEXT,
        user_id INTEGER,
        source TEXT NOT NULL,
        type TEXT NOT NULL,
        payload TEXT NOT NULL DEFAULT '{}',
        previous_hash TEXT NOT NULL DEFAULT '',
        hash TEXT NOT NULL,
        created_at INTEGER NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_hybrid_audit_trace_created
        ON hybrid_audit_events (trace_id, created_at);
      CREATE INDEX IF NOT EXISTS idx_hybrid_audit_created
        ON hybrid_audit_events (created_at);

      CREATE TABLE IF NOT EXISTS skill_evaluations (
        id TEXT PRIMARY KEY,
        skill_id TEXT NOT NULL,
        version TEXT NOT NULL,
        manifest_hash TEXT,
        user_id INTEGER,
        task_id TEXT,
        success INTEGER NOT NULL,
        score REAL NOT NULL,
        detail TEXT NOT NULL DEFAULT '{}',
        created_at INTEGER NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_skill_evaluations_skill_version
        ON skill_evaluations (skill_id, version);
      CREATE INDEX IF NOT EXISTS idx_skill_evaluations_user_created
        ON skill_evaluations (user_id, created_at DESC);
    `);

    if (!taskColumns.some((column) => column.name === 'hybrid_state')) {
      await db.execAsync('ALTER TABLE agent_tasks ADD COLUMN hybrid_state TEXT');
    }
    if (!taskColumns.some((column) => column.name === 'trace_id')) {
      await db.execAsync('ALTER TABLE agent_tasks ADD COLUMN trace_id TEXT');
    }
    if (!taskColumns.some((column) => column.name === 'plan_json')) {
      await db.execAsync(
        `ALTER TABLE agent_tasks ADD COLUMN plan_json TEXT NOT NULL DEFAULT '{}'`
      );
    }
    if (!taskColumns.some((column) => column.name === 'risk_json')) {
      await db.execAsync(
        `ALTER TABLE agent_tasks ADD COLUMN risk_json TEXT NOT NULL DEFAULT '{}'`
      );
    }

    if (!eventColumns.some((column) => column.name === 'trace_id')) {
      await db.execAsync('ALTER TABLE agent_task_events ADD COLUMN trace_id TEXT');
    }
    if (!eventColumns.some((column) => column.name === 'hybrid_state')) {
      await db.execAsync('ALTER TABLE agent_task_events ADD COLUMN hybrid_state TEXT');
    }

    if (!attemptColumns.some((column) => column.name === 'trace_id')) {
      await db.execAsync('ALTER TABLE agent_task_attempts ADD COLUMN trace_id TEXT');
    }
    if (!attemptColumns.some((column) => column.name === 'step_id')) {
      await db.execAsync('ALTER TABLE agent_task_attempts ADD COLUMN step_id TEXT');
    }

    if (!scheduleColumns.some((column) => column.name === 'trace_id')) {
      await db.execAsync('ALTER TABLE agent_task_schedules ADD COLUMN trace_id TEXT');
    }
    if (!scheduleColumns.some((column) => column.name === 'attempt')) {
      await db.execAsync(
        'ALTER TABLE agent_task_schedules ADD COLUMN attempt INTEGER NOT NULL DEFAULT 0'
      );
    }
    if (!scheduleColumns.some((column) => column.name === 'backoff_json')) {
      await db.execAsync(
        `ALTER TABLE agent_task_schedules ADD COLUMN backoff_json TEXT NOT NULL DEFAULT '{}'`
      );
    }

    // Backfill also repairs a migration that added the columns but stopped
    // before mapping legacy statuses. Unknown/NULL statuses become QUEUED.
    await db.execAsync(`
      UPDATE agent_tasks
      SET hybrid_state = CASE status
        WHEN 'queued' THEN 'QUEUED'
        WHEN 'running' THEN 'RUNNING'
        WHEN 'awaiting_approval' THEN 'WAITING_FOR_APPROVAL'
        WHEN 'awaiting_tool' THEN 'WAITING_FOR_APPROVAL'
        WHEN 'needs_review' THEN 'BLOCKED'
        WHEN 'paused' THEN 'BLOCKED'
        WHEN 'unknown' THEN 'BLOCKED'
        WHEN 'blocked' THEN 'BLOCKED'
        WHEN 'completed' THEN 'COMPLETED'
        WHEN 'failed' THEN 'FAILED'
        WHEN 'cancelled' THEN 'CANCELLED'
        ELSE 'QUEUED'
      END
      WHERE hybrid_state IS NULL OR hybrid_state = '';
    `);

    currentDbVersion = 17;
  }

  if (currentDbVersion === 17) {
    // Hermes-style staged memory writes: exact previews that can only be
    // applied after a user decision. Applied values still live in agent_memory.
    await db.execAsync(`
      CREATE TABLE IF NOT EXISTS hermes_memory_writes (
        id TEXT PRIMARY KEY,
        user_id INTEGER NOT NULL,
        agent_id TEXT NOT NULL DEFAULT 'master',
        target TEXT NOT NULL,
        action TEXT NOT NULL,
        project_key TEXT NOT NULL DEFAULT '',
        key TEXT NOT NULL,
        value TEXT NOT NULL,
        policy_version TEXT NOT NULL,
        fingerprint TEXT NOT NULL,
        source TEXT NOT NULL DEFAULT 'agent',
        confidence REAL NOT NULL DEFAULT 1,
        requested_at INTEGER NOT NULL,
        resolved_at INTEGER,
        applied_at INTEGER,
        state TEXT NOT NULL DEFAULT 'pending',
        FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE
      );
      CREATE INDEX IF NOT EXISTS idx_hermes_memory_writes_user_state
        ON hermes_memory_writes (user_id, state, requested_at DESC);
      CREATE INDEX IF NOT EXISTS idx_hermes_memory_writes_fingerprint
        ON hermes_memory_writes (fingerprint);
    `);

    currentDbVersion = 18;
  }

  if (currentDbVersion === 18) {
    // Persistent state for interactive HTML artifacts. Keys are scoped to the
    // account and artifact; deleting either parent cascades to its values.
    await db.execAsync(`
      CREATE TABLE IF NOT EXISTS artifact_kv (
        artifact_id TEXT NOT NULL,
        user_id INTEGER NOT NULL,
        key TEXT NOT NULL,
        value TEXT NOT NULL,
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL,
        PRIMARY KEY (user_id, artifact_id, key),
        FOREIGN KEY (artifact_id) REFERENCES artifacts (id) ON DELETE CASCADE,
        FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE
      );
    `);

    currentDbVersion = 19;
  }

  if (currentDbVersion === 19) {
    // Event-driven Buddy companion: compact reaction history, idempotent
    // progression rewards, achievements, unlocks and cosmetic choices.
    await db.execAsync(`
      CREATE TABLE IF NOT EXISTS buddy_reactions (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        user_id INTEGER NOT NULL,
        user_buddy_id TEXT NOT NULL,
        event_key TEXT NOT NULL,
        event_type TEXT NOT NULL,
        template_id TEXT NOT NULL,
        message TEXT NOT NULL,
        animation TEXT NOT NULL,
        mood TEXT NOT NULL,
        presentation TEXT NOT NULL,
        created_at INTEGER NOT NULL,
        UNIQUE (user_id, event_key),
        FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE,
        FOREIGN KEY (user_buddy_id) REFERENCES user_buddies (id) ON DELETE CASCADE
      );

      CREATE INDEX IF NOT EXISTS idx_buddy_reactions_user_created
        ON buddy_reactions (user_id, created_at DESC);
      CREATE INDEX IF NOT EXISTS idx_buddy_reactions_buddy
        ON buddy_reactions (user_buddy_id, created_at DESC);

      CREATE TABLE IF NOT EXISTS buddy_reward_ledger (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        user_id INTEGER NOT NULL,
        user_buddy_id TEXT NOT NULL,
        reason TEXT NOT NULL,
        source_key TEXT NOT NULL,
        xp INTEGER NOT NULL,
        bond INTEGER NOT NULL,
        created_at INTEGER NOT NULL,
        UNIQUE (user_id, user_buddy_id, source_key),
        FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE,
        FOREIGN KEY (user_buddy_id) REFERENCES user_buddies (id) ON DELETE CASCADE
      );

      CREATE INDEX IF NOT EXISTS idx_buddy_reward_ledger_user_reason
        ON buddy_reward_ledger (user_id, reason, created_at DESC);

      CREATE TABLE IF NOT EXISTS buddy_daily_counters (
        user_id INTEGER NOT NULL,
        user_buddy_id TEXT NOT NULL,
        day TEXT NOT NULL,
        action TEXT NOT NULL,
        count INTEGER NOT NULL DEFAULT 0,
        updated_at INTEGER NOT NULL,
        PRIMARY KEY (user_id, user_buddy_id, day, action),
        FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE,
        FOREIGN KEY (user_buddy_id) REFERENCES user_buddies (id) ON DELETE CASCADE
      );

      CREATE TABLE IF NOT EXISTS buddy_achievements (
        user_id INTEGER NOT NULL,
        user_buddy_id TEXT NOT NULL,
        achievement_id TEXT NOT NULL,
        unlocked_at INTEGER NOT NULL,
        PRIMARY KEY (user_id, user_buddy_id, achievement_id),
        FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE,
        FOREIGN KEY (user_buddy_id) REFERENCES user_buddies (id) ON DELETE CASCADE
      );

      CREATE TABLE IF NOT EXISTS buddy_character_unlocks (
        user_id INTEGER NOT NULL,
        species_id TEXT NOT NULL,
        unlocked_at INTEGER NOT NULL,
        reason TEXT NOT NULL,
        PRIMARY KEY (user_id, species_id),
        FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE
      );

      CREATE TABLE IF NOT EXISTS buddy_customization (
        user_id INTEGER NOT NULL,
        user_buddy_id TEXT NOT NULL,
        key TEXT NOT NULL,
        value TEXT NOT NULL,
        updated_at INTEGER NOT NULL,
        PRIMARY KEY (user_id, user_buddy_id, key),
        FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE,
        FOREIGN KEY (user_buddy_id) REFERENCES user_buddies (id) ON DELETE CASCADE
      );
    `);

    currentDbVersion = 20;
  }

  if (currentDbVersion === 20) {
    // One assistant row (and one user row) per turn. A retried save can never
    // append a second copy of the same reply.
    const messageColumns = await db.getAllAsync<{ name: string }>('PRAGMA table_info(messages)');
    const hasTurnKey = messageColumns.some((column) => column.name === 'turn_key');

    if (!hasTurnKey) {
      await db.execAsync('ALTER TABLE messages ADD COLUMN turn_key TEXT;');
    }

    await db.execAsync(`
      CREATE UNIQUE INDEX IF NOT EXISTS idx_messages_turn_key
        ON messages (user_id, conversation_id, role, turn_key)
        WHERE turn_key IS NOT NULL;
    `);

    currentDbVersion = 21;
  }

  if (currentDbVersion === 21) {
    // Channels are persistent, named conversations. `plugin_id` is a label and
    // icon source only; it does not scope the agent tool registry.
    const conversationColumns = await db.getAllAsync<{ name: string }>(
      'PRAGMA table_info(conversations)'
    );
    const hasChannelId = conversationColumns.some(
      (column) => column.name === 'channel_id'
    );

    await db.execAsync(`
      CREATE TABLE IF NOT EXISTS channels (
        id TEXT PRIMARY KEY NOT NULL,
        user_id INTEGER NOT NULL,
        name TEXT NOT NULL COLLATE NOCASE,
        plugin_id TEXT,
        position INTEGER NOT NULL DEFAULT 0,
        muted INTEGER NOT NULL DEFAULT 0,
        last_read_at INTEGER,
        archived_at INTEGER,
        created_at INTEGER NOT NULL,
        FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE
      );

      CREATE UNIQUE INDEX IF NOT EXISTS idx_channels_user_name
        ON channels (user_id, name);

      CREATE INDEX IF NOT EXISTS idx_channels_user_position
        ON channels (user_id, archived_at, position, created_at);
    `);

    if (!hasChannelId) {
      await db.execAsync(`
        ALTER TABLE conversations ADD COLUMN channel_id TEXT
          REFERENCES channels (id) ON DELETE SET NULL;
      `);
    }

    await db.execAsync(`
      CREATE INDEX IF NOT EXISTS idx_conversations_user_channel
        ON conversations (user_id, channel_id);

      CREATE UNIQUE INDEX IF NOT EXISTS idx_conversations_channel_unique
        ON conversations (channel_id)
        WHERE channel_id IS NOT NULL;
    `);

    // Read the legacy key before the transaction starts. The key is never
    // deleted here, so a failed migration cannot lose the old pin list.
    const loadLegacyPins =
      options.loadLegacyPinnedPluginIds ?? loadLegacyPinnedPluginIdsFromDevice;
    let pinnedPluginIds: readonly string[] = [];

    try {
      pinnedPluginIds = await loadLegacyPins();
    } catch (error) {
      console.warn('Could not load legacy pinned plugins; channels start empty.', error);
    }

    if (pinnedPluginIds.length > 0) {
      await migratePinnedPluginsToChannels(db, {
        pinnedPluginIds,
        now: options.now?.() ?? Date.now(),
      });
    }

    currentDbVersion = 22;
  }

  if (currentDbVersion === 22) {
    // Local-first monitoring. Findings are deduped by fingerprint; run history
    // is capped at 50 rows per user; the brief log enforces one brief per day.
    // Monitoring is fully opt-in and its data writes use runInTransaction.
    await db.execAsync(`
      CREATE TABLE IF NOT EXISTS monitor_items (
        fingerprint TEXT PRIMARY KEY NOT NULL,
        user_id INTEGER NOT NULL,
        source TEXT NOT NULL,
        kind TEXT NOT NULL,
        first_seen_at INTEGER NOT NULL,
        last_alerted_at INTEGER,
        snoozed_until INTEGER,
        resolved_at INTEGER,
        FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE
      );

      CREATE INDEX IF NOT EXISTS idx_monitor_items_user_state
        ON monitor_items (user_id, resolved_at, first_seen_at);

      CREATE TABLE IF NOT EXISTS monitor_runs (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        user_id INTEGER NOT NULL,
        started_at INTEGER NOT NULL,
        finished_at INTEGER,
        sources_json TEXT NOT NULL,
        found_count INTEGER NOT NULL DEFAULT 0,
        error TEXT,
        FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE
      );

      CREATE INDEX IF NOT EXISTS idx_monitor_runs_user_started
        ON monitor_runs (user_id, started_at DESC);

      CREATE TABLE IF NOT EXISTS brief_log (
        user_id INTEGER NOT NULL,
        local_date TEXT NOT NULL,
        message_id INTEGER NOT NULL,
        PRIMARY KEY (user_id, local_date),
        FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE
      );
    `);

    currentDbVersion = 23;
  }

  if (currentDbVersion === 23) {
    // Richer monitoring pipeline: per-user item identity, verified source
    // metadata for Pulse, per-source health, and a stored daily brief with an
    // explicitly separate AI note. Existing monitor rows are preserved.
    await db.execAsync(`
      CREATE TABLE IF NOT EXISTS monitor_items_next (
        fingerprint TEXT NOT NULL,
        user_id INTEGER NOT NULL,
        source TEXT NOT NULL,
        kind TEXT NOT NULL,
        title TEXT,
        detail TEXT,
        source_ref TEXT,
        occurred_at INTEGER,
        first_seen_at INTEGER NOT NULL,
        last_seen_at INTEGER,
        last_alerted_at INTEGER,
        snoozed_until INTEGER,
        resolved_at INTEGER,
        deep_link TEXT,
        priority INTEGER NOT NULL DEFAULT 0,
        PRIMARY KEY (user_id, fingerprint),
        FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE
      );

      INSERT OR REPLACE INTO monitor_items_next
        (fingerprint, user_id, source, kind, title, detail, source_ref,
         occurred_at, first_seen_at, last_seen_at, last_alerted_at,
         snoozed_until, resolved_at, deep_link, priority)
      SELECT fingerprint, user_id, source, kind, NULL, NULL, NULL,
             first_seen_at, first_seen_at, first_seen_at, last_alerted_at,
             snoozed_until, resolved_at, NULL, 0
      FROM monitor_items;

      DROP TABLE monitor_items;
      ALTER TABLE monitor_items_next RENAME TO monitor_items;

      CREATE INDEX IF NOT EXISTS idx_monitor_items_user_state
        ON monitor_items (user_id, resolved_at, occurred_at);

      CREATE TABLE IF NOT EXISTS monitor_source_status (
        user_id INTEGER NOT NULL,
        source TEXT NOT NULL,
        state TEXT NOT NULL,
        detail TEXT,
        checked_at INTEGER NOT NULL,
        PRIMARY KEY (user_id, source),
        FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE
      );

      CREATE TABLE IF NOT EXISTS monitor_briefs (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        user_id INTEGER NOT NULL,
        local_date TEXT NOT NULL,
        generated_at INTEGER NOT NULL,
        trigger TEXT NOT NULL,
        verified_text TEXT NOT NULL,
        ai_summary TEXT,
        items_json TEXT NOT NULL,
        source_status_json TEXT NOT NULL,
        message_id INTEGER,
        UNIQUE (user_id, local_date),
        FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE
      );

      CREATE INDEX IF NOT EXISTS idx_monitor_briefs_user_generated
        ON monitor_briefs (user_id, generated_at DESC);
    `);

    currentDbVersion = 24;
  }

  if (currentDbVersion === 24) {
    // Orbit Calendar is local-only. Timed events store UTC milliseconds plus the
    // IANA zone; all-day events store UTC midnight of the local calendar date
    // with an exclusive end, so they never shift across a timezone change.
    await db.execAsync(`
      CREATE TABLE IF NOT EXISTS calendar_events (
        id TEXT PRIMARY KEY NOT NULL,
        user_id INTEGER NOT NULL,
        title TEXT NOT NULL,
        notes TEXT,
        location TEXT,
        start_at INTEGER NOT NULL,
        end_at INTEGER NOT NULL,
        all_day INTEGER NOT NULL DEFAULT 0,
        timezone TEXT NOT NULL,
        remind_minutes INTEGER,
        notification_id TEXT,
        rrule TEXT,
        source TEXT NOT NULL DEFAULT 'orbit',
        external_uid TEXT,
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL,
        FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE
      );

      CREATE INDEX IF NOT EXISTS idx_calendar_events_user_start
        ON calendar_events (user_id, start_at);

      CREATE UNIQUE INDEX IF NOT EXISTS idx_calendar_events_external_uid
        ON calendar_events (user_id, external_uid)
        WHERE external_uid IS NOT NULL;
    `);

    // Calendar tools join the default selected toolset. Existing agent configs
    // could not have toggled them before this version, so append them once.
    await db.execAsync(`
      UPDATE agent_configs
      SET allowed_tools = (
        SELECT json_group_array(name)
        FROM (
          SELECT value AS name FROM json_each(agent_configs.allowed_tools)
          UNION SELECT 'calendar_search'
          UNION SELECT 'calendar_create'
          UNION SELECT 'calendar_update'
          UNION SELECT 'calendar_delete'
        )
      )
      WHERE tool_access_mode <> 'all'
        AND json_valid(allowed_tools)
        AND json_type(allowed_tools) = 'array';
    `);

    currentDbVersion = 25;
  }

  if (currentDbVersion === 25) {
    // Agent-authored skill decisions are durable even when the proposal row is
    // rejected and deleted. The table intentionally has no foreign key.
    await db.execAsync(`
      CREATE TABLE IF NOT EXISTS skill_lifecycle_events (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        skill_id TEXT NOT NULL,
        version TEXT NOT NULL DEFAULT '',
        event TEXT NOT NULL,
        previous_version TEXT,
        actor TEXT NOT NULL DEFAULT 'user',
        detail_json TEXT NOT NULL DEFAULT '{}',
        created_at INTEGER NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_skill_lifecycle_skill
        ON skill_lifecycle_events (skill_id, created_at DESC);
    `);

    currentDbVersion = 26;
  }

  if (currentDbVersion === 26) {
    // Channels gain an optional identity beyond their name: a picked icon and a
    // bounded, user-written purpose. Both stay nullable so existing channels
    // keep working untouched.
    const channelColumns = await db.getAllAsync<{ name: string }>(
      'PRAGMA table_info(channels)'
    );
    const hasIcon = channelColumns.some((column) => column.name === 'icon');
    const hasPurpose = channelColumns.some((column) => column.name === 'purpose');

    if (!hasIcon || !hasPurpose) {
      await runInTransaction(db, async () => {
        if (!hasIcon) {
          await db.execAsync('ALTER TABLE channels ADD COLUMN icon TEXT;');
        }

        if (!hasPurpose) {
          await db.execAsync('ALTER TABLE channels ADD COLUMN purpose TEXT;');
        }
      });
    }

    currentDbVersion = 27;
  }

  if (currentDbVersion === 27) {
    // A channel bound to a plugin may restrict its turns to that plugin's
    // tools. The flag is a plain boolean (0/1); existing channels keep the
    // non-strict behavior by default.
    const channelColumns = await db.getAllAsync<{ name: string }>(
      'PRAGMA table_info(channels)'
    );
    const hasOnlyBoundPluginTools = channelColumns.some(
      (column) => column.name === 'only_bound_plugin_tools'
    );

    if (!hasOnlyBoundPluginTools) {
      await runInTransaction(db, async () => {
        await db.execAsync(
          'ALTER TABLE channels ADD COLUMN only_bound_plugin_tools INTEGER NOT NULL DEFAULT 0;'
        );
      });
    }

    currentDbVersion = 28;
  }

  if (currentDbVersion === 28) {
    // Channels gain an owning agent (null = Master) and a stored,
    // system-computed digest row. Existing channels keep Master ownership
    // and simply have no digest row until the first refresh creates one.
    const channelColumns = await db.getAllAsync<{ name: string }>(
      'PRAGMA table_info(channels)'
    );
    const hasOwnerAgentId = channelColumns.some(
      (column) => column.name === 'owner_agent_id'
    );

    if (!hasOwnerAgentId) {
      await runInTransaction(db, async () => {
        await db.execAsync(`
          ALTER TABLE channels ADD COLUMN owner_agent_id TEXT;
          CREATE TABLE IF NOT EXISTS channel_status (
            channel_id TEXT PRIMARY KEY,
            user_id INTEGER NOT NULL,
            summary TEXT NOT NULL DEFAULT '',
            open_items INTEGER NOT NULL DEFAULT 0,
            pending_approvals INTEGER NOT NULL DEFAULT 0,
            awaiting_reply INTEGER NOT NULL DEFAULT 0,
            unread INTEGER NOT NULL DEFAULT 0,
            last_activity_at INTEGER,
            updated_at INTEGER NOT NULL,
            source TEXT NOT NULL DEFAULT 'system',
            FOREIGN KEY (channel_id) REFERENCES channels (id) ON DELETE CASCADE,
            FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE
          );
          CREATE INDEX IF NOT EXISTS idx_channel_status_user_updated
            ON channel_status (user_id, updated_at DESC);
        `);
      });
    }

    // channels_status joins the default selected toolset. Existing agent
    // configs could not have toggled it before this version, so append it once.
    const agentConfigTables = await db.getAllAsync<{ name: string }>(
      `SELECT name FROM sqlite_master
       WHERE type = 'table' AND name = 'agent_configs'`
    );

    if (agentConfigTables.length > 0) {
      await db.execAsync(`
        UPDATE agent_configs
        SET allowed_tools = (
          SELECT json_group_array(name)
          FROM (
            SELECT value AS name FROM json_each(agent_configs.allowed_tools)
            UNION SELECT 'channels_status'
          )
        )
        WHERE tool_access_mode <> 'all'
          AND json_valid(allowed_tools)
          AND json_type(allowed_tools) = 'array';
      `);
    }

    currentDbVersion = 29;
  }

  if (currentDbVersion === 29) {
    // Channel sets group channels into named, ordered buckets. A set is only a
    // grouping label: archiving or deleting it never deletes a channel,
    // conversation or message.
    const channelColumns = await db.getAllAsync<{ name: string }>(
      'PRAGMA table_info(channels)'
    );
    const hasSetId = channelColumns.some((column) => column.name === 'set_id');

    if (!hasSetId) {
      await runInTransaction(db, async () => {
        await db.execAsync(`
          CREATE TABLE IF NOT EXISTS channel_sets (
            id TEXT PRIMARY KEY,
            user_id INTEGER NOT NULL,
            name TEXT NOT NULL COLLATE NOCASE,
            icon TEXT,
            position INTEGER NOT NULL DEFAULT 0,
            created_at INTEGER NOT NULL,
            archived_at INTEGER,
            FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE
          );

          CREATE INDEX IF NOT EXISTS idx_channel_sets_user_archived_position
            ON channel_sets (user_id, archived_at, position);

          ALTER TABLE channels ADD COLUMN set_id TEXT
            REFERENCES channel_sets (id) ON DELETE SET NULL;

          CREATE INDEX IF NOT EXISTS idx_channels_user_set
            ON channels (user_id, set_id);
        `);
      });
    }

    currentDbVersion = 30;
  }

  if (currentDbVersion === 30) {
    // Installed-app connector: a user-controlled allowlist and capability map
    // for apps discovered on this device, app-specific deep-link templates and
    // an append-only record of every routed attempt. Discovery never enables
    // an app: a new row is disabled until the person turns it on.
    await db.execAsync(`
      CREATE TABLE IF NOT EXISTS app_registry (
        user_id INTEGER NOT NULL,
        package_name TEXT NOT NULL,
        app_name TEXT NOT NULL,
        category TEXT NOT NULL DEFAULT 'app',
        supported_actions TEXT NOT NULL DEFAULT '[]',
        granted_actions TEXT NOT NULL DEFAULT '[]',
        aliases TEXT NOT NULL DEFAULT '[]',
        icon_uri TEXT,
        enabled INTEGER NOT NULL DEFAULT 0,
        available INTEGER NOT NULL DEFAULT 1,
        system_app INTEGER NOT NULL DEFAULT 0,
        last_seen_at INTEGER NOT NULL,
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL,
        PRIMARY KEY (user_id, package_name),
        FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE
      );

      CREATE INDEX IF NOT EXISTS idx_app_registry_user_enabled
        ON app_registry (user_id, enabled, available);

      CREATE TABLE IF NOT EXISTS app_deep_links (
        id TEXT PRIMARY KEY,
        user_id INTEGER NOT NULL,
        package_name TEXT NOT NULL,
        action TEXT NOT NULL,
        template TEXT NOT NULL,
        enabled INTEGER NOT NULL DEFAULT 1,
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL,
        UNIQUE (user_id, package_name, action),
        FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE
      );

      CREATE INDEX IF NOT EXISTS idx_app_deep_links_user_app
        ON app_deep_links (user_id, package_name, enabled);

      CREATE TABLE IF NOT EXISTS app_action_audit (
        id TEXT PRIMARY KEY,
        user_id INTEGER NOT NULL,
        conversation_id INTEGER,
        agent_id TEXT,
        action_id TEXT,
        package_name TEXT,
        app_name TEXT,
        action TEXT NOT NULL,
        recipient TEXT,
        status TEXT NOT NULL,
        detail TEXT NOT NULL DEFAULT '',
        intent_json TEXT NOT NULL DEFAULT '{}',
        created_at INTEGER NOT NULL,
        FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE
      );

      CREATE INDEX IF NOT EXISTS idx_app_action_audit_user_created
        ON app_action_audit (user_id, created_at DESC);
      CREATE INDEX IF NOT EXISTS idx_app_action_audit_action
        ON app_action_audit (action_id);
    `);

    currentDbVersion = 31;
  }

  if (currentDbVersion === 31) {
    await runInTransaction(db, async () => {
      // Tables that used to be created lazily on first use now come from the
      // versioned schema so every install has the same shape.
      await db.execAsync(`
        CREATE TABLE IF NOT EXISTS local_saf_grants (
          id TEXT PRIMARY KEY,
          user_id INTEGER NOT NULL DEFAULT 0,
          tree_uri TEXT NOT NULL,
          display_name TEXT,
          persisted INTEGER NOT NULL DEFAULT 1,
          granted_at INTEGER NOT NULL,
          last_used_at INTEGER
        );

        CREATE INDEX IF NOT EXISTS idx_local_saf_grants_user
          ON local_saf_grants (user_id, granted_at DESC);

        CREATE TABLE IF NOT EXISTS outbound_holds (
          id TEXT PRIMARY KEY,
          user_id INTEGER NOT NULL,
          conversation_id INTEGER,
          channel TEXT NOT NULL DEFAULT 'chat',
          recipient TEXT,
          subject TEXT,
          body TEXT NOT NULL,
          status TEXT NOT NULL DEFAULT 'held',
          delay_seconds INTEGER NOT NULL DEFAULT 60,
          undo_seconds INTEGER NOT NULL DEFAULT 60,
          created_at INTEGER NOT NULL,
          deliver_at INTEGER NOT NULL,
          undo_until INTEGER NOT NULL,
          cancelled_at INTEGER,
          updated_at INTEGER NOT NULL
        );

        CREATE INDEX IF NOT EXISTS idx_outbound_holds_user_status
          ON outbound_holds (user_id, status, created_at DESC);
      `);

      // Repair rows orphaned while foreign keys were disabled on returning
      // sessions. Conversations cascade to messages/events once FK is on.
      await db.execAsync(`
        DELETE FROM conversations
        WHERE user_id NOT IN (SELECT id FROM users);

        DELETE FROM events
        WHERE user_id NOT IN (SELECT id FROM users)
           OR conversation_id NOT IN (SELECT id FROM conversations);

        DELETE FROM messages
        WHERE user_id NOT IN (SELECT id FROM users)
           OR (conversation_id IS NOT NULL
               AND conversation_id NOT IN (SELECT id FROM conversations));

        DELETE FROM sessions
        WHERE user_id NOT IN (SELECT id FROM users);
      `);

      // Keep conversation message counts in a column maintained by triggers.
      // The old list query ran a correlated COUNT(*) for every conversation.
      const conversationColumns = await db.getAllAsync<{ name: string }>(
        'PRAGMA table_info(conversations)'
      );
      const hasMessageCount = conversationColumns.some(
        (column) => column.name === 'message_count'
      );

      if (!hasMessageCount) {
        await db.execAsync(
          'ALTER TABLE conversations ADD COLUMN message_count INTEGER NOT NULL DEFAULT 0;'
        );
      }

      await db.execAsync(`
        UPDATE conversations
        SET message_count = (
          SELECT COUNT(*) FROM messages m WHERE m.conversation_id = conversations.id
        );

        CREATE INDEX IF NOT EXISTS idx_events_user_created
          ON events (user_id, created_at);

        DROP INDEX IF EXISTS idx_sessions_token_hash;

        CREATE TRIGGER IF NOT EXISTS trg_messages_count_insert
        AFTER INSERT ON messages
        BEGIN
          UPDATE conversations
          SET message_count = message_count + 1
          WHERE id = NEW.conversation_id;
        END;

        CREATE TRIGGER IF NOT EXISTS trg_messages_count_delete
        AFTER DELETE ON messages
        BEGIN
          UPDATE conversations
          SET message_count = MAX(message_count - 1, 0)
          WHERE id = OLD.conversation_id;
        END;

        CREATE TRIGGER IF NOT EXISTS trg_messages_count_move
        AFTER UPDATE OF conversation_id ON messages
        WHEN OLD.conversation_id IS NOT NEW.conversation_id
        BEGIN
          UPDATE conversations
          SET message_count = MAX(message_count - 1, 0)
          WHERE id = OLD.conversation_id;

          UPDATE conversations
          SET message_count = message_count + 1
          WHERE id = NEW.conversation_id;
        END;
      `);
    });

    currentDbVersion = 32;
  }

  if (currentDbVersion === 32) {
    // Full-text search over chat messages. An external-content FTS5 table
    // mirrors `messages.content` through triggers, so no message text is
    // duplicated on disk and deletes cascade with the owning row.
    await runInTransaction(db, async () => {
      await db.execAsync(`
        CREATE VIRTUAL TABLE IF NOT EXISTS messages_fts USING fts5(
          content,
          content='messages',
          content_rowid='id',
          tokenize='unicode61 remove_diacritics 2'
        );

        CREATE TRIGGER IF NOT EXISTS messages_fts_insert
        AFTER INSERT ON messages
        BEGIN
          INSERT INTO messages_fts (rowid, content)
          VALUES (NEW.id, NEW.content);
        END;

        CREATE TRIGGER IF NOT EXISTS messages_fts_delete
        AFTER DELETE ON messages
        BEGIN
          INSERT INTO messages_fts (messages_fts, rowid, content)
          VALUES ('delete', OLD.id, OLD.content);
        END;

        CREATE TRIGGER IF NOT EXISTS messages_fts_update
        AFTER UPDATE OF content ON messages
        BEGIN
          INSERT INTO messages_fts (messages_fts, rowid, content)
          VALUES ('delete', OLD.id, OLD.content);
          INSERT INTO messages_fts (rowid, content)
          VALUES (NEW.id, NEW.content);
        END;

        INSERT INTO messages_fts (messages_fts) VALUES ('rebuild');
      `);
    });

    currentDbVersion = 33;
  }

  if (currentDbVersion === 33) {
    // Per-account preferences live in SQLite so they stay encrypted with the
    // database and are removed by the users foreign-key cascade.
    await db.execAsync(`
      CREATE TABLE IF NOT EXISTS app_settings (
        user_id INTEGER NOT NULL,
        key TEXT NOT NULL,
        value TEXT NOT NULL,
        updated_at INTEGER NOT NULL,
        PRIMARY KEY (user_id, key),
        FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE
      );
    `);

    currentDbVersion = 34;
  }

  if (currentDbVersion !== DATABASE_VERSION) {
    throw new Error(`Database migration ended at version ${currentDbVersion}, expected ${DATABASE_VERSION}.`);
  }

  await db.execAsync(`PRAGMA user_version = ${DATABASE_VERSION}`);
}
