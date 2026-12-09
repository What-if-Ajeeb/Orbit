# UI refresh spec (Home, drawer, chat, tasks) - proposal

Status: **awaiting approval**. No code written yet.
Reference images A/B and Current 1-3 were not attached to this conversation. The
"before" column comes from the source; the "after" column from the written brief.
Orbit's own logo and copy are used throughout; no third-party branding is reproduced.

Files inspected: `features/home/ui/HomeScreen.tsx`, `features/navigation/ui/AppSidebar.tsx`,
`features/chat/ui/{AgentChatView,Composer,MessageActions,FollowUpSuggestions,ChatChannelsBar,ChatOptionsMenu,ChatHistoryPanel}.tsx`,
`features/navigation/ui/BottomNavigation.tsx`, `features/tasks/ui/{TaskGroupSection,AgentTaskRow,TaskPulse}.tsx`,
`features/chat/ui/actions/{AgentActionCard,EmailCard,MeetingCard}.tsx`, `shared/ui/StatusPill.tsx`, `shared/theme/{theme,context}.ts`.

## 0. Typography audit (all screens)

Measured: **1,189** `<Text>`/`<TextInput>` elements across **121** files, but only **36** files
mention `fontFamily`. Root cause in the tokens: `typography.display/title/section/overline/code`
have **no `fontFamily`**, so headings silently use the phone's system font while
`body/bodySmall/caption/button` use Inter. There is no shared Text component.

| Before | After |
| --- | --- |
| Mixed Inter + system font; headings not serif. | Every `typography` token declares an explicit `fontFamily`: headings (`display/title/section`) = `fonts.serif`, body/caption/button = Inter, `overline/code` = explicit sans/mono. |
| Ad-hoc `<Text style={...}>` everywhere. | New `shared/ui/AppText` with `variant` (typography key) + `tone` (theme color). New and touched screens use it; untouched screens keep working through the fixed tokens. |
| No guard. | Unit test: every typography token has a `fontFamily`; no screen may add a raw hex color (ESLint rule where feasible). |

Device check with a custom system font: **not possible in this environment** (no emulator), reported in the PR.

## Top bar (all screens)

| Before | After |
| --- | --- |
| Each screen builds its own row; 30 files import `SidebarButton`. Tasks has a bell; Chat has "New chat" + history + title. No avatar. | One `AppTopBar` with two variants. **Root** (Home, Tasks, Chats): 52-56dp, safe-area aware, round menu left, centered 52dp Orbit mark (tap = scroll to top / Home), avatar right opening an account sheet (profile, settings). **Detail**: back, title pill (title + status dot + text; tap = details sheet with agent/model/channel), "..." menu with a coral dot when tasks are running. "New chat" and "History/Activity" move into that menu. |
| Bell in the Tasks bar. | Bell removed from bars. Attention is a count badge on the Tasks bottom-nav tab; approvals rely on push notifications (existing notification infrastructure; no new logic). |
| Icon targets vary, some with hitSlop only. | Every icon button >= 44dp with a label ("Open menu", "Account", "Back", "More options, 2 tasks running"). |

## 1. Home

| Before | After |
| --- | --- |
| Greeting + sub-greeting, then a **Master Agent** card, a monitoring card, a **4-button grid** (Add task, Remind me, Pending, All tasks) and the **OPEN / DUE TODAY / DONE** stat tiles. Long scroll. | Greeting, then **one** entry: "Tell Orbit what you want to do..." that opens chat. Agent/model status is one small line under the greeting. |
| Master Agent card. | Removed (status line instead). |
| Monitoring card shown when disabled. | Dismissible banner, only when monitoring is off. |
| Quick grid + stat tiles. | Removed. Add task = "+" FAB; reminders and filters live on Tasks. One "View all" link. |
| Task rows in cards. | "Needs you" first (Needs input / Ready for review, inline status text), then "Up next", plain rows with hairline dividers and muted counted headers. |
| Footer "Orbit v... local-first". | Moved to Settings > About. |
| Empty: "No open tasks. Tap Add task above...". | "Nothing needs you right now" + one hint, no card box. |
| No bell badge on Home. | Same unified top bar as every root screen. |

