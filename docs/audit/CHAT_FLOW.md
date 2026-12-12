# Chat flow audit (input -> output)

Status: **audit only, awaiting approval**. No code changed.
Files: `src/features/chat/ui/AgentChatView.tsx` (line numbers from current `main`, `9db78c0`).
`runAgent`, approvals, policy, sandbox and canonical task states are out of scope and unchanged.

## 1. Pipeline

1. **Entry points**
   - Sidebar "Start a new chat" -> `chatLink({ n: 1 })` (`AppSidebar.tsx`).
   - Header compose icon -> `startNewChat()` (`AgentChatView.tsx:1901`), also `:2115`, `:2140`.
   - `ChatOptionsMenu` "New chat" / "Chat history", `ChatHistoryPanel` `onNew` (`ChatHistoryPanel.tsx:191`), channel routes, and `?c=` / `?n=` / `?h=` params.
2. **Screen state**: `activeIdRef` + `activeId` (`:423`, `:435`), `conversations` (`:434`), `messages` (`:436`). `load()` runs on every focus (`:1196-1200`).
3. **Nav effect**: `c` param validated then opened (`:1252-1277`), `n` param creates a chat (`:1284-1308`), `h` opens history.
4. **Send**: Composer -> `useChatTurn.runTurn` -> persist user message -> controller -> `saveAssistant` (3 attempts) -> `persistMessages` -> `onMessagesChanged` + `onConversationsRefreshed`.
5. **Render**: `rows` from `messages` (`:835`) -> `FlatList`.

## 2. Where state can go stale

| # | Site | Stale source | Effect |
| --- | --- | --- | --- |
| S1 | `load()` `setMessages` `:1179` | `activeIdRef` read at `:1163`, awaited, then applied unconditionally | Old chat's messages can overwrite a new blank chat or another chat |
| S2 | `load()` `:1111` | Runs on focus with no `isSending` guard | Can replace a streaming turn's messages |
| S3 | `load()` `:1169-1175` | Re-picks "most recent with messages" when the active id is not in the 50-row list | Leaves a new blank chat for an old one |
| S4 | `selectConversation` `:1705-1709` | Id set, then `await listMessages`, then `setMessages` with no guard | A second switch can be overwritten by the first |
| S5 | `removeConversation` `:1739-1742` | `await listMessages` applied without a guard | Same class |
| S6 | Nav `c` branch `:1252-1277` | **Already guarded** (`live()` + `getConversation` before binding) | Fixed in an earlier change |
| S7 | Nav `n` branch `:1284-1308` | `live()` guards present, but reuses an existing blank chat by `messageCount === 0 && title === 'New chat'` from the list | Can reuse a chat that is not actually blank |
| S8 | `startNewChat` `:1670-1676` | `conversations` list state (messageCount, title) | Wrong "already new" decision |
| S9 | 50-row list limit (`:1127`, `:1286`, `:1729`, `:504`) | Active chat can fall out of the list | Triggers S3 |
| S10 | Composer/attachments on switch `:1691-1715` | No `setAttachments([])`, no scroll reset | Attachments/scroll leak between chats |
| S11 | Welcome insertion `:1141-1161` | Creates a chat when the list is empty, during `load()` | Can race a New chat |

## 3. Bugs confirmed (file:line, confidence)

- **B1 - confirmed, high.** `setMessages` at `:1179` has no request token / active-id check; `load()` has no `isSending` guard (`:1111-1194`). `selectConversation` (`:1709`) and `removeConversation` (`:1742`) share the defect. Fix: F1/F2.
- **B2 - confirmed, high.** `:1169-1175` re-picks `list.find(item => item.messageCount > 0)` whenever the active id is missing from the list (list capped at 50). Fix: F2.
- **B3 - confirmed, high.** `:1670-1676`: `!current` is treated as "already new" and stale `messageCount`/`title` drive the decision; shows `ALREADY_NEW_CHAT_MESSAGE` (`:167`). Fix: F3.
- **B4 - confirmed, medium.** `:1662-1664` silently returns while `isSending`. Fix: F4.
- **B5 - confirmed, medium.** Header compose `:1901` calls `startNewChat`, which sets `CHANNEL_SINGLE_THREAD_MESSAGE` (`:1656-1660`, `:165`). Fix: F5.
- **B6 - already fixed in main.** The `c` branch validates with `store.getConversation` before `activeIdRef` is set (`:1256-1265`). Remaining risk: the `h` branch and the `n` reuse (S7) were not validated against the DB.

## 4. New findings (same class)

- **N1:** `load()` can overwrite a streaming turn (S2) - same root as B1 but a distinct symptom.
- **N2:** Attachments are not reset when switching conversations (`selectConversation` `:1691-1715`), only on send/new (`:913-914`, `:623-624`). Draft text is per conversation (`useChatDraft` at `:472`), attachments are not.
- **N3:** Scroll position is not reset on switch.
- **N4:** `removeConversation` loads messages without a staleness guard (`:1742`).
- **N5:** `?h` history branch and `ChatHistoryPanel` `onNew` reach the same unguarded `startNewChat`.
- **N6:** `conversations` is refreshed only through `onConversationsRefreshed`; after a failed assistant save it can stay stale (relates to F7).

## 5. Proposed fixes (F1-F8, as approved in your brief)

- **F1** one `useConversationState` reducer/hook owning `activeId`, `messages`, `conversations`; every async load carries a monotonically increasing token applied only when token + active id still match; unmount/focus invalidates.
- **F2** focus `load()` only refreshes the list; it never changes the active conversation or messages when one is active and valid, and never touches messages while sending. Initial pick happens once per mount/agent scope when no explicit param exists.
- **F3** New chat always ends in a blank chat; blankness from a DB message-count query, never UI state; reuse a blank chat only if it is the most recent and the DB confirms zero; missing current = create; remove the `ALREADY_NEW_CHAT` error.
- **F4** New chat while running: confirm "A reply is running. Stop it and start a new chat?" -> Stop & New chat (existing abort path) / Cancel.
- **F5** Channel compose icon opens `/chat?n=1&t=<stamp>`; the single-thread rule stays inside the channel.
- **F6** Validate `?c=` against user + agent scope, else fall back with a notice (partially done).
- **F7** Refresh the list from the DB after every persisted message, including a failed assistant save.
- **F8** Reset on every switch: attachments, turn state, pending errors, welcome state, scroll (drafts stay per conversation).

## 6. Not verified / notes

- `?h` history behavior and `TabletContextPanel` were not fully read; no separate New chat path was found in `TabletContextPanel` (the brief mentioned one).
- The 50-row list cap is a product decision; the audit treats it as a trigger for B2 rather than a bug on its own.
- No device available: the audit is source-level only.
