import {
  extractPluginChatActions,
  formatPluginChatContext,
  pluginChatDescription,
  type PluginChatAction,
} from '@/engine/plugins/chat-context';
import { isInstalledPluginStatus } from '@/engine/plugins/status';
import { pluginToolNamespace } from '@/engine/plugins/tools';
import type { PluginSource, PluginSummary } from '@/engine/plugins/types';

/**
 * Composer mentions are plain text: `@[Plugin Name]`. The optional id suffix
 * `@[Plugin Name](plugin.id)` is emitted only when the display name cannot be
 * represented safely. The token is data for tool scope and prompt context; it
 * never grants permissions or bypasses the agent allowlist.
 */
export const PLUGIN_MENTION_MAX_NAME = 120;

export type PluginMentionCandidate = {
  id: string;
  name: string;
  icon: string | null;
  /** True only while the plugin is running and can be mentioned in a turn. */
  available: boolean;
  exposesTools: boolean;
  /** Bounded one-line purpose shown in the picker and chat context. */
  description: string;
  /** Bounded declared action metadata; never executable by itself. */
  actions: PluginChatAction[];
  /** True only when registered callable agent tools exist for this plugin. */
  callableTools: boolean;
  source: PluginSource;
};

export type PluginMentionRef = {
  id: string;
  name: string;
};

export type ResolvedPluginMention = PluginMentionRef & {
  icon: string | null;
};

export type PluginMentionToken = {
  name: string;
  /** Present only for the disambiguated `@[Name](id)` form. */
  pluginId: string | null;
  raw: string;
  start: number;
  end: number;
};

export type PluginMentionUnresolvedReason = 'disabled' | 'missing' | 'ambiguous';

export type UnresolvedPluginMention = {
  name: string;
  reason: PluginMentionUnresolvedReason;
};

export type PluginMentionResolution = {
  mentions: ResolvedPluginMention[];
  unresolved: UnresolvedPluginMention[];
  tokens: PluginMentionToken[];
};

export type TextSelection = {
  start: number;
  end: number;
};

function normalizeName(value: string): string {
  return value.replace(/\s+/g, ' ').trim();
}

/** Manifest names are bounded but may contain newlines; keep them one line. */
export function pluginMentionDisplayName(value: string): string {
  return normalizeName(value).slice(0, PLUGIN_MENTION_MAX_NAME);
}

function nameKey(value: string): string {
  return normalizeName(value).toLowerCase();
}

/**
 * A backtick run opens a code span. An unclosed run consumes the rest of the
 * text so a draft `@[Plugin]` inside unfinished code is never scoped in.
 */
function codeSpanEnd(text: string, start: number): number {
  let run = 1;

  while (text[start + run] === '`') {
    run += 1;
  }

  for (let index = start + run; index < text.length; index += 1) {
    if (text[index] !== '`') continue;

    let closeRun = 1;
    while (text[index + closeRun] === '`') {
      closeRun += 1;
    }

    if (closeRun === run) {
      return index + closeRun;
    }

    index += closeRun - 1;
  }

  // An unmatched backtick is literal text, not a code span over the rest of
  // the draft, so a later mention still resolves normally.
  return start + run;
}

/** Pure scan of the draft; code spans are skipped and multiple tokens kept. */
export function parsePluginMentionTokens(text: string): PluginMentionToken[] {
  const tokens: PluginMentionToken[] = [];
  let index = 0;

  while (index < text.length) {
    if (text[index] === '`') {
      index = codeSpanEnd(text, index);
      continue;
    }

    if (text[index] === '@' && text[index + 1] === '[') {
      const closing = text.indexOf(']', index + 2);

      if (closing > index + 2) {
        const rawName = text.slice(index + 2, closing);

        if (!rawName.includes('\n')) {
          const name = normalizeName(rawName).slice(0, PLUGIN_MENTION_MAX_NAME);

          if (name) {
            let end = closing + 1;
            let pluginId: string | null = null;

            if (text[end] === '(') {
              const idClosing = text.indexOf(')', end + 1);

              if (idClosing > end + 1) {
                pluginId = text.slice(end + 1, idClosing).trim() || null;
                end = idClosing + 1;
              }
            }

            tokens.push({
              name,
              pluginId,
              raw: text.slice(index, end),
              start: index,
              end,
            });
            index = end;
            continue;
          }
        }
      }
    }

    index += 1;
  }

  return tokens;
}

