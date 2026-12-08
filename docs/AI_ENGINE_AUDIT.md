# ORBIT AI Engine Audit — Phase 1–5

> **Historical record:** this audit predates the layered-architecture migration.
> Paths below refer to the pre-migration layout; see `docs/architecture/migration-map.md`
> for the current locations.

Status: Phase 1 (audit), Phase 2 (target architecture), and Phase 3 (file plan)
are recorded here. Phase 4 changes are implemented on branch
`feat/ai-engine-phase5`; Phase 5 results were recorded after the verification
loop.

Scope: ORBIT's agent runtime, prompt/context engine, memory, skills, subagents,
tools/MCP, persistence, approvals, scheduler, and tests. References are the
actual repositories `deepseek-ai/deepseek-harness@master` and
`NousResearch/hermes-agent@main`, not summaries.

Non-negotiable boundaries:

- No guest code execution, shell, JavaScript, Python, WASM, or downloaded code.
- The sandbox remains permission enforcement and path/network mediation only.
- Sensitive actions require exact-payload approval, rechecks, and
  provider-confirmed success.
- ORBIT stays Cordis/plugin-first, local-first, Android-first, and
  model-independent.
- Nothing is pushed, merged, published, or released without explicit approval.

---

## 1. What ORBIT already has

ORBIT is not a blank slate. The audit found a working Hermes-shaped layer and a
Cordis spine, with the canonical loop in one place.

