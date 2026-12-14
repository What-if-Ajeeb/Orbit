# Voice mode - V0 design inventory

Status: **approved. No UI or runtime code yet.**

Voice mode is a full-screen spoken conversation with Orbit. It reuses the
existing chat turn, tools, policy and approval path. It is not a second agent
runtime.

## 1. Existing pieces

| Piece | Where | What it already does | Reuse plan |
| --- | --- | --- | --- |
| Speech to text | `src/platform/voice/voice-input.ts` (`useVoiceInput`) | Requests microphone permission, starts `expo-speech-recognition`, streams interim text into the composer, commits final text. Language is hardcoded `en-US`; `continuous: false`. | Keep dictation working unchanged. Add a voice-mode adapter around the same module, not a second recognizer. |
| Text to speech | `expo-speech` in `MessageActions.tsx` and `BuddyTabScreen.tsx` | Speaks a bounded string and can stop. | Wrap in a sentence queue with stop/barge-in, voice, speed and language. |
| Speech permissions | `app.json` + `expo-speech-recognition` plugin | `RECORD_AUDIO` is declared. | Reuse the module permission call; add an "Open settings" path only for permanent denial. |
| Chat send path | `useChatTurn`, `AgentChatView`, tools, policy, approvals | One turn pipeline with streaming text, tool events, failures, approvals and persistence. | Reuse as-is. Voice mode must call the same path and save into the same conversation. |
| Friendly step text | `friendly-step.ts` | Maps a real tool name to a calm step. | Reuse for the voice status line. Never show the tool name. |
| Secret redaction | `redactSecrets` in `engine/permissions/redact.ts`; `sensitive_check` tool | Masks keys, tokens, passwords and payment data. | Redact every outgoing spoken string before TTS. |
| Markdown rendering | `MarkdownText` and the chat Markdown model | Renders the reply on screen. | Keep as text; the speech layer strips Markdown separately. |
| App state | `AppState` listeners in chat and scope providers | Detects foreground/background. | Add one voice lifecycle listener; no background microphone service. |
| Keep awake | none found | No `expo-keep-awake` dependency or existing keep-awake hook. | Approved exception: add `expo-keep-awake` and use it only while a voice session is active; release on end/background. |
| Audio focus | `expo-speech` + speech recognition only | iOS recognition exposes `setCategoryIOS` and category options. No `expo-audio` dependency exists. | No native audio-focus code. `AppState` background, TTS stop/error and recognizer errors pause the session; resume only on an explicit tap. |
| Model picker | no dedicated picker component | Chat header and options menu route to `/settings/models`. | The model pill opens `/settings/models`; no new picker. |

## 2. Screen and data needs

| Element | Data it needs | Source |
| --- | --- | --- |
| Orbit mark | session state, reduced motion, audio level | voice state + throttled `volumechange` |
| "Start chatting anytime" | none | static copy |
| Bottom glow | audio level 0..1, reduced motion | recognizer `volumechange`, throttled |
| Settings gear | voice settings | V4 sheet |
| `+` | photo/file picker | existing chat attachment helpers |
| Model pill | current agent/model label, model list | existing AI settings |
| Mic button | state, permission, recognizer availability, listening | voice adapter |
| Speaker button | spoken replies on/off | voice settings |
| `X` | close action | route/controller |
| User transcript | final and interim user text | recognizer + normal send path |
| Status line | Listening, Thinking, Speaking, Paused, or a friendly step | voice state + `friendly-step` |
| Assistant reply | streamed assistant text, spoken captions | chat turn stream |
| Approval sheet | pending action, exact effect sentence, read-only flag, handlers | existing approval/permission action |
| First-run sheet | seen flag, chosen language | V4 storage decision |
| Voice settings | voice list, speed, speaking language, recognition language, model | V4 storage decision |
| Privacy note | on-device vs network recognition | recognizer capability + error |
| Captions | streamed text while speaking | chat turn stream |
| Keep awake | session active | **open question** |

## 3. Proposed state machine

V1 will implement this as a pure reducer with exhaustive transition tests.

States:

```text
idle | onboarding | listening | thinking | speaking | paused | error
```

Events:

```text
tapMic | speechFinal | noSpeech | agentStarted | agentSentence | agentDone
ttsDone | bargeIn | close | backgrounded | foregrounded | error
```