/**
 * The picker opens for an `@query` token that starts a word and contains no
 * whitespace. Returns the range the selected plugin should replace.
 */
export function activePluginMentionQuery(
  text: string,
  cursor: number
): { start: number; query: string } | null {
  const at = Math.max(0, Math.min(cursor, text.length));
  if (text[at] === '[') {
    return null;
  }

  const match = /(^|\s)@([^@\s[\]\n]*)$/.exec(text.slice(0, at));

  if (!match) {
    return null;
  }

  const start = at - match[0].length + match[1].length;
  return { start, query: match[2] };
}

/** Names are inserted verbatim unless brackets/newlines force the id form. */
export function formatPluginMentionToken(plugin: PluginMentionRef): string {
  const name = pluginMentionDisplayName(plugin.name);
  const unsafe = /[\[\]\n]/.test(name);
  const display = unsafe ? name.replace(/\[/g, '(').replace(/\]/g, ')') : name;

  return unsafe ? `@[${display}](${plugin.id})` : `@[${display}]`;
}

/** Prefills a chat prompt focused on one plugin, without sending it. */
export function pluginChatPrompt(plugin: PluginMentionRef): string {
  return `How can I use ${formatPluginMentionToken(plugin)}?`;
}

export type PluginTurnContext = {
  mentionedPlugins: { id: string; name: string; callable: boolean }[];
  pluginContextNotes: string[];
};

/**
 * Resolves mentions and formats bounded plugin notes for a chat turn.
 * `includeUnmentionedLocal` is false for strict bound-plugin channels so
 * unrelated local plugins do not leak into channel context.
 */
export function buildPluginTurnContext(
  text: string,
  candidates: readonly PluginMentionCandidate[],
  options: { includeUnmentionedLocal?: boolean } = {}
): PluginTurnContext {
  const resolution = resolvePluginMentions(text, candidates);
  const byId = new Map(candidates.map((candidate) => [candidate.id, candidate]));
  const mentionedPlugins = resolution.mentions.map((plugin) => ({
    id: plugin.id,
    name: plugin.name,
    callable: byId.get(plugin.id)?.callableTools === true,
  }));
  const mentionedIds = new Set(mentionedPlugins.map((plugin) => plugin.id));
  const contextPlugins =
    options.includeUnmentionedLocal === false
      ? candidates.filter((candidate) => mentionedIds.has(candidate.id))
      : candidates;
  const context = formatPluginChatContext({
    plugins: contextPlugins,
    mentionedPluginIds: [...mentionedIds],
  });

  return {
    mentionedPlugins,
    pluginContextNotes: context ? [context] : [],
  };
}

export function insertPluginMentionToken(
  text: string,
  selection: TextSelection,
  plugin: PluginMentionRef
): { text: string; cursor: number } {
  const start = Math.max(0, Math.min(selection.start, text.length));
  const end = Math.max(start, Math.min(selection.end, text.length));
  const active = activePluginMentionQuery(text, start);
  const from = active && start === end ? active.start : start;
  const insertion = `${formatPluginMentionToken(plugin)} `;
  const next = `${text.slice(0, from)}${insertion}${text.slice(end)}`;

  return { text: next, cursor: from + insertion.length };
}

function candidateMatches(
  token: PluginMentionToken,
  candidates: readonly PluginMentionCandidate[]
): PluginMentionCandidate[] {
  if (token.pluginId) {
    return candidates.filter((candidate) => candidate.id === token.pluginId);
  }

  const key = nameKey(token.name);
  return candidates.filter((candidate) => nameKey(candidate.name) === key);
}

function pickCandidate(
  token: PluginMentionToken,
  candidates: readonly PluginMentionCandidate[]
): { candidate?: PluginMentionCandidate; reason?: PluginMentionUnresolvedReason } {
  const matches = candidateMatches(token, candidates);

  if (matches.length === 0) {
    return { reason: 'missing' };
  }

  if (matches.length === 1) {
    return { candidate: matches[0] };
  }

  const available = matches.filter((candidate) => candidate.available);

  if (available.length === 1) {
    return { candidate: available[0] };
  }

  if (available.length > 1) {
    return { reason: 'ambiguous' };
  }

  const exact = matches.filter((candidate) => candidate.name === token.name);

  return exact.length === 1
    ? { candidate: exact[0] }
    : { reason: 'ambiguous' };
}

