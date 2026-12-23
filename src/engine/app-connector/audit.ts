import type { SQLiteDatabase } from 'expo-sqlite';

import type { AppActionKind, AppAuditEntry, AppAuditStatus } from './types';

type AuditRow = {
  id: string;
  user_id: number;
  conversation_id: number | null;
  agent_id: string | null;
  action_id: string | null;
  package_name: string | null;
  app_name: string | null;
  action: string;
  recipient: string | null;
  status: string;
  detail: string;
  intent_json: string;
  created_at: number;
};

function newAuditId(): string {
  const random =
    typeof globalThis.crypto !== 'undefined' && typeof globalThis.crypto.randomUUID === 'function'
      ? globalThis.crypto.randomUUID().slice(0, 8)
      : Math.random().toString(36).slice(2, 10);

  return `app_audit_${Date.now().toString(36)}_${random}`;
}

function isAuditStatus(value: string): value is AppAuditStatus {
  return (
    value === 'proposed' ||
    value === 'approved' ||
    value === 'executed' ||
    value === 'failed' ||
    value === 'denied' ||
    value === 'dry_run' ||
    value === 'blocked'
  );
}

function toEntry(row: AuditRow): AppAuditEntry {
  return {
    id: row.id,
    userId: row.user_id,
    conversationId: row.conversation_id,
    agentId: row.agent_id,
    actionId: row.action_id,
    packageName: row.package_name,
    appName: row.app_name,
    action: row.action as AppActionKind,
    recipient: row.recipient,
    status: isAuditStatus(row.status) ? row.status : 'failed',
    detail: row.detail,
    intentJson: row.intent_json,
    createdAt: row.created_at,
  };
}

export type AppAuditInput = {
  userId: number;
  conversationId?: number | null;
  agentId?: string | null;
  actionId?: string | null;
  packageName?: string | null;
  appName?: string | null;
  action: AppActionKind;
  recipient?: string | null;
  status: AppAuditStatus;
  detail?: string;
  intentJson?: string;
  now?: number;
};

/** Appends one routing attempt. The audit never stores full message bodies. */
export async function recordAppAudit(db: SQLiteDatabase, input: AppAuditInput): Promise<string> {
  const id = newAuditId();

  await db.runAsync(
    `INSERT INTO app_action_audit
      (id, user_id, conversation_id, agent_id, action_id, package_name, app_name,
       action, recipient, status, detail, intent_json, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    id,
    input.userId,
    input.conversationId ?? null,
    input.agentId ?? null,
    input.actionId ?? null,
    input.packageName ?? null,
    input.appName ?? null,
    input.action,
    input.recipient ?? null,
    input.status,
    (input.detail ?? '').slice(0, 2_000),
    (input.intentJson ?? '{}').slice(0, 8_000),
    input.now ?? Date.now()
  );

  return id;
}

export async function updateAppAudit(
  db: SQLiteDatabase,
  id: string,
  status: AppAuditStatus,
  detail?: string
): Promise<void> {
  await db.runAsync(
    'UPDATE app_action_audit SET status = ?, detail = COALESCE(?, detail) WHERE id = ?',
    status,
    detail?.slice(0, 2_000) ?? null,
    id
  );
}

export async function listRecentAppAudit(
  db: SQLiteDatabase,
  userId: number,
  limit = 20
): Promise<AppAuditEntry[]> {
  const rows = await db.getAllAsync<AuditRow>(
    'SELECT * FROM app_action_audit WHERE user_id = ? ORDER BY created_at DESC LIMIT ?',
    userId,
    Math.max(1, Math.min(limit, 100))
  );

  return rows.map(toEntry);
}
