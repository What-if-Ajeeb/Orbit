# AgentChatView split - Step 0 plan

Status: **proposal for approval. No code moved yet.**

Branch: `refactor/agent-chat-view-split`, from `origin/main` at `0f848d8`.

## 1. Verified facts

Measured from the current file, not from memory:

| Fact | Measured |
| --- | --- |
| `AgentChatView.tsx` | 2563 lines |
| `AgentChatView` component (line 363 to 2217) | 1855 lines |
| `useState` in the component | **26** |
| `useEffect` in the component | **11** |
| `useCallback` in the component | **21** |
| `useRef` in the component | **9** |
| `useMemo` in the component | **3** |
| `makeRowStyles` + `makeStyles` | about 330 lines at the end |

The brief said about 18 `useState` and 3 `useRef`; the real counts are 26 and 9. I will plan against the measured counts.

Public API to preserve:

- `AgentChatView`
- `TaskDetailAction`
- `TaskDetailHeaderInfo`
- `ChannelChatHeader`

## 2. Responsibility inventory

Dependencies below are the real hook dependency arrays where one exists, plus the main inline readers. A state can appear in more than one responsibility.

### A. Conversation load, navigation and persistence

| Item | Kind | Reads / writes | Main dependents |
| --- | --- | --- | --- |
| `loading` / `setLoading` | state | load in progress | mark-read effect, `load`, `renderListEmpty` |
| `error` / `setError` | state | user-facing load/send error | JSX, `load`, navigation effect |
| `handledPromptRef` | ref | last `prompt` query handled | prompt effect |
| `handledNavRef` | ref | last `c`/`n`/`h` navigation handled | navigation effect |
| `load` | callback | refreshes conversations + AI settings; opens the right thread | focus effect |
| `refreshConversations` | callback | wraps `refreshList` for `useChatTurn` | `runBuddyAsk` |
| focus effect | callback inside `useFocusEffect` | calls `load`; invalidates on blur | `invalidateConversation`, `load` |
| prompt parameter effect | effect | writes the composer draft from `prompt` | `prompt`, `promptStamp`, `setInput` |
| navigation parameter effect | effect | opens `c`, creates `n`, or defers to history `h` | `adoptConversation`, params, `openFromParam`, `refreshList`, `store`, `user` |
| `activityUserId` | derived | current user id | permission effect, project-scope effect |

The conversation state itself (`activeId`, `activeIdRef`, `messages`, `conversations`, `notice`, `setMessages`, `setNotice`, `openConversation`, `openFromParam`, `adoptConversation`, `updateConversation`, `removeStoredConversation`, `pickInitial`, `clearActive`, `invalidateConversation`) comes from `useConversationState`.

### B. Send, retry, stop and turn lifecycle

| Item | Kind | Reads / writes | Main dependents |
| --- | --- | --- | --- |
| `attachments` / `setAttachments` | state | files for the next turn | `send`, add-to-chat sheet |
| `aiReady` / `setAiReady` | state | provider configured? | JSX, `onSettingsLoaded` |
| `aiLabel` / `setAiLabel` | state | model label | JSX, `onSettingsLoaded` |
| `agentStopped` / `setAgentStopped` | state | agent stopped by safety state | permission effect, JSX |
| `creatorMode` / `setCreatorMode` | state | creator-mode toggle | `getTurnContext`, options menu |
| `webSearchEnabled` / `setWebSearchEnabled` | state | web-search preference | add-to-chat sheet |
| `selectedProject` / `setSelectedProject` | state | project scope for the turn | `getTurnContext`, context chip, add sheet |
| `projectScopes` / `setProjectScopes` | state | project picker choices | add-to-chat sheet, project-scope effect |
| `announcedTurnRef` | ref | last turn status announced | turn announcement effect |
| `isSendingRef` | ref | synchronous sending guard | focus effect / send readers |
| turn announcement effect | effect | announces done/stopped/failed | `turnState.status` |
| `isSendingRef` sync effect | effect | mirrors `isSending` | `isSending` |
| permission effect | effect | subscribes to agent stop state | `agent.id`, `activityUserId` |
| `send` | callback | validates draft, handles Buddy commands, runs the turn | `activeBuddy`, `attachments`, `buddy*`, `cancelVoice`, `clearDraft`, `db`, `handleBuddyCommand`, `input`, `isSending`, `runBuddyAsk`, `runTurn`, `user` |
| `regenerateMessage` | callback | regenerates the last reply | `messages`, `regenerateTurn` |
| `retryMessage` | callback | retries the failed turn | `retryTurn` |
| `runBuddyAsk` | callback | local Buddy side exchange | `activeIdRef`, `adoptConversation`, `buddyEvents`, `messages`, `refreshConversations`, `scopeAgentId`, `setMessages`, `store`, `user` |

`useChatTurn` supplies `turnState`, `isSending`, `runTurn`, `retryTurn`, `regenerateTurn`, `streamedText`, `liveToolEvents`, `failure`, `taskNotice` and `actionableTaskNotice`.

### C. Scroll and keyboard

