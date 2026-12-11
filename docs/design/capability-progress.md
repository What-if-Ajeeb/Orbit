# Capability progress

Status of the capability batches. Each row is owned by the batch's engine and
UX work streams; the PR cell stays `pending` until the batch lands.

B1 is the guardrail batch: checks that inspect what Orbit is about to trust, and
holds that pause a turn until the person decides.

| Item | Capability (engine) | UX in this batch | Status | PR |
| --- | --- | --- | --- | --- |
| T07 | `untrusted_content_check` — read-only scan of untrusted text; returns a clean / suspicious / hostile verdict with masked findings | `RiskBadge` "Read-only" (icon + text, spoken label) | UX ready | pending |
| T08 | `outbound_hold` — stages an outgoing message locally with a delay and an Undo window; never sends | `ApprovalPromptCard` for `outbound_hold`: named hold action, "Not now", exact-effect line, busy / success + Undo / error + Retry | UX ready | pending |
| T09 | `sensitive_check` — read-only secret / PII / payment scan with masked findings | `RiskBadge` "Read-only" plus `PermissionExplainer` one-liners for the follow-up action | UX ready | pending |
| T25 | `task_wait` — durable wait for a time, event or approval in the existing scheduler | No new screen: tool rows read "Waiting for the task"; the existing task rows and `ToolStatusList` show waiting / running; a wait never executes anything | No new UI | pending |
| T35 | `ask_user` — one structured question with up to 8 choices and optional free text | `ApprovalPromptCard` for `ask_user`: question + context, single-choice answers, free-text slot, "Answer", "Not now", same state machine | UX ready | pending |

## UI contracts

The cards are presentational, so the engine side stays free to shape the tool
result:

- `RiskBadge` takes `level: 'read-only' | 'asks-first'`. Use `read-only` for
  local reads (`untrusted_content_check`, `sensitive_check`, `ask_user`) and
  `asks-first` for anything with an effect (`outbound_hold`, `task_wait`).
- `PermissionExplainer` takes a UI `PermissionScope` (for example
  `'read-files'`, `'send-messages'`, `'other'`). Map engine permission
  categories onto it in the feature layer; never pass a raw tool name.
- `ApprovalPromptCard` takes `kind: 'ask_user' | 'outbound_hold'`, `title`,
  `message`, `effect`, `primaryLabel`, and the callbacks. `state` drives the
  busy / success / error UI; `choices` + `selectedChoiceId` drive the answer
  options; `children` holds a free-text input when `ask_user` allows one.
  `ApprovalPromptEmpty` covers "nothing pending".
- Primary labels are caller-owned and must say what happens:
  `ask_user` → "Answer"; `outbound_hold` → "Hold message" (or a countdown such
  as "Send in 10s" only if a real send pipeline exists). The effect line must
  match the engine's truth: `outbound_hold` never sends.

## Tests

- `src/shared/ui/RiskBadge.rn.test.tsx`
- `src/shared/ui/PermissionExplainer.rn.test.tsx`
- `src/features/chat/ui/actions/ApprovalPromptCard.rn.test.tsx`
- `src/features/chat/ui/friendly-step.test.ts` (extended with the B1 tool labels)
