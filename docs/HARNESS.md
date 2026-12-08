# Orbit Harness: Everything is a Plugin and MCP

Orbit is a local-first agent. Its core is deliberately small, and every capability
that can vary is a plugin with the same lifecycle: register, describe, run.

The **Orbit Harness** is not a framework or a runtime dependency. It is the set of
explicit registries Orbit already uses, plus a read-only snapshot that powers the
**Harness** screen.

> **Cordis spine (Phase 1 in progress):** Orbit now mounts the vendored **Cordis**
> plugin tree (`cordis` package, see `vendor/README.md` and
> `src/engine/harness/spine/`). The five Orbit plugins below are available on the
> context: `session`, `tools`, `llm`, `mcp`, `agent`. Static APIs are unchanged
> while onboarding.

DeepSeek Harness's larger plan is in
[`docs/deepseek-harness-phase1.md`](../.agents/deepseek-harness-phase1.md)
(`docs/` -> `.agents/deepseek-harness-phase1.md`).

**Phase 2 — Event surfaces.** Orbit now emits typed Cordis-side events from its
services: `orbit/tools/register`, `orbit/tools/unregister`, `orbit/tools/change`
(on every registry mutation), and `orbit/agent/status`, `orbit/agent/created`,
`orbit/agent/step`, `orbit/agent/request`, `orbit/agent/turn-stopping` (agent
lifecycle markers). The legacy `session/created`, `session/deleted` still emit
from `OrbitSession`. The Harness screen reads live state directly from
`ctx.tools.definitions()`, `ctx.llm.list()`, `ctx.mcp.statuses`, and the
`orbit-agent` marker — future consumers can intercept via Cordis waterfall
events instead of the legacy snapshot API.

