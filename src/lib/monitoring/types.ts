/** Local-only, read-only monitoring model. No network and no agent tools. */
export type MonitorSource = 'tasks' | 'agent' | 'chats';

export type MonitorFindingKind =
  | 'due'
  | 'overdue'
  | 'approval'
  | 'needs_input'
  | 'blocked'
  | 'failed'
  | 'unanswered';

export type MonitorFinding = {
  /** Stable across scans: source + item id + kind. */
  fingerprint: string;
  source: MonitorSource;
  kind: MonitorFindingKind;
  itemId: string;
  /** Sanitizable local title. Never a message body. */
  title: string;
  /** When the user's attention became due (due date, task update, last message). */
  occurredAt: number;
  /** A failed task is actionable only when it attempted tools. */
  hasTools?: boolean;
  /** Where an Open chip should navigate. */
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
  sources: { tasks: true, agent: true, chats: true },
  aiBrief: false,
  pausedUntil: null,
};

export type MonitorItemState = {
  firstSeenAt: number | null;
  lastAlertedAt: number | null;
  snoozedUntil: number | null;
  resolvedAt: number | null;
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