Proposed transitions:

| From | Event | To | Side effect the hook owns |
| --- | --- | --- | --- |
| idle | tapMic | listening | start STT, keyboard stays closed |
| onboarding | tapMic | listening | mark first-run sheet seen |
| onboarding | close | idle | none |
| listening | speechFinal | thinking | send through the normal chat path |
| listening | noSpeech | listening | show a gentle prompt; second in a row goes to paused |
| listening | tapMic | paused | stop STT |
| listening | backgrounded | paused | stop STT |
| thinking | agentStarted | thinking | keep the status line |
| thinking | agentSentence | speaking | enqueue the first sentence |
| thinking | agentDone | listening | no text to speak |
| speaking | agentSentence | speaking | append to the TTS queue |
| speaking | ttsDone | listening | wait 400ms, then start STT |
| speaking | bargeIn / tapMic | listening | `Speech.stop()`, start STT |
| speaking | backgrounded | paused | stop TTS and STT |
| paused | foregrounded | listening | resume only after the user's next tap if this is ambiguous |
| paused | tapMic | listening | start STT |
| error | tapMic | listening | clear the error and retry |
| any | close | idle | stop TTS and STT |
| any | error | error | map through `voice-input.ts` friendly errors |

The 400ms echo guard and the two-no-speech counter are adapter concerns; the
reducer records their outcomes so the tests stay deterministic.

Approvals are tap-only. A spoken "yes" or "send it" is ordinary text and can
never approve an action.

## 4. Boundaries and layering

```text
src/app/(app)/voice.tsx             thin route
src/features/voice/ui/             screen, controls, transcript, sheets
src/features/voice/hooks/          session controller, TTS/STT hooks
src/features/voice/model/          reducer, speech text, types
src/platform/voice/               speech adapters over expo-speech and expo-speech-recognition
```

`AgentChatView.tsx` is not part of this feature and must not grow.

## 5. What gets spoken

- Strip Markdown.
- Skip code blocks, tables, URLs and long lists. Say "I put the details on screen" once and keep the full text visible.
- Split streamed text into sentences and queue them.
- Read numbers, dates and currency naturally.
- Redact secrets before TTS.

There is no existing "spoken style" field in the turn context. I will not change
prompts in this feature unless a mechanism already exists; none does today.

## 6. Privacy and lifecycle

- Raw audio is never stored by Orbit. Recognition is the platform service.
- Prefer `requiresOnDeviceRecognition: true` when
  `supportsOnDeviceRecognition()` and the chosen locale are available.
- If the recognizer reports `network`, show a calm note and a `Type instead`
  button.
- The first-run sheet explains the microphone and recognition service.
- Pause STT/TTS on background. End the session after 30 seconds in background.
- No background microphone service.
- Auto-end after five minutes without speech.
- Respect system routing for headsets and Bluetooth.
- Keep the screen awake only if a keep-awake mechanism is approved.

## 7. Resolved decisions

1. **Keep awake:** add `expo-keep-awake` (approved Expo package). Activate it only while a voice session is active and release it on end/background. Mention it in the V1/V3 PR body.
2. **Audio focus and calls:** no native audio-focus code. Pause on `AppState` background, TTS stop/error and recognizer errors (including `audio-capture` and `busy`). Resume only on an explicit tap.
3. **Model pill:** opens the existing `/settings/models`. No new picker.
4. **Preferences and first-run flag:** use the existing local settings storage. Name it in V4. No new table or migration.
5. **Conversation sharing:** open the current conversation id directly. Do not extract a controller from `AgentChatView`; it must not grow.
6. **Approval sheet:** wrap the existing approval components and read the same pending-action data. No new approval logic. Tap-only.
7. **Type instead:** open the normal composer with the partial transcript prefilled so the user's words are not lost.
8. **First-run language:** start from the device locale; fall back to `en-US` when the recognizer does not support it.

## 8. Proposed PR split

- **V0:** this document.
- **V1:** pure reducer, speech text and friendly-step tests.
- **V2:** TTS queue and STT session adapters with mocked modules.
- **V3:** voice screen, route, composer entry, transcript, controls and animation.
- **V4:** first-run, permissions, voice settings and the Settings row.
- **V5:** approval sheet, lifecycle, a11y, performance and docs.

No code for V1 starts until V0 is merged.