## 2. Drawer

| Before | After |
| --- | --- |
| Logo + collapse; WORKSPACE nav; channels; 6 recents + all conversations; plugin apps; **New chat pinned above the profile row**; account row at the bottom. Full pill highlight on active rows. | Logo + collapse. **"New chat" is the primary action at the top.** Channels collapsible, active channel marked subtly (left marker, not a filled pill). Recents: 5 + "All conversations". Profile row (name, Account settings) pinned at the bottom with safe-area padding. |
| Channel drag handle and "..." always visible. | Only in long-press / edit mode. |
| Row heights and icon sizes drift. | Consistent >= 48dp rows, quieter icon treatment. |
| Only one active destination? (nav rows share `isNavActive`, channels add their own) | Exactly one active highlight at a time. |

## 3. Chat

| Before | After |
| --- | --- |
| Header: menu, title, "New chat" + history icon, channel accessory. | Compact: menu, title, subtitle (agent - model), activity/history icon with badge, "..." menu. New chat moves to the drawer/menu. |
| Channel chips always (Main + channels + "+"). | Only when more than one channel; smaller; "+" moves into the channel menu. |
| `MessageActions` on every assistant message. | Copy + Retry inline on the **last** assistant message; Share/Like/Dislike/Speak under "..."; older messages show actions on long-press. |
| `FollowUpSuggestions` under any message with suggestions. | Empty state and after the latest reply only, never repeated on old messages. |
| User messages plain/with full-width blocks. | Subtle bubble; actions on long-press. |
| Approval/email/meeting cards: partial anatomy. | Header (type + copy/edit), To, Subject, body, attachment chip (name, size, preview), "Not now" + primary naming the action and target ("Send to Maya") + Edit, a consequence line before the button, busy/success-with-Undo/error-with-Retry states, and the subtle "Orbit is AI and can make mistakes" note. (PR #150 delivered most of this for EmailCard and the shared note; remaining card deltas are listed in #4.) |

## 4. Tasks list and approval cards

Most of this brief was already delivered in PRs #149-#151. Remaining deltas:

| Before | After |
| --- | --- |
| Resolved lives in its own tab. | Resolved as a **collapsed section with count** inside the list (the tab may stay as a shortcut). |
| Agent-task checkbox is a status dot. | Where an existing action exists, checkbox resolves with Undo; otherwise it stays an indicator (no new business logic). |
| Cards partially unified. | MeetingCard/AgentActionCard button language aligned with EmailCard (PR #151 follow-up). |

## Cross-cutting checklist

- Status: icon/dot + text everywhere (done in the new Tasks UI; to apply on Home/Chat).
- Contrast: guarded by `shared/theme/contrast.test.ts` (WCAG AA, both modes).
- Touch targets >= 48dp (44dp minimum for top-bar icons per the brief), font scale 200%, reduced motion, labels with status/counts.
- Loading skeletons, empty, error + retry, offline banner per screen. **Offline banner is blocked**: there is no network-state API and new dependencies are forbidden; I need an approved source (e.g. derive from failed requests).
- Dark parity and tablet layout unchanged.

## Open questions for approval

1. Top-bar avatar: today no avatar exists on these screens. Add one opening an account sheet, or keep menu-only?
2. Bottom navigation: currently one floating 3-slot pill. Should the Tasks tab carry a count badge and keep 3 slots, or become a classic 4-item bar (Home, Tasks, Chats, Settings)?
3. Should `Resolved` stay a tab and also appear collapsed in the list, or only the collapsed section?
4. Push notifications for approvals: confirm the existing notification pipeline is the intended source (no new logic in this UI task).
5. PR split: `feat/ui-typography` (tokens + AppText + test), then `feat/ui-home`, `feat/ui-drawer`, `feat/ui-chat`, `feat/ui-tasks`.
