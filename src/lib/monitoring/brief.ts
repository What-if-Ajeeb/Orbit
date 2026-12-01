import {
  attentionReason,
  findingFingerprint,
  isGoneQuiet,
  localDayKey,
} from './rules';
import type { MonitorFinding, MonitorItemState, MonitorSettings } from './types';

export type BriefGroup = 'action_required' | 'gone_quiet' | 'watching';

export type BriefItem = {
  group: BriefGroup;
  fingerprint: string;
  title: string;
  source: MonitorFinding['source'];
  deepLink?: string;
};

export type DailyBrief = {
  localDate: string;
  title: string;
  lines: string[];
  items: BriefItem[];
  actionRequired: BriefItem[];
  goneQuiet: BriefItem[];
  watching: BriefItem[];
};

const GROUP_LABEL: Record<BriefGroup, string> = {
  action_required: 'Needs action',
  gone_quiet: 'Gone quiet',
  watching: 'Watching',
};

function labelFor(finding: MonitorFinding): string {
  const prefix =
    finding.source === 'tasks'
      ? 'Task'
      : finding.source === 'agent'
        ? 'Agent'
        : 'Chat';
  return `${prefix}: ${finding.title.trim() || 'Untitled'}`;
}

function toItem(finding: MonitorFinding, group: BriefGroup): BriefItem {
  return {
    group,
    fingerprint: finding.fingerprint || findingFingerprint(finding.source, finding.itemId, finding.kind),
    title: labelFor(finding),
    source: finding.source,
    ...(finding.deepLink ? { deepLink: finding.deepLink } : {}),
  };
}

/**
 * Pure deterministic brief. Titles come from local task/chat metadata only;
 * assistant message bodies never enter the brief or its notification.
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
    const aReason = attentionReason(a, settings, now);
    const bReason = attentionReason(b, settings, now);
    const weight = (reason: typeof aReason): number =>
      reason === 'action_required' ? 0 : reason === 'gone_quiet' ? 1 : 2;
    if (weight(aReason) !== weight(bReason)) return weight(aReason) - weight(bReason);
    if (a.occurredAt !== b.occurredAt) return a.occurredAt - b.occurredAt;
    return a.fingerprint.localeCompare(b.fingerprint);
  });

  const items = ranked.map((finding) => {
    const reason = attentionReason(finding, settings, now);
    if (reason === 'action_required') return toItem(finding, 'action_required');
    if (reason === 'gone_quiet' || isGoneQuiet(finding, settings, now)) {
      return toItem(finding, 'gone_quiet');
    }
    return toItem(finding, 'watching');
  });

  const actionRequired = items.filter((item) => item.group === 'action_required');
  const goneQuiet = items.filter((item) => item.group === 'gone_quiet');
  const watching = items.filter((item) => item.group === 'watching');
  const lines: string[] = [];

  for (const group of ['action_required', 'gone_quiet', 'watching'] as const) {
    const groupItems = items.filter((item) => item.group === group);
    if (groupItems.length === 0) continue;
    lines.push(`${GROUP_LABEL[group]} (${groupItems.length})`);
    lines.push(...groupItems.map((item) => `- ${item.title}`));
  }

  if (lines.length === 0) lines.push('Nothing needs your attention this morning.');

  return {
    localDate: localDayKey(now),
    title: 'Orbit morning brief',
    lines,
    items,
    actionRequired,
    goneQuiet,
    watching,
  };
}

export function formatBriefMessage(brief: DailyBrief): string {
  return [brief.title, ...brief.lines].join('\n');
}

export function formatAlertMessage(
  finding: MonitorFinding,
  reason: 'action_required' | 'gone_quiet'
): string {
  const heading = reason === 'action_required' ? 'Needs action' : 'Gone quiet';
  return `${heading}: ${labelFor(finding)}`;
}
