# Chat thread redesign - spec

Status: **awaiting approval. No code written.**
Reference images were not attached to this conversation; the spec follows the written
brief and the current source. Orbit's own mark and copy are used throughout.

Current files: `features/chat/ui/{ChatBubble,ThinkingIndicator,Composer,AgentChatView}.tsx`,
`features/chat/ui/actions/{EmailCard,AgentActionCard,MeetingCard}.tsx`,
`features/chat/ui/quiet-ui.guard.test.ts`. `ArtifactCard` is a local component in
`ChatBubble.tsx:42` (props at `:37`), rendered at `:336`.

## Principles

Calm and grouped: the thread reads like a conversation, not a log. Short replies are
bubbles; long or structured work is a document. Internal mechanics never appear.
One morphing control replaces mode switches.

## Before / after

| # | Before | After |
| --- | --- | --- |
| 1 | Assistant replies are prefixed with a Brand icon + "ORBIT"; `ThinkingIndicator` renders the Brand + "ORBIT" too. | No logo or name on each reply. An accessibility label carries the meaning: `Orbit said: <first 80 chars>`. `ThinkingIndicator` loses the Brand/name as well. |
| 2 | Every message is the same full-width block (`ChatBubble`). | **Short** assistant replies = soft `surfaceAlt` bubble, large radius. **Long or structured** replies = full-width document text, no bubble. Rule in one pure function (below). |
| 3 | User messages use the existing full-width style. | `accentSoft` bubble, no border, right aligned, max width ~80%, small radius on the sender-side bottom corner. |
| 4 | Messages are individual rows with uniform spacing. | Consecutive messages from the same sender within **2 minutes** form a run: **4dp** gap and tight inner corners (full radius only on the run's outer corners). `groupMessages()` pure function + tests. |
| 5 | No per-message timestamp today. | No per-message timestamps. A centered muted separator ("Today 5:48 AM") only when the gap is **> 15 min** or the day changes. Long-press shows the exact time. |
| 6 | No context on messages. | A small chip above a run when the message belongs to a task/channel/project ("Series A deck"); tapping opens it. Rendered only when the data exists. |
| 7 | `ThinkingIndicator` is a standalone row with logo + label + dots + optional status. | A small 3-dot bubble at the position of the next assistant message (no logo, no label). After ~3 s the friendly step text (`friendly-step.ts`) appears under it as muted text. Reduced motion: static dots. |
| 8 | Quiet-UI rules are enforced by `quiet-ui.guard.test.ts` (no timeline, no live tool list, no count badge). | Same rules kept; the guard is updated for the new components (no tool names, `TurnWorkSummary` stays collapsed, follow-ups only after the latest reply, Copy/Retry only on the last reply). |

## The two pure rules

```ts
// bubble vs document
type MessagePresentation = 'bubble' | 'document';
function presentationFor(message: ChatMessage): MessagePresentation
// document when: has a code block, a markdown table, a list with >= 6 items,
// or content length > 600 chars; otherwise bubble.
// Non-text messages (structured/artifact/action cards) keep their own renderer.

// grouping
type MessageRun = { sender: 'user' | 'assistant' | 'other'; messages: ChatMessage[] };
function groupMessages(messages: ChatMessage[]): MessageRun[]
// a new run starts when the sender changes or createdAt - previous.createdAt > 120_000
```

Both get table-driven tests including the boundaries (600/601 chars, exactly 120 s,
day change, 15 min separator).

## Data each new element needs

| Element | Data | Source |
| --- | --- | --- |
| Time separator | `message.createdAt` | already on `ChatMessage` |
| Context chip | task title / channel name / project label for the conversation | from the existing channel/task stores; **render nothing if absent** (no invention) |
| Typing step text | latest tool event's `toolName` -> `friendlyStepLabel` | existing `friendly-step.ts` |
| Output card preview | `ArtifactRef` (id, type, title, version) + artifact detail | existing `ArtifactStore` |
| "Updated" line | artifact `updatedAt` | existing store |
| Pin | **unknown** - see open questions | - |
| Needs-your-eye line | an existing review note on the agent result | only if the result already provides it |

## Approved answers (source of truth)

1. **Artifact pin**: grep first for an existing pin mechanism. If none, PR3 ships WITHOUT the pin and "artifact pin" becomes a separate follow-up (new field + migration + product decision). No UI-only fake pin.
2. **"Updated" line**: < 1 min "Updated just now"; < 60 min "Updated N min ago"; today "Updated 5:48 AM"; yesterday "Updated yesterday"; within 7 days "Updated Mon 5:48 AM"; older "Updated 12 Dec".
3. **Context chip**: ONE chip, priority task > channel > project; hidden when the user is already inside that task's own detail thread.
4. **Separators**: device locale + 12/24h setting ("Today 5:48 AM", "Yesterday 5:48 PM", "Mon 5:48 AM", "12 Dec, 5:48 AM"). Tests use a fixed clock and locale.
5. **Reference in words (source of truth, layout/feel only - no brand text or logo):**
   - Assistant: soft gray rounded bubbles, stacked in a run with a tight gap and small inner corner radius; no name above.
   - A small context chip (icon + short title, e.g. "Series A deck") above the first bubble of a run.
   - Output card under the bubbles: preview thumbnail on top (small bar chart for data, first lines for a doc), then the title in semibold, muted "Updated 5:48 AM", a pin icon button on the right and a chevron; hairline border, radius ~16-20.
   - Typing: a small gray bubble with three dots.
   - User: soft terracotta/peach bubble on the right, rounded, one smaller sender-side corner, no border.
   - Composer: rounded pill, "+" left, placeholder "Message", mic icon, ONE round dark button at the far right (waveform when empty, arrow with text); disclaimer above in our own wording.
   - Approval/email card: header row with an envelope icon, "Email", copy and edit icon buttons; "To:" and "Subject:" rows separated by hairlines; body; attachment chip (icon, name, size right); two equal-height buttons "Not now" (outlined) and a dark filled primary ("Send"); radius ~20.
   - Chat header: back button, a pill with the task title and its status line below, and a "..." button.

## Open questions

Resolved by the answers above (pin pending a grep; updated format, chip priority, separator format and the verbal reference are all decided).

## PR split and tests

- **PR1 `feat/chat-bubbles`**: items 1-8. Tests: `presentationFor`, `groupMessages`, separators, typing indicator; update `ChatBubble`/`AgentChatView` tests deliberately and the quiet-UI guard.
- **PR2 `feat/chat-composer`**: `+` (AddToChatSheet) left, "Message" pill, ONE morphing button (voice -> send -> stop) with per-state a11y labels, mic removed; mentions, attachments and slash hints kept; reduced-motion-safe transition. Tests: the three button states.
- **PR3 `feat/chat-output-card`**: ArtifactCard upgrade (preview by type, static chart from declarative data, title, updated line, pin pending, chevron, states: deleted / loading skeleton / error; needs-your-eye only from real data).
- **PR4 `feat/chat-approval-polish`**: align EmailCard / MeetingCard / AgentActionCard (header, To/Subject/body, attachment chip, exact-effect line, Not now + named primary + Edit, busy, success + Undo, error + Retry, AI note) and the task header pill. I will first report which parts already exist.

Every PR: rebase on main, never touch main, run `tsc`, lint, Vitest, Jest, Android export, `arch:check`; AgentChatView must not grow (new row components in their own memoized files), with a scroll-jank before/after note.
