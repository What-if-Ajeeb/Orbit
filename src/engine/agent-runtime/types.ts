import type { SQLiteDatabase } from 'expo-sqlite';

import type { AgentIdentity } from '@/engine/permissions/types';
import type { ToolExecutionEvent } from '@/engine/chat/chat-store';
import type { ArtifactRef } from '@/engine/artifacts/types';
import type { LlmAttachment } from '@/engine/ai/types';
import type { HybridTaskState } from '@/engine/hybrid-agent/types';
import type { MainChannelIndexEntry } from '@/engine/channels/prompt';

export type AgentTaskKind = 'turn' | 'tool' | 'workflow' | 'subagent' | 'scheduled';

export type AgentTaskStatus =
  | 'queued'
  | 'running'
  | 'awaiting_approval'
  | 'awaiting_tool'
  | 'blocked'
  | 'paused'
  | 'needs_review'
  | 'completed'
  | 'failed'
  | 'cancelled'
  | 'unknown';

export type AgentTaskPhase = 'system' | 'ai' | 'verify' | 'done';

export type AgentBudget = {
  maxWallMs?: number;
  maxToolCalls?: number;
  maxTokensIn?: number;
  maxTokensOut?: number;
  maxRetries?: number;
  maxSubagentDepth?: number;
  maxCostUnits?: number;
};

export type VerificationStatus =
  | 'verified'
  | 'conversational'
  | 'unverified'
  | 'uncertain'
  | 'failed';

export type AgentTaskVerification = {
  verified: boolean;
  status: VerificationStatus;
  reason: string;
  evidence: Record<string, unknown>;
};

export type CapabilityGrant = {
  toolName: string;
  category?: string;
  resourceKey?: string;
  status?: 'active' | 'revoked';
  expiresAt?: number;
};

export type AgentTask = {
  id: string;
  userId: number;
  conversationId: number | null;
  projectId: string;
  parentTaskId: string | null;
  subagentId: string | null;
  kind: AgentTaskKind;
  title: string;
  status: AgentTaskStatus;
  phase: AgentTaskPhase;
  input: Record<string, unknown>;
  result: Record<string, unknown> | null;
  verification: AgentTaskVerification | null;
  error: string | null;
  attempts: number;
  maxAttempts: number;
  priority: number;
  idempotencyKey: string | null;
  leaseOwner: string | null;
  leaseUntil: number | null;
  budget: AgentBudget;
  grants: CapabilityGrant[];
  createdAt: number;
  updatedAt: number;
  startedAt: number | null;
  finishedAt: number | null;
  nextRunAt: number | null;
  hybridState?: HybridTaskState;
  traceId?: string;
  plan?: Record<string, unknown>;
  risk?: Record<string, unknown>;
};

export type AgentTaskEvent = {
  id: number;
  taskId: string;
  sequence: number;
  userId: number;
  type: string;
  payload: Record<string, unknown>;
  createdAt: number;
  previousHash: string;
  hash: string;
  traceId?: string;
  hybridState?: HybridTaskState;
};

export type AgentTaskAttempt = {
  id: string;
  taskId: string;
  attempt: number;
  toolName: string;
  status: 'running' | 'success' | 'failed' | 'denied' | 'cancelled';
  startedAt: number;
  finishedAt: number | null;
  durationMs: number;
  errorCode: string | null;
  error: string | null;
  verification: AgentTaskVerification | null;
  metadata: Record<string, unknown>;
  traceId?: string;
  stepId?: string;
};

export type AgentTaskSchedule = {
  id: string;
  userId: number;
  ownerType: 'agent_task' | 'workflow';
  ownerId: string;
  taskId: string | null;
  title: string;
  input: Record<string, unknown>;
  enabled: boolean;
  intervalMs: number | null;
  nextRunAt: number;
  lastRunAt: number | null;
  leaseOwner: string | null;
  leaseUntil: number | null;
  idempotencyKey: string;
  createdAt: number;
  updatedAt: number;
  traceId?: string;
  attempt?: number;
  backoff?: Record<string, unknown>;
};

/** A local file prepared for the system share sheet after a turn. */
export type RuntimeFileExport = {
  uri: string;
  fileName: string;
  mimeType: string;
};

