export type GoogleConnectionId = 'gmail' | 'google_calendar' | 'google_drive';
export type SlackConnectionId = 'slack';
export type ConnectionId = GoogleConnectionId | SlackConnectionId;
export type ConnectionProvider = 'google' | 'slack';

/**
 * Lifecycle states rendered by connection screens. `refreshing`,
 * `reauthorization_required` and `disconnecting` are transient and never
 * inferred from saved configuration alone.
 */
export type ConnectionStatus =
  | 'not_configured'
  | 'disconnected'
  | 'connecting'
  | 'connected'
  | 'refreshing'
  | 'expired'
  | 'reauthorization_required'
  | 'error'
  | 'rate_limited'
  | 'offline'
  | 'disconnecting';

export type ConnectionState = {
  id: ConnectionId;
  provider: ConnectionProvider;
  label: string;
  description: string;
  status: ConnectionStatus;
  configured: boolean;
  /** Human-readable account identity when the provider returns one. */
  email: string | null;
  /** Provider workspace/team identifier when available (Slack). */
  accountId: string | null;
  /** Scopes the provider confirmed, never the requested superset. */
  scopes: string[];
  /** Scopes declared by the app for this connection. */
  requiredScopes: string[];
  expiresAt: number | null;
  lastCheckedAt: number | null;
  /** Sanitized, bounded detail safe to render in the UI. */
  detail: string | null;
  /** True when a stored token exists but has not been verified this session. */
  unverified: boolean;
};

export type ConnectionErrorKind =
  | 'cancelled'
  | 'not_configured'
  | 'expired'
  | 'unauthorized'
  | 'forbidden'
  | 'api'
  | 'network'
  | 'rate_limited'
  | 'reauthorization_required'
  | 'storage';

export class ConnectionError extends Error {
  kind: ConnectionErrorKind;
  provider: ConnectionId | null;

  constructor(
    kind: ConnectionErrorKind,
    message: string,
    provider: ConnectionId | null = null
  ) {
    super(message);
    this.name = 'ConnectionError';
    this.kind = kind;
    this.provider = provider;
  }
}

export const GOOGLE_CONNECTION_IDS: GoogleConnectionId[] = [
  'gmail',
  'google_calendar',
  'google_drive',
];

export const SLACK_CONNECTION_IDS: SlackConnectionId[] = ['slack'];

export const CONNECTION_IDS: ConnectionId[] = [
  ...GOOGLE_CONNECTION_IDS,
  ...SLACK_CONNECTION_IDS,
];
