import type { PluginManifest } from '@/engine/plugins/types';

export const PLUGIN_POST_TITLE_MAX = 120;
export const PLUGIN_POST_BODY_MAX = 500;
export const PLUGIN_POST_HOURLY_LIMIT = 6;
export const PLUGIN_POST_DAILY_LIMIT = 20;
export const PLUGIN_POST_DEDUPE_MS = 60 * 60 * 1000;

const HOUR_MS = 60 * 60 * 1000;
const DAY_MS = 24 * HOUR_MS;
const MAX_RECORDED_POSTS = 60;
const MAX_RECORDED_KEYS = 40;
const STATE_VERSION = 'plugin.channel-post.v1:';

/** Bounded, validated data the host is willing to render as a channel post. */
export type PluginChannelPost = {
  title: string;
  /** Plain text only; the renderer never treats this as Markdown. */
  body: string;
  /** Relative `/plugin/<id>` deep link, already checked against the manifest. */
  url: string | null;
};

export type PluginChannelPostState = {
  /** Set only when the user explicitly declined a channel for this plugin. */
  declinedAt: number | null;
  /** Channel created after consent; archived later means no silent recreation. */
  channelId: string | null;
  /** Recent post timestamps used for the rolling hourly/daily caps. */
  postTimes: number[];
  /** Recent content keys used for the one-hour duplicate window. */
  recent: { key: string; at: number }[];
};

export type PluginChannelPostDecision = 'ok' | 'duplicate' | 'hourly' | 'daily';

export const EMPTY_PLUGIN_CHANNEL_POST_STATE: PluginChannelPostState = {
  declinedAt: null,
  channelId: null,
  postTimes: [],
  recent: [],
};

function plainLine(value: string): string {
  return value.replace(/\s+/g, ' ').trim();
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * Only the plugin's own plugin-home route is a valid target. A `screen` query
 * must name one of the manifest's declared routes. Anything else (absolute
 * URLs, other plugins, extra params) is rejected rather than rewritten.
 */
export function pluginPostUrl(
  pluginId: string,
  url: unknown,
  routeIds: readonly string[]
): string | null {
  if (url === undefined || url === null || url === '') {
    return null;
  }

  if (typeof url !== 'string' || url.length > 300) {
    return null;
  }

  const base = `/plugin/${encodeURIComponent(pluginId)}`;

  if (url === base) {
    return base;
  }

  const match = new RegExp(`^${escapeRegExp(base)}\\?screen=([^&#]+)$`).exec(url);

  if (!match) {
    return null;
  }

  let screen: string;

  try {
    screen = decodeURIComponent(match[1]);
  } catch {
    return null;
  }

  return routeIds.includes(screen)
    ? `${base}?screen=${encodeURIComponent(screen)}`
    : null;
}

/** Validates untrusted event data; returns null instead of throwing. */
export function normalizePluginChannelPost(
  payload: unknown,
  pluginId: string,
  routeIds: readonly string[] = []
): PluginChannelPost | null {
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
    return null;
  }

  const raw = payload as { title?: unknown; body?: unknown; url?: unknown };

  if (typeof raw.title !== 'string' || typeof raw.body !== 'string') {
    return null;
  }

  const title = plainLine(raw.title);
  const body = raw.body.trim();

  if (!title || title.length > PLUGIN_POST_TITLE_MAX) {
    return null;
  }

  if (!body || body.length > PLUGIN_POST_BODY_MAX) {
    return null;
  }

  return {
    title,
    body,
    url: pluginPostUrl(pluginId, raw.url, routeIds),
  };
}

/** The manifest route ids a plugin may link to with `?screen=`. */
export function pluginPostRouteIds(manifest: PluginManifest): string[] {
  return manifest.routes.map((route) => route.id);
}

export function channelPostStateKey(userId: number, pluginId: string): string {
  return `${STATE_VERSION}${userId}:${pluginId}`;
}

function finiteTime(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) && value > 0
    ? value
    : null;
}

/** Corrupt or oversized state falls back to safe empty fields; never throws. */
export function parseChannelPostState(raw: string | null): PluginChannelPostState {
  if (!raw) {
    return EMPTY_PLUGIN_CHANNEL_POST_STATE;
  }

  try {
    const value = JSON.parse(raw) as {
      declinedAt?: unknown;
      channelId?: unknown;
      postTimes?: unknown;
      recent?: unknown;
    };

    const postTimes = Array.isArray(value.postTimes)
      ? value.postTimes
          .map(finiteTime)
          .filter((time): time is number => time !== null)
          .slice(-MAX_RECORDED_POSTS)
      : [];

    const recent = Array.isArray(value.recent)
      ? value.recent
          .map((entry) => {
            if (!entry || typeof entry !== 'object') {
              return null;
            }

            const item = entry as { key?: unknown; at?: unknown };
            const at = finiteTime(item.at);

            return typeof item.key === 'string' && item.key.length <= 700 && at !== null
              ? { key: item.key, at }
              : null;
          })
          .filter(
            (entry): entry is { key: string; at: number } => entry !== null
          )
          .slice(-MAX_RECORDED_KEYS)
      : [];

    return {
      declinedAt: finiteTime(value.declinedAt),
      channelId:
        typeof value.channelId === 'string' && value.channelId.length > 0
          ? value.channelId.slice(0, 120)
          : null,
      postTimes,
      recent,
    };
  } catch {
    return EMPTY_PLUGIN_CHANNEL_POST_STATE;
  }
}

export function channelPostKey(post: Pick<PluginChannelPost, 'title' | 'body'>): string {
  return `${post.title}\u0000${post.body}`;
}

/** Rolling caps plus an exact-content duplicate window. */
export function evaluateChannelPost(
  state: PluginChannelPostState,
  now: number,
  key: string
): PluginChannelPostDecision {
  if (
    state.recent.some(
      (entry) => entry.key === key && entry.at <= now && now - entry.at < PLUGIN_POST_DEDUPE_MS
    )
  ) {
    return 'duplicate';
  }

  const inWindow = state.postTimes.filter(
    (time) => time <= now && now - time < DAY_MS
  );

  if (inWindow.filter((time) => now - time < HOUR_MS).length >= PLUGIN_POST_HOURLY_LIMIT) {
    return 'hourly';
  }

  if (inWindow.length >= PLUGIN_POST_DAILY_LIMIT) {
    return 'daily';
  }

  return 'ok';
}

export function recordChannelPost(
  state: PluginChannelPostState,
  now: number,
  key: string
): PluginChannelPostState {
  const postTimes = [...state.postTimes, now]
    .filter((time) => time <= now && now - time < DAY_MS)
    .slice(-MAX_RECORDED_POSTS);
  const recent = [...state.recent, { key, at: now }]
    .filter((entry) => entry.at <= now && now - entry.at < PLUGIN_POST_DEDUPE_MS)
    .slice(-MAX_RECORDED_KEYS);

  return { ...state, postTimes, recent };
}
