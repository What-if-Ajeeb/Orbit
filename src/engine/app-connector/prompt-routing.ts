/**
 * Detects requests that are about driving an installed app rather than
 * learning or plugin capabilities. Pure and dependency-free so both the
 * capability router and the plugin demand classifier can use it.
 */

import type { AppActionKind } from './types';

const KNOWN_APPS: readonly [RegExp, string][] = [
  [/\bwhats\s*app\s+business\b/i, 'WhatsApp Business'],
  [/\bwhats\s*app\b/i, 'WhatsApp'],
  [/\btelegram\b/i, 'Telegram'],
  [/\bsignal\b/i, 'Signal'],
  [/\bdiscord\b/i, 'Discord'],
  [/\bgmail\b/i, 'Gmail'],
  [/\bslack\b/i, 'Slack'],
  [/\binstagram\b/i, 'Instagram'],
  [/\bmessenger\b/i, 'Messenger'],
  [/\bgoogle\s+maps\b/i, 'Maps'],
  [/\bchrome\b/i, 'Chrome'],
  [/\bspotify\b/i, 'Spotify'],
  [/\byoutube\b/i, 'YouTube'],
  [/\b(?:sms|messages?)\b/i, 'Messages'],
  [/\b(?:phone|dialer)\b/i, 'Phone'],
  [/\bcalendar\b/i, 'Calendar'],
  [/\bnotes?\b/i, 'Notes'],
  [/\b(?:e-?mail|mail)\b/i, 'Mail'],
];

const APP_VERB =
  /\b(?:open|launch|start|send|message|text|dm|call|dial|email|mail|share|post|compose|write)\b/i;

/** Nouns that follow "open" but are content, not an app. */
const NON_APP_TARGETS = new Set([
  'app',
  'application',
  'camera',
  'document',
  'file',
  'folder',
  'gallery',
  'link',
  'page',
  'photo',
  'setting',
  'settings',
  'url',
]);

function normalize(text: string): string {
  return text.replace(/\s+/g, ' ').trim();
}

function knownApp(text: string): string | null {
  for (const [pattern, name] of KNOWN_APPS) {
    if (pattern.test(text)) {
      return name;
    }
  }

  return null;
}

function launchTarget(text: string): string | null {
  const match = text.match(
    /\b(?:open|launch|start)\s+(?:the\s+)?([a-z0-9][\w .&+-]{1,40}?)(?=\s+(?:and|to|for)\b|[,.!?]|$)/i
  );
  const target = match?.[1]?.trim().toLowerCase();
  const nonApp =
    target !== undefined &&
    Array.from(NON_APP_TARGETS).some(
      (noun) => target === noun || target.startsWith(`${noun} `)
    );

  if (!target || nonApp || target.startsWith('source')) {
    return null;
  }

  return match?.[1]?.trim() ?? null;
}

function routedAppTarget(text: string): string | null {
  const match = text.match(
    /\b(?:send|message|text|dm|call|dial|email|mail|share|post)\b.{0,40}?\b(?:on|via|through|using|in)\s+([a-z0-9][\w .&+-]{1,40}?)(?=\s+(?:and|to|for)\b|[,.!?]|$)/i
  );
  return match?.[1]?.trim() ?? null;
}

/** True when the request is about an app hand-off, with or without a named app. */
export function isAppDirectedPrompt(text: string): boolean {
  const value = normalize(text);

  if (!value) {
    return false;
  }

  if (knownApp(value) && APP_VERB.test(value)) {
    return true;
  }

  if (launchTarget(value) || routedAppTarget(value)) {
    return true;
  }

  // "message bhai", "call mom", "email the professor": a communication verb
  // with an object is an app hand-off even when the app is left to the router.
  return /^(?:please\s+)?(?:send|message|text|call|dial|email|mail|share)\s+\S/i.test(value);
}

/**
 * The app name to resolve for a prompt, or null when no app is named.
 * Known services win over generic captures ("Open WhatsApp and find bhai"
 * resolves WhatsApp, not "WhatsApp and find bhai").
 */