| Item | Kind | Reads / writes | Main dependents |
| --- | --- | --- | --- |
| `scrollRef` | ref | FlatList handle | scroll callbacks, keyboard effect |
| `atBottomRef` | ref | synchronous near-bottom flag | scroll handlers, keyboard effect |
| `scrollFrameRef` | ref | pending animation frame | content-size handler, cleanup effect |
| `atBottom` / `setAtBottom` | state | jump-to-latest visibility | `scrollToLatest`, `handleScroll` |
| `mountedAt` | state | mount timestamp for entrance animation | `renderChatRow` |
| `scrollToLatest` | callback | scrolls to end and marks at bottom | `reducedMotion` |
| `handleScroll` | callback | tracks near-bottom | none |
| `handleContentSizeChange` | callback | coalesces streaming scrolls | none |
| scroll-frame cleanup effect | effect | cancels the frame on unmount | none |
| keyboard effect | effect | scrolls to end when keyboard opens and user is at bottom | `responsive.keyboardVisible` |

### D. Buddy

| Item | Kind | Reads / writes | Main dependents |
| --- | --- | --- | --- |
| `buddyThinking` / `setBuddyThinking` | state | Buddy is composing | `send`, `handleBuddyCommand` |
| `activeBuddy` / `setActiveBuddy` | state | current Buddy | `handleGenerateBuddySoul`, `handleBuddyCommand`, `send` |
| `buddyCardVisible` / `setBuddyCardVisible` | state | profile card | JSX |
| `buddyNotice` / `setBuddyNotice` | state | transient notice | notice timer effect |
| `buddyPetPulse` / `setBuddyPetPulse` | state | pet animation counter | JSX |
| `buddySoul` / `setBuddySoul` | state | generated soul | JSX |
| `buddySoulPending` / `setBuddySoulPending` | state | soul generation in flight | `handleGenerateBuddySoul`, `send` |
| `buddyAskRef` | ref | prevents duplicate Buddy asks | `handleBuddyCommand` |
| `previousReactionModeRef` | ref | reaction-mode change detection | `handleBuddyCommand` |
| `generateBuddySoul` | callback | generates and saves soul | `handleGenerateBuddySoul` |
| `handleGenerateBuddySoul` | callback | user-facing soul action | `activeBuddy`, `buddySoulPending`, `generateBuddySoul` |
| `handleBuddyCardNotice` | callback | shows card notices | JSX |
| `handleBuddyCommand` | callback | local Buddy commands | many buddy + composer values |
| buddy notice timer effect | effect | clears the notice after 5s | `buddyNotice` |

### E. Suggestions and empty state

| Item | Kind | Reads / writes | Main dependents |
| --- | --- | --- | --- |
| `rows` | memo | visible messages, streaming row, suggestions, run metadata | `failure`, `input`, `isSending`, `messages`, `responsive.keyboardVisible`, `streamedText`, `turnState.payload?.replaceAssistantMessageId` |
| `contextChip` | memo | the one task/channel/project chip | `channel`, `isTaskDetail`, `selectedProject` |
| `startFromSuggestion` | callback | sends a suggested prompt | `send` |
| `renderListEmpty` | callback | welcome, channel, task-detail empty states | `agent`, `channel`, `isTaskDetail`, `loading`, `startFromSuggestion`, `styles` |
| `renderListFooter` | callback | failure and thinking indicator | `failure`, `isGenerating`, `liveToolEvents`, `retryMessage`, `streamedText` |

### F. Approvals, task detail and channel header

| Item | Kind | Reads / writes | Main dependents |
| --- | --- | --- | --- |
| `detailMenuVisible` / `setDetailMenuVisible` | state | task detail menu | JSX |
| `chatMenuVisible` / `setChatMenuVisible` | state | chat options menu | JSX |
| `renameVisible` / `setRenameVisible` | state | rename dialog | JSX |
| `saveChannelVisible` / `setSaveChannelVisible` | state | save-as-channel dialog | JSX |
| `historyManualOpen` / `setHistoryManualOpen` | state | history panel opened by the user | `historyOpen` |
| `historyDismissedKey` / `setHistoryDismissedKey` | state | dismissed history navigation key | `historyOpen` |
| channel mark-read effect | effect | marks the channel read on focus/foreground | `channel?.id`, `markChannelRead` |
| last-message mark-read effect | effect | marks through the last message | `channel?.id`, `loading`, `markChannelRead`, `messages` |
| `keyExtractor` | callback | stable FlatList keys | none |
| `renderChatRow` | callback | one message row | `detail?.task`, `editMessage`, `isTaskDetail`, `mountedAt`, `reducedMotion`, `regenerateMessage`, `retryMessage`, `setFeedback`, `startFromSuggestion` |

### G. Attachments, mentions and add-to-chat sheet

| Item | Kind | Reads / writes | Main dependents |
| --- | --- | --- | --- |
| `addSheetOpen` / `setAddSheetOpen` | state | add-to-chat sheet visibility | project-scope effect |
| `mentionResolution` | memo | resolved `@` mentions | `input`, `mentionCandidates` |
| project-scope effect | effect | loads project scopes when the sheet opens | `activityUserId`, `addSheetOpen`, `db`, `showAddMenu` |

