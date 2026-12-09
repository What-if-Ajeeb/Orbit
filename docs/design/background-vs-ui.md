# Background work vs. user-facing UI - audit

Status: **awaiting approval**. Step 0 only; no code changed.

Rule applied: the user sees only **Needs input**, **Ready/Done**, **Couldn't finish** and one
calm **Working** indicator. Everything else is silent (no toast, spinner, banner or badge) and
goes to the activity log instead. Safety surfaces (approvals, permission prompts, the
append-only journal) are never removed - only their display changes.

Code read for this audit: `engine/safety/{types,activity}.ts`,
`engine/permissions/manager.ts`, `features/chat/ui/{AgentChatView,AgentActivityTimeline,ToolStatusList,ThinkingIndicator,ChatBubble}.tsx`,
`engine/hybrid-agent/{controller,context-engine,audit,recovery,verification,risk-controller}.ts`,
`engine/hermes/{context-compression,memory-write-store}.ts`, `engine/memory/store.ts`,
`engine/chat/chat-store.ts`, `engine/agent-runtime/{scheduler,background-task-runtime}.ts`,
`engine/monitoring/{worker,brief,notifications}.ts`, `lib/{telemetry,notifications}.ts`,
`features/settings/ui/SettingsTabScreen.tsx`, `features/navigation/ui/AppSidebar.tsx`.

## Audit table

| Operation | Where it runs | Blocks UI or send? | Visible in UI today? | Decision | Reason |
| --- | --- | --- | --- | --- | --- |
| Activity/audit journal write (`ActivityStore.append`, hash-chained) | Send path (permission manager, awaited DB insert) | No (small awaited write) | Yes - `AgentActivityTimeline` in the chat footer; `/permissions?tab=activity` | **Silent in chat; stay visible in Settings > Advanced > Activity log** | It is audit, not a user outcome. The record is still written for every action. |
| `AgentActivityTimeline` display | Chat list footer (`AgentChatView` line ~1463) | No | Yes | **Remove from chat** | Mechanics. The same data stays in the activity log screen. |
| Live tool summaries (`ToolStatusList`) | While sending (`AgentChatView` ~1462) and inside `ChatBubble` for stored tool traces | No | Yes | **Hidden by default**; after a turn one muted "Worked for 12s, 3 steps" line that expands on tap | Power-user detail, not an outcome. |
| `ThinkingIndicator` | While a turn streams | No | Yes | **Keep as the one "Working" indicator** with a friendly step ("Drafting the email"), never tool names | The only allowed working signal. |
| Memory writes / staged memory (`MemoryStore`, `hermes/memory-write-store`, legacy import) | Send path and tool calls (DB writes) | No | Only as tool traces | **Silent**; failures to the activity log | Background bookkeeping. |
| Chat title generation | Synchronous in `chat-store` from the first user message (`cleanTitle`); no AI call found | No | The title in the header | **Stay visible as the conversation title** | It is the conversation's name (an outcome), not a job to report. No spinner. |
| Follow-up suggestions | Derived in `AgentChatView` (~823 `statusFollowUps`) from the status overview; no AI call | No | Yes, under the latest reply | **Keep only on the empty state and the latest reply** (already the behavior) | Helpful after the answer; noise when repeated on old messages. |
| Context compaction (`compactContext` -> `compactHistory`) | Send path inside the controller (~1076) before the request | Briefly (CPU) | No | **Silent**; duration to the activity log | Internal optimization. |
| Hybrid audit events (`recordHybridEvent`, hash chain) | Send path after each capability | No | Via `/permissions?tab=audit` | **Silent in chat; activity log only** | Audit. |
| Hybrid recovery (requeue interrupted tasks) | Background runtime: app start + WorkManager recovery task (`scheduler.ts`) | No | Indirectly through Tasks statuses | **Silent; the outcome appears in Tasks** | Recovery is not something the user acts on. |
| Hybrid verification | Send path after tool rounds | No | Task verification reasons in review | **Surface only the outcome** ("Ready for review" / "Couldn't finish") | The user needs the result, not the verifier. |
| Risk controller / policy | Send path before execution | Yes by design when approval is needed | Approval cards, permission dialogs | **Keep consent visible** (Send / Not now) | Safety. Unchanged. |
| MCP tool sync / statuses | On demand (`refreshMcpTools`) and when opening settings | No | MCP settings screen; server card | **Surface only when the user must act** (needs permission / could not connect) | No periodic health check exists in code; nothing to silence. |
| Connection health (Google/Slack) | On demand from the connections screens | No | Connections screens | **Stay in Connections** | Not part of the chat surface. |
| Orbit monitoring scan | Background: `monitoring/worker.ts` on the configured interval | No | Monitoring screen, brief message | **Silent except the brief / needs-input outcome** | Background source checks. |
| Morning brief | Generated on schedule (`monitoring/brief.ts`) | No | Delivered as one message/notification | **Surface as one message when ready** | It is an outcome. |
| Telemetry writes (`src/lib/telemetry.ts`, still at its pre-migration path) | Inline DB writes on agent events | No | `/telemetry` screen | **Silent** | Diagnostics. |
| Notification scheduling (`notifyTaskReadyForReview`, `monitoring/notifications.ts`) | After task/channel events | No | OS notifications | **Only Needs input / Done / Couldn't finish**, grouped per task, quiet hours respected | Attention must match the three user states. Quiet hours for task notifications still need a setting - see open questions. |
| Screens `harness`, `telemetry`, `policy`, `events`, `tool-permissions` | Route screens | No | `telemetry`/`events`/`tool-permissions` linked from Settings; `harness`/`policy` only by deep link | **Settings > Advanced behind a Developer mode toggle (off by default)**; routes keep working | Developer/diagnostic surfaces, not daily UI. |