export function appQueryFromPrompt(text: string): string | null {
  const value = normalize(text);

  if (!value) {
    return null;
  }

  const known = knownApp(value);
  if (known && (APP_VERB.test(value) || /^(?:please\s+)?(?:in|on|via)\b/i.test(value))) {
    return known;
  }

  return launchTarget(value) ?? routedAppTarget(value) ?? known;
}

export type AppActionHint = {
  query: string;
  action: AppActionKind;
  recipient?: string;
  body?: string;
  url?: string;
};

function messageParts(text: string): { recipient?: string; body?: string } {
  // English: "send good morning to bhai on WhatsApp"
  let match = text.match(
    /\b(?:send|message|text|msg|dm)\s+(.+?)\s+(?:to|ko)\s+([^,.]+?)(?:\s+(?:on|via|through|using|pe|par|in)\s+|$)/i
  );
  if (match) {
    return { body: match[1].trim(), recipient: match[2].trim() };
  }

  // Hinglish: "bhai ko good morning message karo"
  match = text.match(/([^,.]+?)\s+ko\s+(.+?)\s+(?:message|msg|text|bhej\w*|karo|kar\s*do)/i);
  if (match) {
    return { recipient: match[1].trim(), body: match[2].trim() };
  }

  // Hinglish: "good morning bhejo bhai ko"
  match = text.match(
    /\b(?:bhej\w*)\s+(.+?)\s+(?:to|ko)\s+([^,.]+?)(?:\s+(?:on|via|pe|par)\s+|$)/i
  );
  if (match) {
    return { body: match[1].trim(), recipient: match[2].trim() };
  }

  return {};
}

function actionForPrompt(text: string): AppActionKind {
  if (/\bhttps?:\/\//i.test(text)) return 'open_url';
  if (/\b(?:call|dial)\b/i.test(text)) return 'call';
  if (/\b(?:e-?mail|mail)\b/i.test(text) && !/\b(?:message|text|dm)\b/i.test(text)) {
    return 'compose_email';
  }
  if (/\b(?:share|post)\b/i.test(text) && !/\b(?:message|text|dm)\b/i.test(text)) {
    return 'share';
  }
  if (/\bnote\b/i.test(text) && /\b(?:create|save|write|add)\b/i.test(text)) {
    return 'create_note';
  }
  if (/\b(?:send|message|text|msg|dm|bhej\w*)\b/i.test(text)) return 'send_message';
  return 'launch';
}

function stripAppMention(text: string, query: string): string {
  const escaped = query.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return text
    .replace(
      new RegExp(`(?:^|\\b)${escaped}\\b\\s*(?:pe|par|on|via|through|using|in|se)?\\s*`, 'i'),
      ' '
    )
    .replace(/\s+/g, ' ')
    .replace(/\b(?:on|via|through|using|pe|par|in)\s*$/i, '')
    .trim();
}

/**
 * The exact app_action arguments we can safely infer from a prompt, or null
 * when a field is missing. The approval card still shows every value, so a
 * wrong guess is reviewable before anything runs.
 */
export function appActionHintFromPrompt(text: string): AppActionHint | null {
  const value = normalize(text);
  const query = appQueryFromPrompt(value);

  if (!query) {
    return null;
  }

  const action = actionForPrompt(value);
  const parts = action === 'send_message' ? messageParts(stripAppMention(value, query)) : {};
  const url = value.match(/\bhttps?:\/\/[^\s]+/i)?.[0];

  if (action === 'send_message' && !parts.body) {
    return null;
  }
  if (action === 'call' && !parts.recipient) {
    return null;
  }
  if (action === 'open_url' && !url) {
    return null;
  }

  return {
    query,
    action,
    ...(parts.recipient ? { recipient: parts.recipient } : {}),
    ...(parts.body ? { body: parts.body } : {}),
    ...(action === 'open_url' && url ? { url } : {}),
  };
}
