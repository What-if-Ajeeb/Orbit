# Tasks UX spec (proposal)

Status: **awaiting approval**. No code written yet.
Note: the reference images came from PR #148. Assumed mapping:
**Image A (calm reference)** = the small UI thumbnails (`images (13|17|18|22).jpeg`,
`claude-personal-finance.jpg`); **Image B (current Orbit mock)** = the 1080x2408 phone
screenshots (`Screenshot_20261125_165101.jpg`, `Screenshot_20261125_165141.jpg`).
They are used for layout and feel only. This spec is written in Orbit's own terms and
uses Orbit's branding and copy; no third-party branding, logo or copy is reproduced.

Current files inspected: `features/tasks/ui/{TasksTabScreen,TaskGroupSection,AgentTaskRow,TaskItem,TaskDetail,TaskOutputCards,TaskWorkspaceControls,TaskPulse}.tsx`,
`shared/ui/StatusPill.tsx`, `features/navigation/ui/BottomNavigation.tsx`,
`features/chat/ui/actions/{AgentActionCard,EmailCard,MeetingCard}.tsx`,
`shared/theme/{theme,context}.ts`.

## Design language (applies to every point below)

Calm, flat and text-led, using Orbit's existing identity: generous whitespace, one coral
accent for the active/primary element only, the existing type scale, hairline separators
instead of cards or shadows, and muted metadata. Every color comes from
`shared/theme/theme.ts` (`colors.*`, `glass.*`, and the `*OnLight` variants in light mode);
no hard-coded hex values are introduced. Status is always icon/dot **plus** text.

## 1. Tasks list

| # | Before (current) | After (proposal) |
| --- | --- | --- |
| 1 | Header: menu, centered Orbit mark + "ORBIT / TASK WORKSPACE", right spacer. No bell, no avatar (nothing unique to keep). | Header: menu button, left-aligned Orbit logo + wordmark, notification bell on the right with a numeric badge = "Needs input" count. Profile access stays in the sidebar/account footer + settings (no avatar existed, so nothing is lost). |
| 2 | Page background `colors.background` (ivory "peach" in light); every row is a rounded card (`AgentTaskRow`, `TaskItem`) with surface/glass fill and borders. | Keep the themed page background but flatten rows: no per-row card box. Rows are plain, separated by `spacing` + a hairline divider (`colors.border`). Selected row keeps only a subtle `accentSoft` left rail. |
| 3 | Section headers: colored marker dot + uppercase bold title + count badge + chevron (`TaskGroupSection`). | Quiet muted header: `colors.textMuted`, sentence case, regular weight, count inline ("Needs input 2"). No marker dot, no colored heading, no badge chip. Chevron only for the collapsible Resolved section. |
| 4 | Order comes from `buildTaskGroups()`: active groups in engine order, then resolved. | Fixed urgency order: Needs input → Ready for review → Working → Resolved (collapsed by default, count shown). Mapping is presentation-only over existing groups/statuses. |
| 5 | Row: status dot, title + colored status pill on the title line, 2-line description, chevron-forward. Checkbox is a visual status dot, not an action. | Row: title, then one inline status line ("Needs input · Approve the $640 permit"). Whole row tappable → task. Leading checkbox = mark resolved (calls the existing resolve path) with an Undo snackbar (~5 s). Right-side type icon/chevron removed. |
| 6 | Tabs "Active / Up next / Pulse / Resolved" as filled pill with animated background (`TaskWorkspaceControls`). | "Active / Up next" as large text tabs with a subtle underline indicator. Pulse/Resolved become quieter text links (Resolved stays in the section list). No filled pill. |
| 7 | No FAB; adding is an inline input on "Up next". | FAB "+" bottom-right (opens the same add flow); inline input kept on "Up next". All lists get bottom padding = FAB height + bottom nav reserve so the last row is never covered. |

## 2. Task chat + approval cards

| # | Before | After |
| --- | --- | --- |
| 8 | `AgentActionCard` header has status text and an expander; no back/title/overflow header. | Task header: back, task title, status, overflow "...". Same pattern on all action cards. |
| 9 | `EmailCard`: To/Subject/body/copy; `MeetingCard`: detail rows; actions at the bottom with generic labels ("Approve exact payload", "Execute"). | Shared card anatomy: header (type + copy/edit) → To → Subject → body → attachment chip (name, size, preview) → consequence line ("Sent to Maya Patel from your account") → actions: primary names the real action and target ("Send to Maya"), secondary "Not now", plus "Edit". |
| 10 | Busy state is a local `busy` string; double taps are partially guarded. | Busy disables all actions and shows a spinner on the primary. Success shows an Undo window where reversible. Error shows the message with Retry. |
| 11 | Disclaimer not consistently under the card. | "Orbit is AI and can make mistakes." rendered subtly under the card (Orbit's own wording, no third-party branding). |
| 12 | `MeetingCard`/`AgentActionCard` differ in button language and order. | Same anatomy and language for all three; only the payload section differs. |

## 3. Cross-cutting

| # | Before | After |
| --- | --- | --- |
| 13 | Status mostly conveyed by tone color (pill background + dot). | Always icon/dot **and** text (`StatusPill` already supports both): no status relies on color. |
| 14 | Colors come from theme tokens, but some inline hex/`${color}44` alpha exist. | Existing tokens only (`colors.*`, `glass.*`, `*OnLight` variants); no hard-coded colors, no new dependency. Contrast checked to WCAG AA in light and dark. |
| 15 | Touch targets mostly ≥44 dp; checkbox is 26 dp + hitSlop. | Every interactive element ≥48 dp. |
| 16 | Fixed font sizes; long titles truncate at 2 lines. | Font scale up to 200% without clipping (no fixed heights on text rows, `numberOfLines` only where a truncation is intentional). |
| 17 | Motion already respects `useReducedMotion` in places. | All new animation (underline, FAB, snackbar) honors reduced motion. |
| 8a | Row a11y label includes title + status + description. | Labels include status and counts ("Needs input, 2 items"), and each row announces its status. TestIDs and roles preserved. |
| 18 | Loading skeletons and empty/error states exist per tab; no offline banner. | Skeletons, one unified empty state ("Nothing needs you right now"), error + Retry, and an offline banner. |
| 19 | Light/dark already theme-driven; tablet split view exists. | Parity in both modes; the tablet split view keeps working (list left, detail right). |

## Open questions for approval

1. "Needs input" = tasks with `awaiting_approval` (and pending approvals?) — confirm the exact status set.
2. Undo for "mark resolved": restore the previous status (`open` vs `done`) with a 5 s window?
3. Should "Resolved" disappear from the tab bar entirely (as proposed) or remain as a fourth text tab?
4. The FAB opens the inline add input (existing flow) or a new sheet?
5. Confirm the three PR split: `feat/tasks-ux-list`, `feat/tasks-ux-approval`, `feat/tasks-ux-states-a11y`.