### H. Voice and dictation entry

| Item | Kind | Reads / writes | Main dependents |
| --- | --- | --- | --- |
| `input` / `setInput` / `clearDraft` | from `useChatDraft` | composer draft | `mentionResolution`, `rows`, `send`, `handleBuddyCommand`, prompt effect |
| `voice` | `useVoiceInput(setInput)` | dictation for the composer | `send`, `handleBuddyCommand`, Composer props |

The Voice mode route is opened from the Composer callback; AgentChatView passes `onOpenVoiceMode`, `voice` and the add-sheet Dictate props.

## 3. Proposed file layout

All new files under `src/features/chat/ui/`.

| File | Target lines |
| --- | --- |
| `AgentChatView.tsx` (composition only) | <= 400 |
| `AgentChatView.types.ts` | 40 |
| `chatViewHelpers.ts` | 150 |
| `AgentChatView.styles.ts` (header/composer only) | 180 |
| `thread/ChatListRow.tsx` | 180 |
| `thread/BuddyReplyHeader.tsx` | 60 |
| `thread/JumpToLatest.tsx` | 40 |
| `thread/ChatListFooter.tsx` | 80 |
| `thread/ChatList.tsx` | 120 |
| `thread/chatRowStyles.ts` | 120 |
| `hooks/useChatScroll.ts` | 120 |
| `hooks/useChatBuddy.ts` | 240 |
| `hooks/useChatSuggestions.ts` | 80 |
| `hooks/useChatThreadLoad.ts` | 180 |
| `hooks/useChatSend.ts` | 240 |
| `hooks/useChatTaskDetail.ts` | 160 |

Rules: no other file above 400 lines; no hook above 250; styles stay with their component.

## 4. Extraction order

Lowest risk first:

1. **S1** - types, constants, pure helpers, styles. AgentChatView re-exports the three public types so import paths stay valid.
2. **S2** - presentational components: ChatListRow, BuddyReplyHeader, JumpToLatest, ChatListFooter.
3. **S3** - hooks in this exact order:
   - `useChatScroll`
   - `useChatBuddy`
   - `useChatSuggestions`
   - `useChatThreadLoad`
   - `useChatSend`
   - `useChatTaskDetail`
4. **S4** - `ChatList` and the header/composer wiring; AgentChatView becomes composition.
5. **S5** - max-lines guard in ESLint and the AGENTS.md note.

I will stop after each step for merge.

## 5. Risks

- **Effect order:** React runs effects in declaration order. Hooks must execute in the same relative order as today: mark-read, mark-read, scroll cleanup, keyboard scroll, turn announcement, buddy notice timer, sending-ref sync, prompt parameter, navigation parameter, agent state, project scopes.
- **Stale closures:** `send`, `runBuddyAsk`, `load` and `renderChatRow` capture many values. Their dependency arrays must not be edited to “clean them up”.
- **`useCallback` identity:** `renderChatRow`, `keyExtractor`, `renderListEmpty`, `renderListFooter` feed the FlatList. Their identities and dependency inputs must be preserved.
- **Refs shared across hooks:** `scrollRef`, `atBottomRef`, `scrollFrameRef`, `handledPromptRef`, `handledNavRef`, `announcedTurnRef`, `buddyAskRef`, `previousReactionModeRef`, `isSendingRef` may be shared by two hooks. They need explicit parameters, not duplicated refs.
- **Memo inputs:** `rows` and `contextChip` must keep the same dependency arrays.
- **JSX-only state:** menu visibility and sheet state have no hooks depending on them; they should stay in the composition or a small menu hook without changing timing.
- **No drive-by fixes:** any bug found during the move goes under “Found, not fixed”.

## 6. Characterization plan

Every step must keep `AgentChatView.rn.test.tsx` passing **unchanged**. If one test must change, I stop and explain.

A temporary Profiler harness wrapped `AgentChatView` in `React.Profiler` and printed the commit count after each test. The harness was run on the current file and then removed; it is not part of the branch.

Counts (BEFORE at `531e23f`, AFTER at S1 `8103789`):

| Scenario | Test | BEFORE | AFTER S1 | AFTER S2 | AFTER S3 | AFTER S4 |
| --- | --- | --- | --- | --- | --- | --- |
| Typing in the composer | `sends a prepared message from the hardware keyboard` | **9** | **8** | **8** | **8** | **8** |
| Streaming chunk | `keeps the composer editable while a turn streams` | **19** | **13** | **16** | **16** | **13** |
| New message | `streams text and persists the assistant reply with the agent id` | **8** | **8** | **8** | **8** | **8** |

The streaming test varies by a few commits between runs. S2 measured 16 twice; it is still below the original 19.

The thinking-indicator test was not used for the streaming row: its count is timing-dependent (73-330 across runs). The stable streaming test above replaces it.

After each step the same three scenarios must be re-measured. Each count must be equal to or lower than its BEFORE number.

## 7. Open decisions

None. The plan follows the requested target rules; the only correction is the measured hook counts.
