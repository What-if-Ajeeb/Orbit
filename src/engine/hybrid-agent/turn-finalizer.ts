import type {
  AgentTaskStatus,
  AgentTaskVerification,
  RuntimeFileExport,
  RuntimeToolCall,
  RuntimeTurnResult,
} from '@/engine/agent-runtime/types';
import type { ArtifactRef } from '@/engine/artifacts/types';
import type { StatusOverviewChips } from '@/engine/channels/status';
import type { ToolExecutionEvent } from '@/engine/chat/chat-store';
import type { HybridTaskState } from '@/engine/hybrid-agent/types';

export type FinalizeTurnResult = {
  reply: string;
  traces: string[];
  artifacts: ArtifactRef[];
  toolEvents: ToolExecutionEvent[];
  mode: 'ai' | 'local' | 'system';
  taskId: string;
  status: AgentTaskStatus;
  hybridState: HybridTaskState;
  verification: AgentTaskVerification;
  fileExports?: RuntimeFileExport[];
  providerFallback?: RuntimeTurnResult['providerFallback'];
  /** Cleanup failures are surfaced but never lose the response. */
  cleanupErrors?: string[];
  statusOverview?: StatusOverviewChips;
};

/** Pure final-result builder; caller still persists `updateAgentTaskStatus`. */
export function buildTurnResult(input: {
  reply: string;
  traces: string[];
  artifacts: ArtifactRef[];
  toolEvents: ToolExecutionEvent[];
  mode: 'ai' | 'local' | 'system';
  taskId: string;
  status: AgentTaskStatus;
  hybridState: HybridTaskState;
  verification: AgentTaskVerification;
  fileExports?: RuntimeFileExport[];
  providerFallback?: RuntimeTurnResult['providerFallback'];
  cleanupErrors?: string[];
  toolCalls?: RuntimeToolCall[];
  statusOverview?: StatusOverviewChips;
}): FinalizeTurnResult {
  const result: FinalizeTurnResult = {
    reply: input.reply,
    traces: input.traces,
    artifacts: input.artifacts,
    toolEvents: input.toolEvents,
    mode: input.mode,
    taskId: input.taskId,
    status: input.status,
    hybridState: input.hybridState,
    verification: input.verification,
  };

  if (input.fileExports && input.fileExports.length > 0) result.fileExports = input.fileExports;
  if (input.providerFallback) result.providerFallback = input.providerFallback;
  if (input.cleanupErrors && input.cleanupErrors.length > 0) result.cleanupErrors = input.cleanupErrors;
  if (input.statusOverview && input.statusOverview.channels.length > 0) {
    result.statusOverview = input.statusOverview;
  }

  return result;
}

/** No silent stop: a non-complete turn keeps an honest verification. */
export function completed(hybridState: HybridTaskState, verification: AgentTaskVerification): boolean {
  return hybridState === 'COMPLETED' && verification.verified;
}