export type RuntimeHistoryItem = {
  role: 'user' | 'assistant';
  content: string;
  attachments?: LlmAttachment[];
  /** Present on chat-visible Buddy rows, which must never enter an agent prompt. */
  buddy?: { source: 'user' | 'ai' | 'local' };
};

export type RuntimeTurnInput = {
  db: SQLiteDatabase;
  userId: number;
  userName: string;
  history: RuntimeHistoryItem[];
  settings: import('@/engine/ai/settings').AiSettings;
  conversationId: number;
  agent?: AgentIdentity;
  projectId?: string;
  projectLabel?: string;
  creatorMode?: boolean;
  /** Bounded, user-written channel purpose; context only, never a grant. */
  channelPurpose?: string | null;
  /** Main-only compact channel index; context only, never a grant. */
  mainChannelIndex?: readonly MainChannelIndexEntry[] | null;
  /** Plugin bound to the open channel, if any; scopes tool assembly only. */
  channelPluginId?: string | null;
  /** Strict bound-plugin tool scope for the open channel. */
  onlyBoundPluginTools?: boolean;
  /** Plugins the user explicitly mentioned for this turn. */
  mentionedPlugins?: {
    id: string;
    name: string;
    /**
     * False when the plugin only declares inert metadata and has no callable
     * agent tools this turn. Omitted means legacy/callable scoping.
     */
    callable?: boolean;
  }[];
  /** Bounded installed-plugin context notes for this turn. */
  pluginContextNotes?: string[];
  onTextDelta?: (delta: string) => void;
  onToolEvent?: (event: ToolExecutionEvent) => void;
  signal?: AbortSignal;
  /** Optional explicit grants for subagent or scheduled runs. */
  grants?: CapabilityGrant[];
  /** Budget caps for this turn. Defaults are applied by the orchestrator. */
  budget?: AgentBudget;
  /** Parent task id when this turn is a delegated subagent run. */
  parentTaskId?: string;
  /** Data-only bundle ids attached to a scheduled run; never executable. */
  skillBundleIds?: string[];
};

export type RuntimeTurnResult = {
  reply: string;
  traces: string[];
  artifacts: ArtifactRef[];
  toolEvents: ToolExecutionEvent[];
  /** Files the chat layer should hand to the system share sheet. */
  fileExports?: RuntimeFileExport[];
  /** Open-channel chips derived from a `channels_status` call this turn. */
  statusOverview?: import('@/engine/channels/status').StatusOverviewChips;
  mode: 'ai' | 'local' | 'system';
  taskId: string;
  status: AgentTaskStatus;
  /** Canonical hybrid state; legacy `status` is kept for compatibility. */
  hybridState?: HybridTaskState;
  verification: AgentTaskVerification;
  /**
   * Set when the deterministic system route produced the final reply after the
   * configured provider failed. `unavailable` is not a real answer and must be
   * surfaced as a provider failure instead of being saved as chat text.
   */
  providerFallback?: {
    used: true;
    kind: 'unavailable' | 'smalltalk';
  };
};

export type RuntimeToolCall = {
  toolName: string;
  args: Record<string, unknown>;
  rawArguments: string;
  content: string;
  success: boolean;
  error?: string;
  errorCode?: string;
  durationMs: number;
  trace: string;
  policyDecision?: string;
  verification: AgentTaskVerification;
};

export type CapabilityPlanCall = {
  toolName: string;
  args: Record<string, unknown>;
};

export type CapabilityRouteResult =
  | {
      kind: 'handled';
      calls: CapabilityPlanCall[];
      reply: string;
      traces: string[];
    }
  | {
      kind: 'partial';
      calls: CapabilityPlanCall[];
      notes: string[];
    }
  | { kind: 'needs_ai'; notes: string[] }
  | { kind: 'denied'; reason: string; toolName?: string };

export type DelegatedRunInput = Omit<RuntimeTurnInput, 'history'> & {
  history?: RuntimeHistoryItem[];
  instruction: string;
  subagentId: string;
  grants: CapabilityGrant[];
  maxDepth?: number;
};
