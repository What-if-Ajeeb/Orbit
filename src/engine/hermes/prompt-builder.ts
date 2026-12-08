import type { SQLiteDatabase } from 'expo-sqlite';

import { buildSystemPrompt, type BuddyPromptContext } from '@/engine/ai/prompt';
import { hashChain } from '@/engine/agent-runtime/hash';
import {
  formatChannelPurposeSection,
  formatMainChannelIndexSection,
  type MainChannelIndexEntry,
} from '@/engine/channels/prompt';
import { buildMemoryPromptSection } from '@/engine/memory/prompt';
import type { SkillManifest } from '@/engine/skills/manifest';

import {
  buildMemorySnapshot,
  formatMemorySnapshot,
  loadHermesMemorySnapshot,
} from '@/engine/hermes/memory-budget';
import { formatSessionHits } from '@/engine/hermes/session-search';
import {
  buildSkillBundleIndex,
  builtinSkillBundles,
  formatSkillBundleIndex,
  resolveSkillBundles,
} from '@/engine/hermes/skill-bundles';
import { buildSkillIndex, formatSkillIndex, visibleSkillManifests } from '@/engine/hermes/skill-catalog';
import type {
  HermesMemorySnapshot,
  HermesPromptBundle,
  HermesPromptTier,
  HermesSessionHit,
  HermesSkillBundle,
} from '@/engine/hermes/types';

const MAX_PROMPT_CHARS = 24_000;

/** Disclosed in the harness snapshot so the bound is observable, not implicit. */
export const HERMES_PROMPT_LIMITS = { maxChars: MAX_PROMPT_CHARS } as const;

/**
 * Assembles a bounded system prompt once per turn. The timestamp, memory
 * snapshot and skill visibility are captured at build time and never refreshed
 * mid-turn, preserving a stable prefix the way Hermes freezes its snapshot.
 */
export async function buildHermesPromptBundle(input: {
  db: SQLiteDatabase;
  userId: number;
  agentId: string;
  projectId: string;
  userName: string;
  agentName: string;
  now?: number;
  buddyCtx?: BuddyPromptContext;
  /** User-written channel background; bounded and subordinated to safety. */
  channelPurpose?: string | null;
  /** Main-only compact channel index; ignored when a channel purpose is active. */
  mainChannelIndex?: readonly MainChannelIndexEntry[] | null;
  instructions?: string;
  memoryNotes?: string;
  verifiedResults?: string[];
  manifests?: SkillManifest[];
  bundles?: HermesSkillBundle[];
  availableTools?: ReadonlySet<string>;
  availableToolsets?: ReadonlySet<string>;
  webSearchDisabled?: boolean;
  artifactCdnjsAllowed?: boolean;
  toolsetIds?: string[];
  memorySnapshot?: HermesMemorySnapshot;
  sessionHits?: HermesSessionHit[];
  /** Per-turn, user-authored facts such as explicit plugin mentions. */
  volatileNotes?: string[];
}): Promise<HermesPromptBundle> {
  const now = input.now ?? Date.now();
  const snapshot =
    input.memorySnapshot ??
    (await loadHermesMemorySnapshot({
      db: input.db,
      userId: input.userId,
      agentId: input.agentId,
      now,
    }).catch((error) => {
      console.warn('Could not load the Hermes memory snapshot.', error);
      return buildMemorySnapshot({ entries: [], frozenAt: now });
    }));
  const otherMemory = await buildMemoryPromptSection(
    input.db,
    input.userId,
    input.agentId,
    input.projectId,
    [],
    { excludeDurable: true }
  );
  const memory = [formatMemorySnapshot(snapshot), otherMemory].filter(Boolean).join('\n\n');
  const verifiedResults = input.verifiedResults ?? [];
  const sessionHits = input.sessionHits ?? [];

  const stablePrefix = buildSystemPrompt(input.userName, input.agentName, now, input.buddyCtx, {
    instructions: input.instructions,
    memory: input.memoryNotes,
    verifiedContext: [
      memory,
      verifiedResults.length > 0
        ? `Verified tool results:\n${verifiedResults.map((item) => `- ${item}`).join('\n')}`
        : '',
    ]
      .filter(Boolean)
      .join('\n\n'),
    artifactCdnjsAllowed: input.artifactCdnjsAllowed === true,
  });

  const visible = visibleSkillManifests(input.manifests ?? [], {
    availableTools: input.availableTools,
    availableToolsets: input.availableToolsets,
    webSearchDisabled: input.webSearchDisabled,
  });
  const skillEntries = buildSkillIndex(visible);
  const bundles = resolveSkillBundles(input.bundles ?? builtinSkillBundles(), visible);
  const bundleEntries = buildSkillBundleIndex(bundles);
  const sections: { tier: HermesPromptTier; text: string }[] = [];

  if (input.toolsetIds && input.toolsetIds.length > 0) {
    sections.push({
      tier: 'toolsets',
      text: `Available toolsets for this turn: ${input.toolsetIds.join(', ')}.`,
    });
  }

  const skillIndex = formatSkillIndex(skillEntries);
  if (skillIndex) sections.push({ tier: 'skill-index', text: skillIndex });

  const bundleIndex = formatSkillBundleIndex(bundleEntries);
  if (bundleIndex) sections.push({ tier: 'skill-bundles', text: bundleIndex });

  const sessionText = formatSessionHits(sessionHits);
  if (sessionText) sections.push({ tier: 'session-search', text: sessionText });

  const volatileText = (input.volatileNotes ?? [])
    .map((note) => note.replace(/\s+/g, ' ').trim())
    .filter(Boolean)
    .join('\n');
  if (volatileText) sections.push({ tier: 'volatile', text: volatileText });

  // Context sits after the stable safety prompt and before tool/skill sections.
  // A channel purpose can bias the work, but it can never grant itself tools,
  // approvals or sandbox exceptions. In Main, the compact channel index takes
  // the same context slot; an active channel purpose always takes precedence.
  const channelSection = formatChannelPurposeSection(input.channelPurpose);
  const contextSection =
    channelSection ?? formatMainChannelIndexSection(input.mainChannelIndex);
  let system = stablePrefix;
  const channelContextIncluded =
    contextSection !== null &&
    stablePrefix.length + contextSection.length + 2 <= MAX_PROMPT_CHARS;

  if (channelContextIncluded && contextSection) {
    system = `${stablePrefix}\n\n${contextSection}`;
  }

  const tiers: HermesPromptTier[] = ['identity', 'context', 'memory', 'volatile'];
  for (const section of sections) {
    if (system.length + section.text.length + 2 > MAX_PROMPT_CHARS) break;
    system = `${system}\n\n${section.text}`;
    if (!tiers.includes(section.tier)) {
      tiers.push(section.tier);
    }
  }

  const fingerprint = hashChain({
    stablePrefix,
    ...(channelContextIncluded && contextSection ? { channelSection: contextSection } : {}),
    memorySnapshot: snapshot.fingerprint,
    verifiedResults,
    skillEntries,
    bundleEntries,
    sessionHits,
    ...(volatileText ? { volatileNotes: volatileText } : {}),
    toolsetIds: input.toolsetIds ?? [],
    availableToolsets: input.availableToolsets ? Array.from(input.availableToolsets).sort() : [],
  });

  return {
    system,
    snapshotId: fingerprint.slice(0, 16),
    fingerprint,
    tiers,
    createdAt: now,
  };
}
