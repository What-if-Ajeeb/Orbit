import { BackupError } from '@/platform/backup/backup-errors';

export const BACKUP_PAYLOAD_FORMAT = 'orbit-backup';
export const BACKUP_PAYLOAD_VERSION = 1;

export const BACKUP_LIMITS = {
  conversations: 5_000,
  messages: 100_000,
  tasks: 20_000,
  memories: 20_000,
  calendarEvents: 20_000,
} as const;

export type BackupConversation = {
  id: number;
  title: string;
  agentId: string | null;
  createdAt: number;
  updatedAt: number;
};

export type BackupMessage = {
  conversationId: number | null;
  role: 'user' | 'assistant';
  content: string;
  meta: string | null;
  createdAt: number;
  turnKey: string | null;
};

export type BackupTask = {
  title: string;
  notes: string | null;
  dueAt: number | null;
  remindAt: number | null;
  priority: string;
  status: string;
  createdAt: number;
  updatedAt: number;
  completedAt: number | null;
};

export type BackupMemory = {
  id: string;
  agentId: string;
  projectKey: string;
  projectId: string | null;
  scope: string;
  key: string;
  value: string;
  source: string;
  confidence: number;
  version: number;
  expiresAt: number | null;
  createdAt: number;
  updatedAt: number;
};

export type BackupCalendarEvent = {
  id: string;
  title: string;
  notes: string | null;
  location: string | null;
  startAt: number;
  endAt: number;
  allDay: boolean;
  timezone: string;
  remindMinutes: number | null;
  rrule: string | null;
  source: string;
  externalUid: string | null;
  createdAt: number;
  updatedAt: number;
};

export type BackupPayload = {
  format: typeof BACKUP_PAYLOAD_FORMAT;
  version: typeof BACKUP_PAYLOAD_VERSION;
  exportedAt: number;
  data: {
    conversations: BackupConversation[];
    messages: BackupMessage[];
    tasks: BackupTask[];
    memories: BackupMemory[];
    calendarEvents: BackupCalendarEvent[];
  };
};

export type BackupSummary = {
  exportedAt: number;
  conversations: number;
  messages: number;
  tasks: number;
  memories: number;
  calendarEvents: number;
};

export function summarizeBackupPayload(payload: BackupPayload): BackupSummary {
  return {
    exportedAt: payload.exportedAt,
    conversations: payload.data.conversations.length,
    messages: payload.data.messages.length,
    tasks: payload.data.tasks.length,
    memories: payload.data.memories.length,
    calendarEvents: payload.data.calendarEvents.length,
  };
}

function invalid(message: string): never {
  throw new BackupError('invalid-payload', message);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function requireString(value: unknown, field: string, maxLength = 2_000_000): string {
  if (typeof value !== 'string' || value.length > maxLength) {
    invalid(`Backup field "${field}" is invalid.`);
  }
  return value;
}

function optionalString(
  value: unknown,
  field: string,
  maxLength = 2_000_000
): string | null {
  if (value === null || value === undefined) {
    return null;
  }
  return requireString(value, field, maxLength);
}

function requireInteger(value: unknown, field: string): number {
  if (typeof value !== 'number' || !Number.isSafeInteger(value)) {
    invalid(`Backup field "${field}" is invalid.`);
  }
  return value;
}

function optionalInteger(value: unknown, field: string): number | null {
  if (value === null || value === undefined) {
    return null;
  }
  return requireInteger(value, field);
}

function requireNumber(value: unknown, field: string): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    invalid(`Backup field "${field}" is invalid.`);
  }
  return value;
}

function validateConversation(value: unknown): BackupConversation {
  if (!isRecord(value)) invalid('Backup conversation is invalid.');
  return {
    id: requireInteger(value.id, 'conversations.id'),
    title: requireString(value.title, 'conversations.title', 500),
    agentId: optionalString(value.agentId, 'conversations.agentId', 200),
    createdAt: requireInteger(value.createdAt, 'conversations.createdAt'),
    updatedAt: requireInteger(value.updatedAt, 'conversations.updatedAt'),
  };
}

function validateMessage(value: unknown): BackupMessage {
  if (!isRecord(value)) invalid('Backup message is invalid.');
  const role = value.role;

  if (role !== 'user' && role !== 'assistant') {
    invalid('Backup message role is invalid.');
  }

  return {
    conversationId: optionalInteger(value.conversationId, 'messages.conversationId'),
    role,
    content: requireString(value.content, 'messages.content'),
    meta: optionalString(value.meta, 'messages.meta'),
    createdAt: requireInteger(value.createdAt, 'messages.createdAt'),
    turnKey: optionalString(value.turnKey, 'messages.turnKey', 200),
  };
}