export function resolvePluginMentions(
  text: string,
  candidates: readonly PluginMentionCandidate[]
): PluginMentionResolution {
  const tokens = parsePluginMentionTokens(text);
  const mentions = new Map<string, ResolvedPluginMention>();
  const unresolved = new Map<string, UnresolvedPluginMention>();

  for (const token of tokens) {
    const { candidate, reason } = pickCandidate(token, candidates);

    if (!candidate) {
      const key = `${reason ?? 'missing'}:${nameKey(token.name)}`;
      unresolved.set(key, { name: token.name, reason: reason ?? 'missing' });
      continue;
    }

    if (!candidate.available) {
      const key = `disabled:${candidate.id}`;
      unresolved.set(key, { name: candidate.name, reason: 'disabled' });
      continue;
    }

    mentions.set(candidate.id, {
      id: candidate.id,
      name: candidate.name,
      icon: candidate.icon,
    });
  }

  return {
    mentions: [...mentions.values()],
    unresolved: [...unresolved.values()],
    tokens,
  };
}

/** Short inline notice; unresolved mentions are ignored for tool scope. */
export function formatPluginMentionNotice(
  unresolved: readonly UnresolvedPluginMention[]
): string | null {
  if (unresolved.length === 0) {
    return null;
  }

  const lines = new Map<string, string>();

  for (const item of unresolved) {
    if (item.reason === 'disabled') {
      lines.set(
        `disabled:${item.name}`,
        `${item.name} is disabled, so its tools won’t be used.`
      );
    } else if (item.reason === 'ambiguous') {
      lines.set(
        `ambiguous:${item.name}`,
        `More than one plugin is named “${item.name}”, so its tools won’t be used.`
      );
    } else {
      lines.set(
        `missing:${item.name}`,
        `No available plugin named “${item.name}” was found, so it won’t be used.`
      );
    }
  }

  return [...lines.values()].join(' ');
}

/** Removes every resolved token for one plugin, plus its trailing space. */
export function removePluginMentionTokens(
  text: string,
  pluginId: string,
  candidates: readonly PluginMentionCandidate[]
): string {
  const tokens = parsePluginMentionTokens(text);
  let result = '';
  let cursor = 0;

  for (const token of tokens) {
    const { candidate } = pickCandidate(token, candidates);

    if (candidate?.id !== pluginId) {
      continue;
    }

    result += text.slice(cursor, token.start);
    cursor = token.end;

    if (text[cursor] === ' ') {
      cursor += 1;
    }
  }

  return result + text.slice(cursor);
}

/**
 * Installed plugins that can contribute agent tools. Declared tools keep a
 * disabled plugin visible for the inline “disabled” notice; availability still
 * requires a running plugin so a mention never scopes in dead tools.
 */
export function buildPluginMentionCandidates(
  summaries: readonly PluginSummary[],
  toolNames: Iterable<string>
): PluginMentionCandidate[] {
  const names = [...new Set(toolNames)];
  const seen = new Set<string>();
  const candidates: PluginMentionCandidate[] = [];

  for (const summary of summaries) {
    const pluginId = summary.manifest.pluginId;

    if (seen.has(pluginId) || summary.legacy || !isInstalledPluginStatus(summary.status)) {
      continue;
    }

    seen.add(pluginId);
    const namespace = pluginToolNamespace(pluginId);
    const hasRegisteredTools = names.some((name) => name.startsWith(namespace));
    const declaresTools =
      summary.manifest.capabilities.includes('tools.ai') ||
      summary.manifest.mcpTools.length > 0;

    if (!hasRegisteredTools && !declaresTools) {
      continue;
    }

    candidates.push({
      id: pluginId,
      name: pluginMentionDisplayName(summary.manifest.name) || pluginId,
      icon: summary.manifest.icon ?? null,
      available: summary.enabled === true && summary.status === 'running',
      exposesTools: hasRegisteredTools || declaresTools,
      description: pluginChatDescription(summary.manifest.description ?? ''),
      actions: extractPluginChatActions(summary.manifest),
      callableTools: hasRegisteredTools,
      source: summary.source,
    });
  }

  return candidates.sort((left, right) => left.name.localeCompare(right.name));
}