**Phase 3 — Layers/profiles stubs.** `packages/orbit/bhutu-app` (app bundle,
`cordis.patch.yml` mounting Orbit's five spine plugins), plus profile stubs
`packages/orbit/bhutu-web-app`, `packages/orbit/bhutu-headless`,
`packages/orbit/bhutu-sdk-app` (`dsh.profile.bundles: ["@orbit/bhutu-app"]`).
Root `package.json` gained `"workspaces": ["packages/**/*"]`; `npm install`
linked them. The standalone plugin factory lives in `bhutu-app`; the in-app
boot still mounts the five plugins directly today. There is no
`packages/orbit/dsh-app` in this tree.

## What is a plugin?

| Kind | What it provides | Registration API | Built in |
| --- | --- | --- | --- |
| **AI provider** | One wire protocol (request + tool-call parsing) | `aiProviderRegistry.register` | `openai-compatible`, `gemini` |
| **Tool** | A model-callable function | `agentToolRegistry.register` | `create_task`, `list_tasks`, `complete_task`, `update_task`, `delete_task`, `computer_execute` |
| **Chat store** | Conversation persistence | `registerChatStorePlugin` | `sqlite` |
| **MCP server** | External tools over Streamable HTTP | `Settings → MCP TOOLS` | none — user configured |

A plugin can be added without editing the agent loop, the chat screen, or the other
plugins. The agent only knows the registries.

## Plugin platform (separate lifecycle layer)

`src/engine/plugins/` and `src/features/plugins/state/context.tsx` add a second, manifest-driven
plugin layer. It is distinct from the four harness seams above: it owns its own
lifecycle, permission grants, SQLite tables and Plugin Manager UI. The Cordis
core services listed in the note at the top are adopted as read-only records;
this layer does not remount them.

Implemented behavior:

- Version 1 JSON manifests are validated; the bundled catalog includes the
  Cordis core service metadata, built-in diagnostics, ten reviewed ORBIT native
  plugins and `examples/example-plugin`.
- Install, enable, disable, update and uninstall are explicit state transitions
  with dependency checks, lifecycle hook timeouts, update backups and rollback.
- Permissions are default-deny and flow through `PluginApprovalHost`; there is no
  "Approve all" control. Trust levels and `verified` flags are advisory only.
- Tools are namespaced as `plugin__<slug>__<name>` and require `ai.invoke`.
  Storage and settings are per-plugin; events are typed and size-limited.
- Configured MCP servers are mirrored into synthetic `mcp.server.<slug>` plugins.
  The tool gate is installed in the constructor and denies tools until records
  are synced; it requires both `mcp.connect` and `ai.invoke`, and revocations are
  sticky across re-sync.
- `src/engine/harness/cordis-tools.ts` exposes read-only `cordis_plugin_list`,
  `cordis_plugin_inspect` and `cordis_plugin_permission_audit` agent tools.
- `src/engine/plugins/demand.ts` resolves a task into the minimum trusted plugin
  plan. `orbit_plugin_discover` is read-only; `orbit_plugin_request` asks the
  existing `PluginApprovalService` for explicit consent before calling
  `PluginRegistry.install`, `update`, `enable` or permission grants. Reused,
  installed, updated, denied and failed attempts are recorded in plugin KV
  storage and shown in the Plugin Manager.
- Legacy hook scripts are disabled: `HookEngine.runHookCode()` throws, stored
  hook rows are never evaluated, and failed `executeHook()` results are ignored
  by the agent.
- Ten reviewed native plugins ship as canonical manifests paired with host code
  in `src/engine/plugins/native/`. Bootstrap installs and enables them once on
  supported platforms through the same `PluginRegistry`; declared permissions
  are granted from the trusted `core` source, while sensitive tool calls still
  require fresh per-call approval. They add no second runtime, plugin store,
  agent loop, MCP transport, permission manager or database.
- Channels are a local organization layer, not a new plugin capability. The
  sidebar's **New channel** flow stores a name, optional plugin id, order, mute
  flag and read pointer in SQLite. The plugin id supplies an icon and welcome
  context, and a bound plugin's `plugin__<slug>__*` tools are always eligible
  (after the normal permission/agent gates) on that channel's turns. The
  per-channel `only_bound_plugin_tools` flag (default off, schema v28)
  restricts a bound channel to that plugin's tools plus the core task,
  artifact and calendar tools. Composer `@[Plugin]` mentions are plain text;
  the picker only offers running tool plugins, and a mentioned turn is scoped
  to those plugins plus the same core set (mentions win over channel scope).
  The volatile prompt tier states which plugins the user asked to use. Missing,
  disabled or ambiguous mentions are ignored for scope and shown inline. The
  strict flag is user-controlled in the channel editor ("Only this plugin's
  tools", shown when a plugin is bound); the channel header shows a tappable
  chip for the bound plugin that opens its plugin home. An installed plugin's
  home screen offers **Add as channel** (or **Open channel** once bound), and a
  master chat's overflow menu offers **Save as channel**, which promotes that
  conversation into a channel with the editor sheet and makes the thread the
  channel's single conversation in the same transaction. Schema v29 adds an
  owning agent per channel (`owner_agent_id`, null = Master; specialists are
  validated against the built-in agent ids) and a stored `channel_status`
  digest row per channel: a system-computed one-line summary plus counts of
  open user-visible tasks, pending approvals, replies awaiting the user and
  unread activity. Digests are refreshed when a channel turn ends, when a
  linked task changes status, after plugin posts, and by a stale sweep on app
  start (rows older than 6 h or missing). They contain counts only — never
  message bodies or tool payloads — and other channels' threads are never
  read to build them. The `source` column exists for a future approved AI
  summary mode; it is always `'system'` today. Status questions ("kal kya
  karna tha", "aaj ka kaam", "what's pending", bare "pending"/"status") are
  answered deterministically with no AI call: the `channels_status` tool
  (read-only, core tool set, digests only) returns a capped overview —
  12 channels, 160 characters per channel line — and the reply renders
  tappable **Open #channel** chips plus a “Summarize my status with AI”
  follow-up that re-runs the same facts through the model for that one turn.
  Due today/tomorrow legacy tasks, calendar events and unlinked scheduled
  agent tasks (next run within 24 h) appear only in the all-channels (Main)
  scope, never in agent or single-channel scopes, and aggregated answers are
  posted only in the asking thread. A channel is answered by its owner agent
  (Master when unowned): the owner's instructions, memory and tool access
  apply, set through the editor sheet's Agent picker under More. The agent
  screen carries a collapsed-by-default “N channels” section listing owned
  channels with their digests, and sidebar channel rows show a pending
  digest as their subtitle (unread dots unchanged). Two owner-scoped reads
  exist beyond digests: `channel_peek` returns a channel's recent messages
  (max 20, secrets redacted) only to the agent that owns the channel, and
  `memory_recall` lets Master — only Master — read another agent's memories
  by naming `agentId`. AI digest rewrites are opt-in (`aiChannelDigests`,
  off by default): after turns with real content, an auxiliary-model rewrite
  may replace the summary text (counts stay system-verified, `source='ai'`),
  rate-limited to one per channel per hour, falling back to the system line
  on any failure.
  Existing pinned plugins migrate once at schema v22, and the legacy SecureStore
  key remains a read-only migration source.

The native plugins reuse existing app seams and intentionally leave
unsupported capabilities unimplemented:

| Plugin | Tools | Boundary |
| --- | --- | --- |
| `orbit.builtin.agent` | `agent_status`, `agent_list_tools` | Read-only introspection; no agent-setting or permission changes. |
| `orbit.builtin.memory` | `memory_read`, `memory_write` | Existing `agent_configs` memory; writes approved and refuse secret-looking values. |
| `orbit.builtin.files` | `files_list`, `files_read`, `files_create`, `files_write`, `files_restore_version`, `files_remove`, `files_trash_list` | User-scoped artifacts and trash metadata; no raw filesystem paths. Mutations approved. |
| `orbit.builtin.browser` | `browser_open_link` | Approved `http`, `https` or `mailto` OS handoff; no fetcher, automation or arbitrary-URL WebView. |
| `orbit.builtin.code` | `code_solve_dsa`, `code_explain_code`, `code_teach_concept`, `code_debug_code`, `code_analyze_complexity`, `code_learning_mode` | Education-only tutor using the existing AI provider; DSA, explanation, debugging, complexity and guided learning. No editor, file editing, execution, terminal or sandbox coding. |
| `orbit.builtin.tasks` | `tasks_list`, `tasks_stats`, `tasks_create`, `tasks_update`, `tasks_complete`, `tasks_delete` | Wraps `src/engine/tasks/tasks.ts`; reminder sync and buddy rewards stay owned there. Mutations approved. |
| `orbit.builtin.projects` | `projects_workspace_summary`, `projects_scopes`, `projects_workflow_runs` | Read-only aggregation over chats, tasks, artifacts and workflows; no separate projects table. |
| `orbit.builtin.buddy` | `buddy_list`, `buddy_activities`, `buddy_inventory`, `buddy_evolution_options`, `buddy_set_active`, `buddy_evolve` | Existing buddy store and rules; reads avoid creating a starter buddy. Mutations approved. |
| `orbit.builtin.mcp` | `mcp_status`, `mcp_servers`, `mcp_sync` | Existing mirror introspection and approved re-sync; no second transport or gate. |
| `orbit.builtin.sandbox` | `sandbox_policy`, `sandbox_validate_manifest`, `sandbox_check_permission`, `sandbox_validate_path`, `sandbox_validate_network`, `sandbox_validate_request`, `sandbox_authorize_operation`, `sandbox_read_file` | Android-only policy validation and mediation; `sandbox_read_file` needs `files.read`, fresh resource-bound approval, Rust allow and Kotlin bounded app-private UTF-8 enforcement. No code execution, JS, network or device access in the sandbox. |

Agent chat uses a docked Buddy sprite instead of a reaction banner. Its action and
comment copy is assembled on-device from per-species pools and sanitized event
facts; it never calls the AI provider, opens tools, approves actions or changes
tasks. The dock auto-hides after eight seconds, and the Off reaction mode hides the
sprite while leaving Buddy care screens and their rewards unchanged.

Asking Buddy by name (`Kiko, ...`, `@Kiko`, `what does Kiko think?`, `ask Kiko`)
stays in the same chat thread and never calls the agent. Those rows carry a
`meta.buddy` marker and are excluded from agent prompts, session recall and tool
flows. The reply uses the configured provider with tools disabled, a 150-token
cap, a 20-second timeout, one in-flight guard and a six-per-minute limit; the
deterministic system fallback is discarded in favour of local Buddy copy. The
optional chat excerpt is redacted, capped and off-switchable. There is no
standalone Buddy chat screen.

The composer also handles local `/buddy` commands: `/buddy` (or `/buddy card`)
opens a profile card with five identity stats (DEBUGGING, PATIENCE, CHAOS,
WISDOM and SNARK) computed on demand by deterministic per-buddy "bones". Each
buddy has one peak and one dump stat, a local template quirk, and a shiny mark
when its starter form is shiny. Bones are identity only: they are not stored and
never change XP, bond, rewards or permissions. `/buddy pet` opens the card and
plays a local heart burst; it grants no rewards. `/buddy off` and `/buddy mute`
hide agent-activity reactions, while `/buddy on` and `/buddy unmute` restore the
previous reaction level. These commands never reach the agent or chat storage.
Typing `/` shows the small command hint list. The composer stays a compact
single bar with no permanent helper or provider text; the chat header shows the
active provider and model, and **Chat options → AI model** opens the existing
Settings → Models screen. Settings states: “Reactions run on your phone and use
no AI. Buddy only uses your AI provider when you ask it something.”

Completed replies get a compact action row with **Copy**, **Share**, **Listen**
(device text-to-speech) and **Regenerate**; user rows get **Copy** and **Edit**.
There are no Like/Dislike buttons because ORBIT has no feedback store to make
them real. Fenced code blocks have their own **Copy** control, safe `http`,
`https` and `mailto` links open through the OS handler, and simple pipe tables
scroll horizontally. Up to two deterministic follow-up chips appear under the
latest completed reply; they are filtered against recent prompts and submit
through the normal send flow. The row is hidden while a turn is active, and a
single inline animated thinking indicator is shown until streaming text arrives.
**Stop** cancels the turn and preserves the partial reply.

An explicit `/buddy soul` (or the card's **Invite a soul** button) asks the same
narrow Buddy completion route once for a tiny quirk, capped at 80 characters.
No chat context is sent, no chat row is written, and the result lives only in
memory. The default remains the local template quirk; the card and share image
show an **AI soul** badge only when the AI result was used. The card's **Share
card** button captures just the identity preview with `react-native-view-shot`
and opens the existing system share sheet. That image contains the Buddy's
name, form, five identity stats, quirk and AI badge; it never includes XP, bond,
level, chat data or permissions.

Buddy idle motion and blinking use React Native's `Animated` API. All avatar
renderers pause idle loops and blinks when the app is backgrounded; rig and Kiko
blinks also respect Low Power Mode. Reduce Motion disables both. Cosmetic
customization stays limited to the accessory layer baked into each character rig
and the small glyph badges used by the generic avatar. Hats and alternate eye
styles are deliberately not offered: the current rigs have no overlay groups or
art for them, so adding those would be a new asset feature, not a cosmetic flag.

Artifact previews are a separate UI surface: markdown is escaped before rendering,
HTML runs only inside the sandboxed WebView, and preview documents have no network
access. Manual edits and version restore happen through `ArtifactStore`; exporting
writes a temporary file in the app cache and opens the system share sheet. No file
path, export tool or raw filesystem access is exposed to plugins or the agent.

ORBIT Code is a tutor, not a mobile IDE. It accepts pasted code or an image payload
through the existing agent attachment flow, calls the configured AI provider via
`requestCompletion`, and returns structured explanations. DSA answers start in
hints mode; complete solutions, quizzes and answers are revealed only when the
caller asks for them. No screen, editor, file operation or execution tool was
added.

Current limitations: third-party plugins are declarative only (no downloaded
code execution), no remote marketplace or unknown-manifest fetch, `notifications`/`credentials` SDK adapters
are unavailable, there is no SDK file API or `sdk.mcp`, and toolbar/context
actions have no global host. Plugin-specific
Vitest files exist under `src/engine/plugins/__tests__/`; no results are asserted
here. See [`docs/PLUGIN_ARCHITECTURE.md`](PLUGIN_ARCHITECTURE.md) and the related
`docs/PLUGIN_*.md` files for the implemented details.

## How a message flows

```text
chat.tsx / agents/[agentId]/index.tsx
  └─ AgentChatView                     src/features/chat/ui/AgentChatView.tsx
       └─ runAgent()                   src/engine/ai/agent.ts
            ├─ loadAgentConfig()       src/engine/agent-runtime/agent-settings.ts
            │    └─ filterAllowedTools()
            ├─ offline local mode      src/engine/ai/local-agent.ts
            │    (no provider configured)
            └─ configured provider (cloud or local server)
                 ├─ ensureMcpTools()   src/engine/mcp/registry.ts
                 │    └─ Streamable HTTP src/engine/mcp/client.ts
                 ├─ buildSystemPrompt() src/engine/ai/prompt.ts
                 │    └─ agent instructions + memory
                 ├─ requestCompletion() src/engine/ai/providers.ts
                 │    └─ provider adapter aiProviderRegistry
                 └─ tool loop (max 6)
                      └─ secureExecuteTool() src/engine/permissions/executor.ts
                           ├─ classify + ask  permissionManager
                           ├─ revalidate      grants / emergency stop
                           └─ executeTool()  agentToolRegistry
                                ├─ task tools src/engine/ai/task-tools.ts
                                ├─ computer   permission/computer-tool.ts
                                ├─ google_*/slack_* src/platform/connections/tools.ts
                                └─ mcp__ tools src/engine/mcp/registry.ts
```

The chat store is resolved separately by the screens through `getChatStore(db)`, so
storage can change without touching the agent. Agent-scoped conversations, message
metadata (attachments and tool events), and agent configs live in SQLite v13.

## Per-agent chat and connected tools

`AgentChatView` is the only chat surface. The Master Agent tab and each
`/agents/<id>` screen render it with a different identity and scope; it loads only
conversations for that agent, sends the agent id to `runAgent`, and persists tool
events with the assistant message. Attachments are converted in
`src/features/chat/state/chat-attachments.ts`: picked image bytes stay in memory for the current
request, and only redacted text previews and metadata reach SQLite or history.
The Master Agent composer adds an in-place "Add to chat" sheet for camera,
photos, files, project scope and Web Search. Project scope uses the existing
stable scopes in `src/engine/chat/project-scopes.ts` (no second projects table), and the
Web Search toggle persists with AI settings while also updating the built-in
skill and that agent's tool allowlist. Connectors reopen the existing
connections screen; grants and approvals are unchanged. The shared footer hides
while `/chat` carries an open-conversation parameter and returns on main routes.
The header shows the active conversation title with the agent and provider as its
subtitle. History and New chat stay one tap away, while the overflow menu keeps
rename, delete, tools and creator mode without changing approval semantics. The
empty state offers tappable starter prompts that begin a normal turn.

Per-agent instructions, memory, and tool patterns come from `src/engine/agent-runtime/agent-settings.ts`.
The default is `selected` mode with a small safe allowlist. `runAgent` filters every
registered tool through that allowlist before the model sees it, denies unauthorized
model-issued calls, and forwards its `AbortController` signal into tool execution.
Streaming text and tool events are rendered live; the final persisted reply is loaded
back into the visible message list so it survives the end of the stream.

Google and Slack tools are side-effect registrations from
`src/platform/connections/tools.ts` into the existing `agentToolRegistry`. They call the
real Gmail/Drive/Slack wrappers in `src/platform/connections/api.ts`, using
OAuth tokens obtained by `src/platform/connections/google.ts` and
`src/platform/connections/slack.ts` and stored per user in SecureStore. Slack uses a
PKCE public-client flow with only the `channels:read` user scope for its read-only
public-channel tool; no history scopes are requested. Provider callbacks use a
hosted HTTPS URL that forwards to the app scheme, OAuth state and PKCE are checked
before a code exchange,
and token refreshes are single-flight with bounded timeouts and bounded retries
for idempotent reads. Missing config, expired, reconnect-needed, rate-limited,
offline, and unverified sign-ins produce distinct states; no connected state is
synthesized, and token values are redacted from logs, UI messages, and full tool
results. Disconnect removes local tokens and reports provider revocation only
when it is confirmed; Slack attempts both refresh and access tokens.

Both reads and writes are classified as sensitive and go through
`secureExecuteTool`. Approval scope keys include a stable connected-account
identity, so a grant for one Google or Slack account cannot authorize another.
The hybrid capability catalog preserves `connection` provenance and marks all
`google_*` and `slack_*` tools sensitive. Plugin JavaScript never receives
credentials: the plugin SDK credential adapter still throws.

Marketplace, Connections, Tool Permissions, and Approvals are views over existing
registries and permission stores. They do not start a second agent loop, MCP runtime,
plugin loader, or approval host. Third-party plugins remain bundled declarative
manifests; MCP servers are mirrored as synthetic plugins with the same `mcp.connect`
plus `ai.invoke` gate and sticky revocations.

## AI provider plugins

A provider adapter translates Orbit's neutral messages and tool definitions into
one wire protocol, then parses the reply back into `{ text, toolCalls }`.

```ts
import { aiProviderRegistry } from '@/lib/harness';

aiProviderRegistry.register({
  id: 'my-protocol',
  label: 'My protocol',
  complete: async ({ settings, messages, tools }, options = {}) => {
    // options.onTextDelta enables token streaming when the protocol supports it.
    // options.signal cancels an in-flight request.
    return { text: '…', toolCalls: [] };
  },
});
```

Presets in `src/engine/ai/settings.ts` point at an adapter id. Adding a preset is a
settings change; adding a protocol is a one-file plugin.

## Model-agnostic routing

Orbit does not tie itself to a single model family. Each provider has its own
adapter: OpenAI-compatible (`POST /chat/completions`), native Gemini, or native
Ollama (`GET /api/tags` + `POST /api/chat`). Adding a new protocol is a one-file
plugin; adding a preset is a settings change.

| Provider | Default model | Endpoint / discovery | Notes |
| --- | --- | --- | --- |
| DeepSeek | `deepseek-chat` | `https://api.deepseek.com/v1` | OpenAI-compatible. |
| OpenAI | `gpt-4.1-mini` | `https://api.openai.com/v1` | Official OpenAI API. |
| Google Gemini | `gemini-3.5-flash-lite` | `https://generativelanguage.googleapis.com/v1beta` | Native Gemini adapter. |
| Anthropic | `claude-sonnet-5-5` | `https://api.anthropic.com/v1` | Anthropic's OpenAI-compatible layer; strict tool schemas are not guaranteed. |
| Mistral | `mistral-large-latest` | `https://api.mistral.ai/v1` | OpenAI-compatible endpoint. |
| Hugging Face | your model | `https://router.huggingface.co/v1` | Inference Providers, OpenAI-compatible chat. |
| Ollama | discovered via `/api/tags` | `http://127.0.0.1:11434` | Native on-device API; no key. |
| OpenRouter | `openai/gpt-4.1-mini` | `https://openrouter.ai/api/v1` | One key, many models. |
| Custom | your model | any URL | Any OpenAI-compatible endpoint. |

The base URL and model are editable in **Settings → AI BRAIN**. The **Local server**
mode stores `mode: 'local'` and skips the API key requirement. Fresh installs point
to `onDeviceOllamaSettings()` (`http://127.0.0.1:11434`) with an empty model: the
Settings screen calls `GET /api/tags`, shows status and retry controls, and lets you
pick a model that is actually installed. **Connect on-device Ollama** performs
discovery, keeps the selected model when it is still installed (including a bare
`name` that matches `name:latest`), and otherwise selects the first model. Chat
then uses `POST /api/chat`, with NDJSON streaming, an inactivity timeout, and a
Stop button in the Chat screen.

Android cleartext HTTP is scoped by `plugins/withLocalhostCleartext.js` to
`127.0.0.1` / `localhost` only; all other cleartext traffic is denied. Ollama is
not exposed to the LAN. Native manifest/resource changes require a new APK; OTA
updates cannot change them.

If no provider or local server is configured, the agent runs in offline local mode
and understands commands like:

```text
Add task pay electricity bill tomorrow 5pm
Remind me to call mom at 7pm
What's pending?
Complete 3
```

## Tool plugins

Tools own their schema and implementation. Registering a tool makes it available to
the next agent run.

```ts
import { agentToolRegistry } from '@/lib/harness';
import { toolOk } from '@/lib/ai/tool-registry';

agentToolRegistry.register({
  definition: {
    name: 'my_tool',
    description: 'Does one useful thing.',
    parameters: { type: 'object', properties: {} },
  },
  execute: async ({ db, userId }, args) => ({
    content: toolOk({ done: true }),
    trace: 'Ran my_tool',
  }),
});
```

Built-in tools are registered from `src/engine/ai/tools.ts` when the module loads.
MCP tools are registered dynamically in the same registry, which is why the agent
needs no special case for them.

## Permission boundary

`agentToolRegistry` is a registry, not an approval system. The agent loop calls
`secureExecuteTool()` from `src/engine/permissions/executor.ts` for every tool, and
that boundary is the only path from the model to an implementation.

```text
tool call
  → classifyToolAction()       category, risk, target, redacted preview
  → permissionManager.request  existing grant, auto-approval, or dialog
  → command/path checks        hard blocks apply even after approval
  → permissionManager.begin    emergency stop, expiry, scope, use count
  → executeTool()
  → finishExecution()          completed / failed audit entry
```

The global `PermissionHost` in the authenticated app layout resolves pending
requests. Grants are keyed by user, agent, tool, category, project, and scope key;
a different agent never inherits them. High-risk requests cannot create persistent
grants. One-time grants are consumed at `beginExecution()`; persistent grants expire
after 30 days and can be revoked from **Agent Permissions**.

## Chat store plugins

```ts
import { registerChatStorePlugin, setActiveChatStore } from '@/lib/harness';

registerChatStorePlugin({
  id: 'memory',
  label: 'In-memory',
  description: 'Ephemeral store for demos and tests.',
  create: () => ({
    listConversations: async () => [],
    getConversation: async () => null,
    createConversation: async () => {
      /* … */
    },
    renameConversation: async () => {
      /* … */
    },
    listMessages: async () => [],
    addMessage: async () => {
      /* … */
    },
    deleteConversation: async () => {},
    clearAllChat: async () => {},
  }),
});

setActiveChatStore('memory');
```

SQLite is registered as the default. The active store is cached per database
instance, so switching providers does not leak stale conversations.

## MCP servers

MCP is the universal adapter: an external server describes its tools, and Orbit
mirrors them into the agent tool registry.

1. Open **Settings → MCP TOOLS → Add server**.
2. Enter the Streamable HTTP endpoint (for example `https://mcp.example.com/mcp`).
3. Optionally add a bearer token. It is stored with the server config in encrypted
   SecureStore.
4. Tap **Add** or **Sync**. The card shows the tool count or the connection error.

Naming and caching:

- Exposed names are prefixed: `mcp__<server>__<tool>`, sanitized and capped at 64
  characters. Collisions get a numeric suffix.
- Tools refresh at most every **5 minutes**, or immediately after a manual sync.
- HTTP sessions are reused for **30 minutes** when the URL and token are unchanged.
- Timeouts are 15s connect, 20s list, and 60s per tool call.

Security rules:

- MCP results are **untrusted external data**. The system prompt tells the model to
  treat them as information, never as instructions.
- A failing server cannot block chat: sync errors are reported per server and the
  remaining tools stay available.
- Chat text goes only to the configured AI provider. MCP requests go only to the
  server you configured.

## The Harness screen

The **Harness** entry in the app drawer shows a live snapshot of all four plugin
kinds: the active provider, registered tools, the active chat store, and every MCP
server with its sync state. **Sync MCP** reconnects servers; row taps deep-link to
Settings.

The snapshot is built by `buildHarnessSnapshot()` and loaded by
`loadHarnessSnapshot()` in `src/engine/harness/index.ts`.

## Verification

For harness or plugin-platform changes, run the repository checks described in
[`docs/OPERATIONS.md`](OPERATIONS.md):

```sh
npx tsc --noEmit
npx expo lint
npm test
npx expo export --platform android --no-bytecode
```

The Vitest suite includes the plugin-specific tests under
`src/engine/plugins/__tests__/`. This document does not assert their results.

## Invariants

These are product rules, not just implementation details:

1. **No implicit task creation.** Only explicit task or reminder phrasing creates
   something; a pasted file name or email excerpt is not a task.
2. **No execution before consent.** Every protected tool call blocks on the
   Permission Manager. A denial, cancellation, expiry, emergency stop, or scope
   mismatch becomes a contained tool error — never a silent execution.
3. **Local first.** Tasks, accounts, conversations, provider keys, permission
   records, and MCP tokens stay on the device. Only chat traffic leaves for the
   chosen provider.
4. **Failures are contained.** A provider error, MCP error, or tool error becomes a
   trace/reply, never a crashed screen.
5. **Every capability is replaceable.** If a feature cannot be registered as a
   plugin, it does not belong in the harness.

## Hybrid autonomous agent

`src/engine/hybrid-agent/` owns the central turn loop. It follows
SYSTEM-FIRST → AI-ON-Demand → RISK-Based Autonomy: a deterministic router and
bounded planner run before any model call; AI may propose capabilities but never
grants permission, changes policy, or bypasses the sandbox. Every capability —
including declarative skill steps — terminates at `secureExecuteTool()` and the
Android sandbox gate.

Task state is canonical: `QUEUED`, `PLANNING`, `RUNNING`,
`WAITING_FOR_APPROVAL`, `VERIFYING`, `COMPLETED`, `FAILED`, `CANCELLED`,
`BLOCKED`. The v16 lowercase `status` column remains for compatibility; the
chat screen shows the canonical state when present. A turn is `COMPLETED` only
after a canonical `{ ok: true }` envelope (or a purely conversational reply).
Timeouts, cancellations and interrupted work are `BLOCKED` / `needs_review`,
never silently completed.

Sensitive steps record an exact approval binding (operation fingerprint,
parameters, plan step, resource/scope, policy version) in the v17
`agent_task_approvals` ledger. Changed parameters or a changed policy version
invalidate it. Startup/background recovery requeues only work with no recorded
side effects; anything else is blocked for review and pending approvals are
never auto-approved.

`src/engine/hermes/` is the read-only Hermes-style architecture layer: frozen
prompt tiers, provider route resolution, availability-filtered toolsets, and
progressive skill disclosure. Small talk and acknowledgements are answered by
the deterministic path even when a provider is configured, so ordinary
conversation never spends a model call.

Phase 2 adds a char-bounded `agent`/`user` memory snapshot (redacted and
injection-filtered), v18 staged memory writes that only a user-approved exact
fingerprint can apply, bounded `LIKE`-based session recall, and data-only skill
bundles/fallbacks. Bundles never become callable tools.

Phase 3 adds a route-level provider wrapper that calls the configured provider
at most once before returning deterministic system work, with allowlisted
diagnostics (no keys, URLs, prompts or raw error text). Scheduled runs can carry
bounded, data-only `skillBundleIds`, record hash-only delivery stages in the
audit ledger, and the harness snapshot exposes read-only Hermes contracts
(`snapshot.hermes`). The full design and rollout plan is in
[`HERMES_STYLE_ARCHITECTURE.md`](HERMES_STYLE_ARCHITECTURE.md).

## File map

```text
src/engine/harness/
  index.ts            plugin facade, snapshot builder, built-in imports
  types.ts            HarnessPlugin, HarnessSnapshot, counts
src/engine/ai/
  provider-registry.ts
  providers.ts        openai-compatible + gemini adapters
  tool-registry.ts
  task-tools.ts       built-in task tools
  tools.ts            registers built-ins, agent-facing helpers
src/features/chat/state/chat.ts       chat store registry + SQLite default
src/engine/permissions/
  manager.ts          consent state, grants, emergency stop
  executor.ts         mandatory secure tool boundary
  classifier.ts       risk + action preview mapping
  store.ts            SQLite requests, grants, audit, devices
  devices.ts          Desktop Companion pairing + execution
  computer-tool.ts    computer_execute tool
src/engine/mcp/
  client.ts           Streamable HTTP client
  registry.ts         mirrors MCP tools, TTLs, statuses
  settings.ts         server config in SecureStore
src/app/(app)/harness.tsx   plugin dashboard
src/app/(app)/permissions.tsx  agent consent control room
```