function validateTask(value: unknown): BackupTask {
  if (!isRecord(value)) invalid('Backup task is invalid.');
  return {
    title: requireString(value.title, 'tasks.title', 1_000),
    notes: optionalString(value.notes, 'tasks.notes', 100_000),
    dueAt: optionalInteger(value.dueAt, 'tasks.dueAt'),
    remindAt: optionalInteger(value.remindAt, 'tasks.remindAt'),
    priority: requireString(value.priority, 'tasks.priority', 40),
    status: requireString(value.status, 'tasks.status', 40),
    createdAt: requireInteger(value.createdAt, 'tasks.createdAt'),
    updatedAt: requireInteger(value.updatedAt, 'tasks.updatedAt'),
    completedAt: optionalInteger(value.completedAt, 'tasks.completedAt'),
  };
}

function validateMemory(value: unknown): BackupMemory {
  if (!isRecord(value)) invalid('Backup memory is invalid.');
  return {
    id: requireString(value.id, 'memories.id', 200),
    agentId: requireString(value.agentId, 'memories.agentId', 200),
    projectKey: requireString(value.projectKey, 'memories.projectKey', 500),
    projectId: optionalString(value.projectId, 'memories.projectId', 200),
    scope: requireString(value.scope, 'memories.scope', 80),
    key: requireString(value.key, 'memories.key', 500),
    value: requireString(value.value, 'memories.value'),
    source: requireString(value.source, 'memories.source', 80),
    confidence: requireNumber(value.confidence, 'memories.confidence'),
    version: requireInteger(value.version, 'memories.version'),
    expiresAt: optionalInteger(value.expiresAt, 'memories.expiresAt'),
    createdAt: requireInteger(value.createdAt, 'memories.createdAt'),
    updatedAt: requireInteger(value.updatedAt, 'memories.updatedAt'),
  };
}

function validateCalendarEvent(value: unknown): BackupCalendarEvent {
  if (!isRecord(value)) invalid('Backup calendar event is invalid.');
  return {
    id: requireString(value.id, 'calendarEvents.id', 200),
    title: requireString(value.title, 'calendarEvents.title', 1_000),
    notes: optionalString(value.notes, 'calendarEvents.notes', 100_000),
    location: optionalString(value.location, 'calendarEvents.location', 1_000),
    startAt: requireInteger(value.startAt, 'calendarEvents.startAt'),
    endAt: requireInteger(value.endAt, 'calendarEvents.endAt'),
    allDay: value.allDay === true,
    timezone: requireString(value.timezone, 'calendarEvents.timezone', 100),
    remindMinutes: optionalInteger(value.remindMinutes, 'calendarEvents.remindMinutes'),
    rrule: optionalString(value.rrule, 'calendarEvents.rrule', 2_000),
    source: requireString(value.source, 'calendarEvents.source', 80),
    externalUid: optionalString(value.externalUid, 'calendarEvents.externalUid', 500),
    createdAt: requireInteger(value.createdAt, 'calendarEvents.createdAt'),
    updatedAt: requireInteger(value.updatedAt, 'calendarEvents.updatedAt'),
  };
}

function validateArray<T>(
  value: unknown,
  field: keyof typeof BACKUP_LIMITS,
  validate: (item: unknown) => T
): T[] {
  if (!Array.isArray(value)) {
    invalid(`Backup "${field}" data is invalid.`);
  }

  if (value.length > BACKUP_LIMITS[field]) {
    invalid(`Backup contains too many ${field}.`);
  }

  return value.map(validate);
}

/** Strictly validates decrypted JSON before any database mutation. */
export function validateBackupPayload(value: unknown): BackupPayload {
  if (!isRecord(value) || value.format !== BACKUP_PAYLOAD_FORMAT) {
    invalid('Decrypted data is not an Orbit backup payload.');
  }

  if (value.version !== BACKUP_PAYLOAD_VERSION) {
    invalid('This backup payload version is not supported.');
  }

  if (!isRecord(value.data)) {
    invalid('Backup data is missing.');
  }

  return {
    format: BACKUP_PAYLOAD_FORMAT,
    version: BACKUP_PAYLOAD_VERSION,
    exportedAt: requireInteger(value.exportedAt, 'exportedAt'),
    data: {
      conversations: validateArray(
        value.data.conversations,
        'conversations',
        validateConversation
      ),
      messages: validateArray(value.data.messages, 'messages', validateMessage),
      tasks: validateArray(value.data.tasks, 'tasks', validateTask),
      memories: validateArray(value.data.memories, 'memories', validateMemory),
      calendarEvents: validateArray(
        value.data.calendarEvents,
        'calendarEvents',
        validateCalendarEvent
      ),
    },
  };
}
