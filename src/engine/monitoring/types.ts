/** Local-first monitoring model. Remote reads happen only for connected, opted-in sources. */
export type MonitorSource = 'tasks' | 'agent' | 'chats' | 'calendar' | 'gmail';

export type MonitorFindingKind =
  | 'due'
  | 'overdue'
  | 'approval'
  | 'needs_input'
  | 'blocked'
  | 'failed'
  | 'unanswered'
  | 'event'
  | 'unread';

export type MonitorFinding = {
  /** Stable across scans: source + item id + kind. */
  fingerprint: string;
  source: MonitorSource;
  kind: MonitorFindingKind;
  itemId: string;
  /** Sanitizable local title. Never a message body. */
  title: string;
  /** When the user's attention became due (due date, task update, message time). */
  occurredAt: number;
  /** Short, source-safe context such as an event location or sender. */
  detail?: string;
  /** Provider identifier used for traceability (message/thread/event id). */
  sourceRef?: string;
  /** Higher wins. Computed by the scanner and persisted for stable ordering. */
  priority?: number;
  /** A failed task is actionable only when it attempted tools. */
  hasTools?: boolean;
  /** Where an Open chip should navigate. External URLs are opened in the browser. */
  deepLink?: string;
  channelId?: string | null;
  conversationId?: number | null;
};

export type QuietHours = {
  enabled: boolean;
  /** Local 24-hour HH:mm, e.g. 22:00. */
  start: string;
  /** Local 24-hour HH:mm, e.g. 07:00. */
  end: string;
};

export type MonitorThresholds = {
  /** Waiting-for-user tasks older than this many hours count as gone quiet. */
  approvalHours: number;
  /** Unanswered Orbit questions older than this many hours count as gone quiet. */
  questionHours: number;
};

export type MonitorSettings = {
  /** Off by default; nothing is read or scheduled until the user opts in. */
  enabled: boolean;
  intervalHours: 2 | 4 | 6 | 12;
  /** Local HH:mm used for the daily notification and brief log. */
  briefTime: string;
  quietHours: QuietHours;
  dailyAlertCap: number;
  thresholds: MonitorThresholds;
  sources: Record<MonitorSource, boolean>;
  aiBrief: boolean;
  /** Opt-in AI rewrite of channel digest lines. Off by default. */
  aiChannelDigests: boolean;
  /** Epoch millis; scans and notifications are paused until then. */
  pausedUntil: number | null;
};

export const DEFAULT_MONITOR_SETTINGS: MonitorSettings = {
  enabled: false,
  intervalHours: 4,
  briefTime: '08:00',
  quietHours: { enabled: true, start: '22:00', end: '07:00' },
  dailyAlertCap: 5,
  thresholds: { approvalHours: 6, questionHours: 24 },
  // External sources stay off until the user explicitly turns them on.
  sources: {
    tasks: true,
    agent: true,
    chats: true,
    calendar: false,
    gmail: false,
  },
  aiBrief: false,
  aiChannelDigests: false,
  pausedUntil: null,
};

export type MonitorItemState = {
  firstSeenAt: number | null;
  lastAlertedAt: number | null;
  snoozedUntil: number | null;
  resolvedAt: number | null;
};

/** Persisted monitoring item with the verified source metadata used by Pulse. */
export type MonitorItemRow = {
  fingerprint: string;
  userId: number;
  source: MonitorSource;
  kind: MonitorFindingKind;
  title: string | null;
  detail: string | null;
  sourceRef: string | null;
  occurredAt: number | null;
  firstSeenAt: number;
  lastSeenAt: number | null;
  lastAlertedAt: number | null;
  snoozedUntil: number | null;
  resolvedAt: number | null;
  deepLink: string | null;
  priority: number;
};

export type MonitorSourceState = 'ready' | 'disconnected' | 'error' | 'unavailable';

export type MonitorSourceStatus = {
  source: MonitorSource;
  state: MonitorSourceState;
  /** Sanitized, user-facing explanation. Never contains provider payloads. */
  detail: string | null;
  checkedAt: number;
};

export type MonitorRun = {
  id?: number;
  userId: number;
  startedAt: number;
  finishedAt: number | null;
  sourcesJson: string;
  foundCount: number;
  error: string | null;
};

export type BriefLogEntry = {
  userId: number;
  localDate: string;
  messageId: number;
};

export type BriefGroup =
  | 'action_required'
  | 'today'
  | 'gone_quiet'
  | 'inbox'
  | 'watching';

export type BriefItem = {
  group: BriefGroup;
  fingerprint: string;
  title: string;
  source: MonitorFinding['source'];
  occurredAt: number;
  detail?: string;
  sourceRef?: string;
  deepLink?: string;
};

export type BriefTrigger = 'scheduled' | 'manual';

/** One stored daily brief. History is kept per user and capped by the store. */
export type StoredBrief = {
  id: number;
  userId: number;
  localDate: string;
  generatedAt: number;
  trigger: BriefTrigger;
  /** Deterministic, source-backed text. Safe to treat as verified. */
  verifiedText: string;
  /** Optional model-written note. Never treated as verified. */
  aiSummary: string | null;
  items: BriefItem[];
  sourceStatuses: MonitorSourceStatus[];
  messageId: number | null;
};