## Status vocabulary - one pure `userFacingStatus()`

| Activity status | User state | Shown as |
| --- | --- | --- |
| `running` | Working | "Working on it..." + friendly step |
| `pending` | Working (Needs input when it is a permission request) | calm indicator / approval card |
| `approved` | *internal only* (approved, awaiting execution) | nothing |
| `success` | Done | silent unless it is the final result ("Ready for review") |
| `denied` | Needs permission | explicit action card |
| `failed` | Couldn't finish | one plain sentence + Retry |
| `cancelled` | Silent | nothing |
| `stopped` | Silent | nothing |
| `blocked` | Needs permission | explicit action card |
| `unknown` | *internal only*; reconciled silently, surfaced after ~30 s | "Couldn't confirm - Check and retry" |
| `restored` | *internal only* | nothing |

Raw errors, stack traces and tool names never reach the UI.

## Required changes (implementation plan, not done yet)

1. `feat/quiet-ui-chat`: `userFacingStatus()` + tests for all 11 statuses; remove `AgentActivityTimeline` from chat; hide `ToolStatusList` by default (one expandable muted summary after a turn); friendly step labels in `ThinkingIndicator`; header badge counts only Needs input, running = quiet dot.
2. `feat/quiet-ui-background`: move memory, title, follow-ups, compaction, health, telemetry and audit work after the response render through `background-task-runtime` (or `InteractionManager.runAfterInteractions`), debounced, cancellable, idempotent, retried with backoff; failures logged, never toasted. Notifications limited to the three states.
3. `feat/quiet-ui-advanced-screens`: Developer mode toggle in Settings > Advanced; move harness/telemetry/policy/events/tool-permissions there; keep routes.

## Verification plan

Unit tests for the 11-status mapping, for the removed timeline, the hidden tool list, the badge count and the Developer-mode gate; the existing journal/approval regression tests must stay green. Performance: send -> first token and JS frame drops before/after with the Perf Monitor on an Android device. Plus the usual `tsc`, lint, Vitest, Jest, Android export and `arch:check`.

## Open questions

1. Quiet hours for task notifications: is there an existing setting to reuse, or should the default be "no notifications 22:00-07:00" (a new setting)?
2. Developer mode: a plain local toggle in Settings (recommended, no new data model) or tied to an existing debug flag?
3. Should the "Worked for 12s, 3 steps" summary be persisted with the message or recomputed from the event list?

## Approved decisions (final)

1. **Quiet hours**: no new setting. Two Android notification channels - "Needs your input" (high) and "Task updates" (default) - so system DND/channel settings apply. Notify only for Needs input and Done/Couldn't finish.
2. **Developer mode**: a plain local toggle in Settings > Advanced, off by default, no new data model. Deep links to `harness`/`policy` keep working regardless.
3. **"Worked for Ns, M steps"**: recomputed from the tool-event list, never persisted; with missing timestamps show only "M steps".
4. **Context compaction stays in the send path** and is not moved or changed. Its duration is not instrumented today; adding timing there would be a send-path code change outside this task, so it is recorded as a follow-up in the perf notes.
5. No invented background work: title generation and periodic health checks do not exist and are not added.
