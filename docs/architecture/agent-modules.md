# Agent modules: responsibilities, overlaps, consolidation proposal

Scope: `agent-runtime`, `agent-actions`, `hybrid-agent`, `harness`, `hermes`,
`subagents`, `skills`. **Nothing is merged in the architecture migration**; this
document is the shared record for later decisions.

## Inventory

| Module | Size | Owns |
| --- | ---: | --- |
| `hybrid-agent` | 4,310 lines / 26 files | The turn loop: controller, planner, intent router, dispatcher, risk controller, approvals, plan verification, recovery, AI routing, capability catalog, audit, state, `turn-*` phase modules |
| `agent-runtime` | 2,873 / 12 | Durable task persistence and lifecycle (`task-manager`), scheduler and WorkManager background runtime, budgets, capability grants, verification primitives, wake checks, silent replies, hashing |
| `hermes` | 2,040 / 14 | Read-only policy layer: prompt assembly, provider route/fallback, toolsets, skill catalog/bundles, memory budget and staged writes, context compression, session search, delivery telemetry, scheduled bundles |
| `agent-actions` | 1,420 / 4 | Draft action cards, confirm-and-execute service, integration payload builders, persistence |
| `skills` | 1,378 / 5 | Data-only skill manifests, declarative executor, lifecycle events, version history, proposals |
| `harness` | 689 / 10 | Cordis composition root and five spine plugins (`agent`, `llm`, `mcp`, `session`, `tools`) plus contract snapshots |
| `subagents` | 562 / 3 | Isolated child turns with explicit grants, the `delegate_task` tool |

## Intended dependency direction

```mermaid
flowchart TB
  subagents --> hybrid
  hybrid --> agentRuntime
  hybrid --> hermes
  harness --> hermes
  harness --> aiTools
  hybrid --> permissions
  subagents --> permissions
  agentActions --> permissions
  skills --> aiTools
  aiTools --> plugins
```

`permissions` is the single execution authority; every capability path ends at
`secureExecuteTool()`. No module above may authorize its own work.

## Overlaps found

1. **Verification is split.** `agent-runtime/verification.ts` holds the
   primitives (`verified`, `unverified`, `uncertain`, `verificationFailed`,
   `verifyToolCall`, `combineVerifications`). `hybrid-agent/verification.ts`
   aggregates plan results, maps verification to task state and asserts
   completion. They are complementary, not duplicates, but the names suggest
   otherwise.
2. **Three provider layers.** `ai/providers.ts` + `provider-registry.ts` are the
   wire adapters; `hermes/provider-runtime.ts` + `provider-fallback.ts` choose a
   route and a bounded fallback; `hybrid-agent/ai-router.ts` decides *when* a
   model is needed.
3. **Four views of the tool surface.** `ai/tool-registry` is the source of
   truth; `hermes/toolsets` groups and filters by availability;
   `hybrid-agent/capability-catalog` builds the model-facing catalog;
   `plugins/tools` adds plugin namespaces.
4. **Permission concepts spread across four places.**
   `permissions/{manager,executor,store,classifier}` is the pipeline and ledger;
   `agent-runtime/grants` answers "is this grant still active";
   `hybrid-agent/approvals` orchestrates a turn waiting for a decision;
   `plugins/permissions` handles plugin-scoped grants.
5. **Subagents reuse the runtime.** `subagents/runtime.runSubagentTask()` runs a
   child turn through the hybrid controller and persists through the
   `agent-runtime` task tables; `agent-runtime` also has its own orchestrator
   wrapper (now only a re-export of the hybrid controller).
6. **Skills and tools meet at the registry.** Skill tools are registered
   dynamically from data-only manifests and executed by `skills/executor.ts`.
7. **Harness overlaps everything by design.** It is the composition root: its
   plugins read registries but should own no domain logic.

## Consolidation proposal (for a later, separately approved task)

- **Do not merge modules.** Each boundary above has a distinct reason to exist.
- Short term: rename `hybrid-agent/verification.ts` to
  `plan-verification.ts` and document `agent-runtime/verification.ts` as the
  canonical verifier.
- Short term: add an ownership header to each module `index.ts` naming what it
  owns and what it must not own.
- Medium term: make `hybrid-agent/capability-catalog` and `hermes/toolsets`
  read-only projections with a contract test asserting every entry originates
  from `ai/tool-registry`.
- Medium term: split `hybrid-agent/controller.ts` (1,463 lines) along the
  existing `turn-*` seams; the phase modules already exist.
- Medium term: move the legacy `plugin-runtime.tsx` compatibility registry out
  of the hot path (or delete it once no old data shape needs it).
- Never: fold `permissions` into `hybrid-agent`, or `agent-runtime` into
  `subagents`; that would put authorization and persistence back inside the
  loop.

## Decisions needed

1. Confirm `engine` may depend on `platform` (recommended), or move the database
   and secure storage below both layers.
2. Confirm `plugins` runtime belongs to `engine/plugins` (current proposal)
   rather than `features/plugins/state`.
3. Confirm the `harness` stays `engine/harness` as a composition root rather
   than moving under `app/`.
