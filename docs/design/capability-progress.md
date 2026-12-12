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

B2 is the data batch: small read-only tools that work through data the person
shares, packaged together as the `orbit.data-toolkit` plugin (P01).

| Item | Capability (engine) | UX in this batch | Status | PR |
| --- | --- | --- | --- | --- |
| T17 | `json_transform` — tidy, reformat or pick fields out of JSON text | `DataToolkitToolRow` "Reshape JSON" with `RiskBadge` "Read-only", one plain line, and a spoken row label; `DataToolkitRunCard` for the run states | UX ready | pending |
| T18 | `table_summarize` — turn rows into a short summary with counts and totals | `DataToolkitToolRow` "Summarize a table", same read-only badge and label; `DataToolkitRunCard` for the run states | UX ready | pending |
| T19 | `dedupe_compare` — find repeated rows or compare two lists | `DataToolkitToolRow` "Find duplicates", same read-only badge and label; `DataToolkitRunCard` for the run states | UX ready | pending |
| T20 | `date_time_math` — add or subtract dates, durations and time zones | `DataToolkitToolRow` "Work out dates", same read-only badge and label; `DataToolkitRunCard` for the run states | UX ready | pending |
| P01 | `orbit.data-toolkit` plugin hosting T17-T20 | `DataToolkitToolList`: four rows, one Read-only badge each, `PermissionExplainer` for the data scope, calm empty state; no new screen | UX ready | pending |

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

### B2: Data Toolkit

- `DataToolkitToolList` / `DataToolkitToolRow` take their catalog from
  `DATA_TOOLKIT_TOOLS` (`id`, plain `name`, one-line `description`, icon). A row
  with `onPress` is one accessible button (`selected` state); without it the row
  is static text. Every row carries `RiskBadge` "Read-only", and the spoken label
  repeats it ("Read-only; nothing changes.") so the badge is never the only
  signal. The list ends with one `PermissionExplainer` line.
- `DataToolkitRunCard` takes `tool`, `effect`, `state`, `result`,
  `successMessage`, `errorMessage`, `onRun`, `onRetry`, `onClose`. `effect` is
  exact and caller-owned (e.g. "Reads the JSON you paste and returns a reshaped
  copy. Nothing is saved or sent."). Busy disables both actions and announces
  "Working through your data"; the error state keeps the effect line and turns
  the primary action into Retry; success shows the result as selectable code.
  `DataToolkitRunEmpty` reuses `EmptyState`.
- Data processing maps onto the UI `PermissionScope` `'read-files'` in the
  feature layer: the explainer says Orbit can look at shared files but cannot
  change them. Never pass a raw tool name to `PermissionExplainer`.

## Tests

- `src/shared/ui/RiskBadge.rn.test.tsx`
- `src/shared/ui/PermissionExplainer.rn.test.tsx`
- `src/features/chat/ui/actions/ApprovalPromptCard.rn.test.tsx`
- `src/features/chat/ui/friendly-step.test.ts` (extended with the B1 and B2 tool labels)
- `src/features/plugins/ui/DataToolkitTools.rn.test.tsx`
- `src/features/plugins/ui/DataToolkitRunCard.rn.test.tsx`