| Area | Current implementation | Notes |
| --- | --- | --- |
| Canonical loop | `src/lib/hybrid-agent/controller.ts` (`runAgentTurn`) | Owns intent routing, planning, tool rounds, approvals, verification, task state. `agent-runtime/orchestrator.ts` is a re-export shim. |
| Chat entry | `src/lib/ai/agent.ts` → `runAgentTurn` | Backwards-compatible facade. |
| Tool registry | `src/lib/ai/tool-registry.ts`, `src/lib/ai/tools.ts` | Plugin-shaped `AgentTool` with definition, provenance, timeout, execute. Built-ins, MCP, connections, demand tools, skills all register here. |
| Tool dispatch | `src/lib/hybrid-agent/dispatcher.ts` | Single boundary for skills and ordinary tools; terminates at `secureExecuteTool()`. |
| Task ledger | `src/lib/agent-runtime/task-manager.ts` | Durable tasks, events, attempts, approvals, schedules, audit chain. |
| Budgets | `src/lib/agent-runtime/budgets.ts` | Wall, tool, token, retry, depth, cost caps. |
| Verification | `src/lib/agent-runtime/verification.ts` | Combines tool envelopes into verified/unverified/uncertain/failed. |
| Prompt | `src/lib/hermes/prompt-builder.ts` | Identity/context/memory/volatile tiers, skill index, bundles, session hits, 24k cap, fingerprint. |
| Memory | `src/lib/memory/store.ts`, `src/lib/memory/tools.ts` | Scoped durable/session/working/history memory; remember/recall/forget tools; TTL; redaction. |
| Hermes memory contract | `src/lib/hermes/memory-budget.ts`, `memory-write-store.ts` | Frozen snapshots, char budgets, staged writes, approval decisions, injection checks. |
| Skills | `src/lib/skills.ts`, `src/lib/skills/manifest.ts`, `skills/executor.ts` | Declarative, data-only manifests; immutable versions; lifecycle; integrity hash; forbidden code fields. |
| Skill visibility | `src/lib/hermes/skill-catalog.ts`, `skill-bundles.ts` | Progressive disclosure index/view; fallback gating by tools/toolsets; data-only bundles. |
| Subagents | `src/lib/subagents/runtime.ts`, `grants.ts` | Separate identity, explicit grants, child task, depth clamp, verification requirement, revocation. |
| MCP | `src/lib/mcp/registry.ts`, `harness/plugins/orbit-mcp.ts` | Discovery, sync, tool gating, permissions. |
| Cordis spine | `src/lib/harness/spine/`, `harness/plugins/orbit-*.ts` | Five services (`session`, `tools`, `llm`, `mcp`, `agent`) mounted once; events emitted; facade over existing registries. |
| Scheduler | `src/lib/agent-runtime/scheduler.ts` | WorkManager-backed schedules, leases, recovery, budgets. |
| Proactive | `src/lib/monitoring/*`, `src/components/tasks/TaskPulse.tsx` | Monitoring pipeline and Pulse morning brief (PR #105). |
| DB | `src/lib/db.ts` | `DATABASE_VERSION = 24`; additive hybrid schema guard in `task-manager.ts`. |
| Tests | 173 test files, 30 React Native suites | Vitest for runtime, Jest for RN surfaces. |

Documentation drift found: `docs/HARNESS.md` claimed
`packages/orbit/dsh-app` existed. The actual packages are
`bhutu-app`, `bhutu-headless`, `bhutu-sdk-app`, `bhutu-web-app`. Treat doc
claims as unverified until checked against the tree.

---

## 2. Reference patterns that matter

### DeepSeek Harness (`master`)

- **Everything is a plugin.** Cordis services contribute typed events and
  reversible effects to a shared context; the model adapter, tool registry,
  session log, and agent loop are replaceable from configuration.
- **Session log is the source of truth.** Model history is derived from durable
  session events. "Model-visible means logged." Tool changes are
  capability-independent.
- **Turn/step lifecycle.** A turn is zero or more steps; a step is one model
  request plus its tools. Events include `turn/start`, `step/start`,
  `agent/pre-step`, `agent/request`, `llm/stream`, `tool/call`,
  `tools/pre-execute`, `tools/execute`, `tools/post-execute`, `tool/result`,
  `agent/turn-stopping`, `turn/end`.
- **Capability seams.** Service definition + provider + consumer. Swapping one
  provider changes the whole product without forking consumers.
- **Profiles and bundles.** A profile is an ordered composition of plugin
  layers; patches target rows by id. No privileged core to patch.
- **Guarded tool pipeline.** Scoped registry, pre/post hooks, cancellation, and
  durable results.

ORBIT should take the **discipline** (events, seams, reproducible model input),
not the whole product surface. DeepSeek's shell/filesystem/terminal providers are
out of scope for ORBIT.

### Hermes Agent (`main`)

- **Bounded agent loop.** Default 500 iterations; subagents 250; phase sequence
  with explicit retry/fallback/overflow/cancellation handling.
- **Persist-before-execute.** The assistant tool-call row is persisted before any
  side effect, so a restart sees the executed block.
- **Three prompt tiers.** Stable identity/tool guidance, context files, volatile
  memory/skills/timestamp. Frozen per turn; ephemeral layers only at API-call
  time.
- **Compaction.** Prune old tool results, summarize with
  `Goal / Progress / Key Decisions / Relevant Files / Next Steps / Critical
  Context`, keep recent turns verbatim, mark pruned skills for reload.
- **Memory.** Small frozen `MEMORY.md`/`USER.md` snapshots, exact-entry
  patching, explicit budget-deficit errors, injection checks, one external
  provider.
- **Skills.** `SKILL.md` progressive disclosure, `/learn`-style authoring,
  approval-gated writes, advisory linter, conditional fallback activation.
- **Subagents.** Fresh conversation, goal + context only, inherited toolsets
  clamped, depth budgets, background completion events.
- **Cron.** First-class agent jobs, self-contained prompts, per-job toolsets,
  `wakeAgent` pre-check, `[SILENT]` suppression.

ORBIT already implements the shape. The value now is in specific mechanisms, not
a rewrite.

---

## 3. Component comparison and decisions

| Capability | ORBIT today | DeepSeek pattern | Hermes pattern | Gap | Decision |
| --- | --- | --- | --- | --- | --- |
| Agent loop | Central `runAgentTurn`, max 6 AI rounds, deterministic first pass | Turn/step state machine with events | Bounded phases, retries, cancellation | No soft budget wrap-up; hard failure at cap | **Extend** loop with 80% wrap-up + one final text call |
| Durable execution | Task + event + attempt ledger | Model-visible session log | Persist tool call before side effect | Attempt row written only after execution | **Extend** with `beginAgentTaskAttempt` / `finishAgentTaskAttempt` |
| Tool registry | `AgentToolRegistry`, provenance, timeout | Scoped registry + guarded pipeline | Central registry + dispatch | No pre/post hooks at registry boundary | **Keep**; dispatcher is the single guarded boundary |
| Approvals | Exact binding, wait/resolve, policy, permission executor | `tools/pre-execute` waterfall | Dangerous-command approval | None material | **Keep**; do not bypass for skills or subagents |
| Verification | Envelope-based combine + provider-confirmed success | Durable tool results | Pre/post hooks | None material | **Keep** |
| Session log | `messages` + `agent_task_events` + audit chain | Append-only session events derived to model history | SQLite + session search | Two ledgers, not one event-sourced log | **Keep** for now; document mapping, avoid a risky rewrite |
| Prompt assembly | Tiered builder, 24k cap, fingerprint, frozen per turn | System prompt service | Three tiers, cache-aware | No compaction handoff; no delta-note channel | **Extend** with deterministic compaction |
| Context compression | None; history sliced to last 20 | Session log can be compacted | Structured summary + skill-pruned markers | Long chats can exceed token budget | **Add** local, deterministic compaction module |
| Memory | Scoped store + frozen Hermes snapshot + staged writes | Session-focused | Persistent `MEMORY.md`/`USER.md` | Memory write pinning exists; no exact-entry patch conflict check | **Keep**; add conflict check only if UI needs it |
| Skills | Data-only manifests, immutable versions, lifecycle, fallback gating | Extension capabilities | Self-improving `/learn`, approval gate | Agent cannot author a skill | **Add** `skill_propose` (disabled draft, human approval) |
| Skill lint | Strict parser only | — | Advisory linter | No soft warnings | **Add** `lintSkillManifest` warnings |
| Subagents | Runtime + grants + depth + verification | Subagent providers / Agent Teams | `delegate_task`, fresh child | Not model-callable | **Add** `delegate_task` tool over existing runtime |
| Scheduler | WorkManager schedules, leases, recovery | Jobs | Cron + `wakeAgent` + `[SILENT]` | No deterministic pre-check or silent suppression | **Defer**; Pulse already covers the notification path |
| Providers | Registry + fallback chain | LLM adapter seam | Multi-provider resolver | None material | **Keep** |
| MCP | Registry + gating | Tool registry integration | Dynamic tools | None material | **Keep**; no guest code from MCP |
| Plugins | Plugin platform + Cordis spine | Everything-is-a-plugin | Extensible registry | Cordis spine is observation-only, not the loop | **Keep**; do not build a second runtime |
| Tests | 168 Vitest + 30 RN suites | Extensive | ~25k tests | No prompt golden snapshots | **Defer** prompt fixtures to a follow-up |

### Explicitly rejected

- Terminal, browser automation, `execute_code`, scripts, inline shell.
- Python thread-pool concurrency and thread-based interrupts; RN has one JS
  thread. Use sequential awaits + `AbortController`.
- Network auxiliary-model compaction mid-turn; offline/latency/cost hazard.
- Default-free skill writes; ORBIT stays approval-by-default.
- Writable `SOUL.md` identity; injection surface.
- 500/250 iteration defaults and 10 concurrent children; mobile budgets are
  smaller.
- A second event-sourced session store; the current task ledger is sufficient
  for this phase.

---

## 4. Phase 2 — target architecture

ORBIT keeps one runtime and adds capability at documented seams.

```text
UI / Chat / Pulse / Widgets
        │
        ▼
Hybrid Agent Controller  ── task ledger, approvals, verification, budgets
        │
        ├── Context Engine
        │     ├── Hermes prompt builder (frozen per turn)
        │     ├── deterministic compaction (new)
        │     ├── memory snapshot + staged writes
        │     └── session search
        │
        ├── Capability Layer
        │     ├── tool registry (built-in / MCP / connections / plugins)
        │     ├── declarative skills + skill proposals (new)
        │     └── subagents + delegate_task (new)
        │
        └── Proactive Layer
              ├── scheduler / WorkManager
              ├── monitoring sources
              └── Pulse morning briefs

Cordis spine (session, tools, llm, mcp, agent)
  = live observation + future extension surface, not a second loop.
```

### Invariants

1. **No guest code.** Manifests and bundles are data. No field may name code,
   scripts, shell, JS, Python, WASM, or downloaded modules.
2. **Persist before side effect.** A tool attempt row exists before dispatch;
   the post-execution update closes it. Best-effort writes never block an
   approved action, but the durable intent is recorded when the DB is healthy.
3. **Exact-payload approval.** Approval binds task, step, tool, args, resource,
   policy version. Approval never survives a changed payload.
4. **Verification is provider-confirmed.** A reply alone is not success.
5. **Frozen prompt per turn.** Memory, skills, and timestamp are captured once;
   changes apply next turn.
6. **Bounded context.** Prompt cap plus deterministic compaction; no silent
   truncation without a visible summary.
7. **Data-only skills.** Skill execution expands declarative steps through the
   same permission/sandbox boundary as direct tool calls.
8. **Subagents cannot escalate.** Explicit grants, declared capabilities,
   depth clamp, verification, revocation.

### Event mapping

| Durable ORBIT event | DeepSeek analogue | Hermes analogue |
| --- | --- | --- |
| `turn_started` | `turn/start` | turn begin |
| `step_started` | `step/start` | iteration begin |
| `ai_request` | `agent/request` | API call |
| `ai_response` | `assistant/message` | response normalized |
| `tool_call` | `tool/call` | tool call persisted |
| `tool_result` | `tool/result` | tool result |
| `turn_ended` | `turn/end` | turn end |
| `budget.wrap_up` | — | 80% wrap-up notice |
| `context.compacted` | compaction summary | compression handoff |

Cordis events (`orbit/agent/*`, `orbit/tools/*`) stay live-observation only.

---

## 5. Phase 3 — file plan

| File | Change | Risk | Verification |
| --- | --- | --- | --- |
| `src/lib/hermes/context-compression.ts` | New deterministic compaction + summary builder | Low | Unit tests |
| `src/lib/hermes/index.ts` | Export compaction | Low | Typecheck |
| `src/lib/agent-runtime/budgets.ts` | Wrap-up ratio, notice, one-shot methods | Low | Unit tests |
| `src/lib/agent-runtime/task-manager.ts` | `beginAgentTaskAttempt`, `finishAgentTaskAttempt` | Medium | Unit tests + existing orchestrator tests |
| `src/lib/hybrid-agent/controller.ts` | Compaction, wrap-up, attempt lifecycle | Medium | Typecheck + existing runtime tests |
| `src/lib/subagents/delegate-tool.ts` | Model-facing delegation over existing runtime | Medium | Unit tests + grants tests |
| `src/lib/ai/tools.ts` | Register delegation and skill proposal | Low | Typecheck + harness tests |
| `src/lib/skills/proposals.ts` | Staged, disabled, integrity-checked proposals | Medium | Unit tests |
| `src/lib/skills/propose-tool.ts` | `skill_propose` tool | Low | Typecheck |
| `src/lib/skills/manifest.ts` | Advisory linter | Low | Unit tests |
| `src/app/(app)/settings/skills.tsx` | Approve/reject pending proposals | Low | Typecheck + Android export |
| `src/app/(app)/(tabs)/settings.tsx` | Skills settings entry | None | Typecheck |
| `docs/AI_ENGINE_AUDIT.md` | This audit | None | Review |
| `docs/HARNESS.md` | Correct the missing `dsh-app` claim | None | Review |

Deferred, intentionally:

- Prompt golden snapshots per surface (chat/notification/widget/cron).
- `wakeAgent` pre-check and `[SILENT]` suppression in WorkManager jobs.
- Exact-entry memory patch conflict checks.
- Delta-note channel for skills added mid-session.

---

## 6. Phase 4 — implemented in this change

1. **Deterministic context compaction.**
   `compactHistory()` keeps the newest 10 messages verbatim and inserts a
   bounded `Goal / Progress / Open requests` summary for older turns. It runs
   only when the history exceeds 32k characters, records
   `context.compacted`, and never calls a model or the network.

2. **Budget wrap-up.**
   `BudgetTracker.consumeWrapUp()` fires once at 80% of wall/tool/token/cost
   usage. The controller injects `BUDGET_WRAP_UP_NOTICE`, disables tools for
   one final call, and records `budget.wrap_up` instead of letting the next hard
   assert throw away completed work. The tracker enters grace mode for that
   call, so a final request or answer that crosses the wall/token ceiling still
   completes instead of throwing before the model can report back.

3. **Persist-before-execute attempts.**
   `beginAgentTaskAttempt()` writes a `running` row before dispatch;
   `finishAgentTaskAttempt()` closes the same row with status, duration,
   verification, and metadata. Dispatch errors close the row as failed. A
   failed pre-write falls back to the old post-execution record so a diagnostics
   failure cannot block an approved action.

4. **Model-facing `delegate_task`.**
   A thin tool over `runSubagentTask()`: self-contained instruction, explicit
   requested tools, declared-capability clamping, depth 1, 8-tool/120s budget,
   child verification surfaced truthfully, and nested delegation refused.

5. **Agent-authored skill proposals.**
   `skill_propose` stages a disabled `skills` row plus an immutable
   `skill_versions` row with source `agent_proposed`. Only IDs prefixed
   `skill_agent_`, no auto-load, bounded manifest, strict parser. Approval uses
   the existing verified `activateSkillVersion()` path; rejection deletes only
   the pending proposal. Settings → Skills lists pending and active
   agent-authored skills, shows linter notes, and provides explicit
   approve/reject actions, so a proposal is never stranded without a user
   surface.

6. **Skill linter warnings.**
   `lintSkillManifest()` reports auto-load, duplicate capability, id prefix,
   oversized manifest/description, too many capabilities, and too many steps.
   Warnings are returned to the agent; they never block a proposal.

---

## 7. Phase 5 — verification

Commands were run from the repository root.

```bash
npx tsc --noEmit
npx expo lint
npx vitest run
npx jest --runInBand
npx expo export --platform android --no-bytecode
```

Results:

| Check | Result |
| --- | --- |
| TypeScript | Pass, no errors |
| Expo lint | 0 errors, 5 pre-existing warnings in `src/lib/chat-transaction.regression.test.ts` |
| Vitest | 144 files passed, 992 tests passed |
| React Native Jest | 30 suites passed, 212 tests passed |
| Android export | Pass; one Android bundle (6.8 MB) written to `dist/` |

The new focused suites cover compaction, budget wrap-up, attempt lifecycle,
skill proposals, and delegation argument/verification behavior. Existing
orchestrator, dispatcher, task-ledger, grants, and harness suites were not
modified and remain green.

---

## 8. Follow-ups after this phase

Completed:

- **Prompt fixtures.** `src/lib/hermes/prompt-fixtures.test.ts` commits the
  chat and scheduled-run prompt contracts (tier order, fingerprint, snapshot id,
  bounded length and system hash). Any prompt drift fails Vitest.
- **Scheduled wake pre-check and `[SILENT]`.** A schedule may set
  `wake: { type: 'monitor-open-items', source? }`; `shouldWakeScheduledRun()`
  skips the model when no monitoring item is open. A verified reply starting
  with `[SILENT]` records `delivery.suppressed` and sends no review
  notification. The monitoring AI note treats `[SILENT]` as no note while the
  deterministic brief is unchanged.
- **Skill proposal history and rollback.** `skill_lifecycle_events` (v26)
  records proposed/approved/rejected/enabled/disabled/rolled_back decisions
  even after a rejected proposal row is deleted. Settings → Skills can pause,
  re-enable, and roll an active agent skill back to its previous immutable
  version.

Still deferred:

- Exact-entry memory patch conflict checks. The current memory tools expose
  remember/recall/forget only, so there is no patch surface to guard.
- A single event-sourced session log. Keep the current two-ledger split unless
  it becomes a demonstrated correctness problem.
