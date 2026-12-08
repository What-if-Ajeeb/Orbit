import {
  attentionReason,
  findingFingerprint,
  findingPriority,
  isGoneQuiet,
  localDayKey,
} from '@/engine/monitoring/rules';
import type {
  BriefGroup,
  BriefItem,
  MonitorFinding,
  MonitorItemState,
  MonitorSettings,
} from '@/engine/monitoring/types';

export type {
  BriefGroup,
  BriefItem,
} from '@/engine/monitoring/types';

export type DailyBrief = {
  localDate: string;
  title: string;
  generatedAt: number;
  lines: string[];
  items: BriefItem[];
  actionRequired: BriefItem[];
  today: BriefItem[];
  goneQuiet: BriefItem[];
  inbox: BriefItem[];
  watching: BriefItem[];
};

const GROUP_ORDER: readonly BriefGroup[] = [
  'action_required',
  'today',
  'gone_quiet',
  'inbox',
  'watching',
];

const GROUP_LABEL: Record<BriefGroup, string> = {
  action_required: 'Needs action',
  today: 'Today',
  gone_quiet: 'Gone quiet',
  inbox: 'Inbox',
  watching: 'Watching',
};

const SOURCE_LABEL: Record<MonitorFinding['source'], string> = {
  tasks: 'Task',
  agent: 'Agent',
  chats: 'Chat',
  calendar: 'Calendar',
  gmail: 'Gmail',
};

function labelFor(finding: MonitorFinding): string {
  return `${SOURCE_LABEL[finding.source]}: ${finding.title.trim() || 'Untitled'}`;
}

function groupFor(finding: MonitorFinding, settings: MonitorSettings, now: number): BriefGroup {
  if (finding.kind === 'event') return 'today';
  if (finding.kind === 'unread') return 'inbox';

  const reason = attentionReason(finding, settings, now);
  if (reason === 'action_required') return 'action_required';
  if (reason === 'gone_quiet' || isGoneQuiet(finding, settings, now)) return 'gone_quiet';
  return 'watching';
}

function toItem(finding: MonitorFinding, group: BriefGroup): BriefItem {
  return {
    group,
    fingerprint:
      finding.fingerprint || findingFingerprint(finding.source, finding.itemId, finding.kind),
    title: labelFor(finding),
    source: finding.source,
    occurredAt: finding.occurredAt,
    ...(finding.detail ? { detail: finding.detail } : {}),
    ...(finding.sourceRef ? { sourceRef: finding.sourceRef } : {}),
    ...(finding.deepLink ? { deepLink: finding.deepLink } : {}),
  };
}

/**
 * Pure deterministic brief. Titles come from local metadata or from the
 * provider's own subject/summary; message bodies never enter the brief.
 */
export function buildBrief(input: {
  findings: readonly MonitorFinding[];
  states?: Readonly<Record<string, MonitorItemState>>;
  settings: MonitorSettings;
  now: number;
}): DailyBrief {
  const { findings, states, settings, now } = input;
  const unique = new Map<string, MonitorFinding>();

  for (const finding of findings) {
    const state = states?.[finding.fingerprint];
    if (state?.resolvedAt != null) continue;
    if (state?.snoozedUntil != null && now < state.snoozedUntil) continue;
    if (!unique.has(finding.fingerprint)) unique.set(finding.fingerprint, finding);
  }

  const ranked = Array.from(unique.values()).sort((a, b) => {
    const aPriority = findingPriority(a, now);
    const bPriority = findingPriority(b, now);
    if (aPriority !== bPriority) return bPriority - aPriority;
    if (a.occurredAt !== b.occurredAt) return a.occurredAt - b.occurredAt;
    return a.fingerprint.localeCompare(b.fingerprint);
  });

  const items = ranked.map((finding) => toItem(finding, groupFor(finding, settings, now)));
  const grouped = (group: BriefGroup) => items.filter((item) => item.group === group);
  const lines: string[] = [];

  for (const group of GROUP_ORDER) {
    const groupItems = grouped(group);
    if (groupItems.length === 0) continue;
    lines.push(`${GROUP_LABEL[group]} (${groupItems.length})`);
    lines.push(...groupItems.map((item) => `- ${item.title}`));
  }

  if (lines.length === 0) lines.push('Nothing needs your attention this morning.');

  return {
    localDate: localDayKey(now),
    title: 'Orbit morning brief',
    generatedAt: now,
    lines,
    items,
    actionRequired: grouped('action_required'),
    today: grouped('today'),
    goneQuiet: grouped('gone_quiet'),
    inbox: grouped('inbox'),
    watching: grouped('watching'),
  };
}

/** Deterministic, verified text. AI content is never folded into this string. */
export function formatBriefMessage(brief: DailyBrief): string {
  const sourceCount = new Set(brief.items.map((item) => item.source)).size;
  const header =
    brief.items.length === 0
      ? brief.title
      : `${brief.title}\n${brief.items.length} item${
          brief.items.length === 1 ? '' : 's'
        } from ${sourceCount} verified source${sourceCount === 1 ? '' : 's'}`;

  return [header, ...brief.lines].join('\n');
}

export function formatAlertMessage(
  finding: MonitorFinding,
  reason: 'action_required' | 'gone_quiet'
): string {
  const heading = reason === 'action_required' ? 'Needs action' : 'Gone quiet';
  return `${heading}: ${labelFor(finding)}`;
}
