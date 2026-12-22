# Chat conversation manager

Status: **shipped** (PR #237 model, #238 switcher, this PR wiring).

The chat header is one `ChatTopBar` fed by `chatHeaderModel` and the screen
projection in `thread/chatHeaderFor.ts`. Left control is scope (`Open menu`) or
`Back to tasks`; the center pill is the conversation; the overflow is the chat
or task menu.

## Where the legacy header capabilities went

| Legacy (`AgentChatHeader` / `ChatChannelsBar`) | Now |
| --- | --- |
| Sidebar button | `ChatTopBar` left action (`Open menu`) |
| Title + agent/model subtitle (tap = model settings) | Pill title; model settings in the chat menu and the switcher's agent/model row |
| New chat button | Chat menu -> New chat |
| History button (+ running dot) | Chat menu -> Chat history; running/attention dot on the overflow; recent rows in the switcher |
| Chat options | Overflow button -> `ChatOptionsMenu` |
| Channel binding chip | Channel subtitle (`Channel · <name>`) + Open `<plugin>` in the chat menu when it has a route |
| Channel chips, long-press actions, edit, archive, reorder | `ConversationSwitcherSheet` (select, long-press actions, New channel) |
| Agent channels section (agent screen) | Channel rows in the switcher fall back to their stored digest |
| Scope redirect on the main chat | `hooks/useScopeChatRedirect.ts`, same once-per-scope behaviour |
| AI-not-connected and creator-mode banners | Unchanged, rendered under the bar by `ChatModeBanners` |

## Decisions

- Channel threads hide recent history in the switcher: a channel keeps one
  conversation, and selecting another would only raise the single-thread error.
- Task detail keeps its back/title/status/menu header through the `task`
  context; the pill opens the task menu rather than the switcher.
- The bar and the switcher dots read background work from the existing
  agent-task store through `activitySelector.ts` + `useChatActivity.ts`: the
  open conversation is removed first, so the current chat never dots itself.
  Attention (coral) means needs input or unread; running (muted) means only
  background work. Per-channel rows use the same selector.
- The selector keeps the previous result object when the selected values do not
  change, and the bar's friendly step is throttled to one update per 1.5 s, so
  a streaming reply does not repaint the bar or the sheet per token.
- No schema or dependency changes. `AgentChatView.tsx` stays a 12-line
  composition.
