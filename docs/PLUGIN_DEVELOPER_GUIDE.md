# Plugin developer guide

This guide covers what a plugin author can do with the code in this tree. It
describes implemented behavior only; it does not describe a remote marketplace
or downloaded code execution.

## Available plugin types

### Declarative plugins

Third-party plugins are manifests with no executable code. The canonical example
is `examples/example-plugin/`:

- `manifest.json` — a version-1 manifest;
- `README.md` — user-facing install instructions.

A declarative plugin can contribute:

- a route rendered by `/plugin/<pluginId>?screen=<routeId>`;
- a sidebar entry under **Plugin apps** in `AppSidebar`;
- a settings form on the plugin-home screen built from `settingsSchema`;
- dashboard widget metadata rendered on the Today screen and on the
  plugin-home screen, plus settings sections rendered in app Settings;
- action buttons only when the plugin has a `builtin` entry point and declares
  `events.listens` containing `plugin.action`.

See [`PLUGIN_ARCHITECTURE.md`](PLUGIN_ARCHITECTURE.md#contributions-and-ui) for
the exact list of UI consumers.

### Built-in plugins

`builtin` entry points are reserved for reviewed `official` plugins. They can
supply a `PluginImplementation` with lifecycle hooks and SDK access. This tree
has `orbit-diagnostics` plus ten reviewed `orbit.builtin.*` native plugins that
wrap existing app services. No downloaded JavaScript is evaluated, and the
native plugin manifests are paired with host code only through
`NATIVE_PLUGIN_DEFINITIONS`.

When editing a native plugin:

1. Keep its manifest in `src/engine/plugins/native/` and add it to
   `NATIVE_PLUGIN_DEFINITIONS`; do not create a second runtime or registry.
2. Use `nativeTool()` for storage-scoped tools and `nativeHostTool()` otherwise.
   Return plain data and let the wrapper own JSON, redaction and logging.
3. Use `nativeOutputSchema()` so wrapper failures validate, and enforce
   least-privilege permissions plus `requiresApproval` for sensitive actions.
4. Wrap existing app services instead of duplicating them. Do not add code
   execution, arbitrary WebView routes, a second MCP transport or a new project
   store.
5. Add focused Vitest coverage under `src/engine/plugins/__tests__/` and run the
   full verification loop in [`OPERATIONS.md`](OPERATIONS.md).

### MCP integrations

Configured MCP servers are mirrored into synthetic `mcp.server.<slug>` plugins.
They are created from `mcp_servers` settings, not from third-party manifests.
Their tools remain registered by `src/engine/mcp/registry.ts` and are blocked unless
the synthetic integration is `running` with `mcp.connect` and `ai.invoke`
granted.

## Build a declarative plugin

1. Copy the structure of `examples/example-plugin/`.
2. Give it a unique `pluginId` that does not use a reserved prefix
   (`orbit.core.`, `orbit.builtin.`, `orbit.mcp.`, `system.`, `core.`).
3. Set `manifestVersion: 1`, a valid semver `version`, author, publisher,
   description, platform support, and an `entryPoint` with `kind: 'declarative'`.
4. Declare only the permissions you need. Enable requires every declared
   permission to be granted; UI contributions require `ui.contribute`.
5. Declare matching capabilities. The registry rejects UI contributions without
   `ui.contribute`, events without an `events.publish`/`events.subscribe`
   capability, and `mcpTools` without `ai.invoke`.
6. Add `routes`, then optional `navigationEntries`, `dashboardWidgets`,
   `settingsSections`, `settingsSchema`, `toolbarActions`, `contextActions`,
   `events` (`emits`/`listens`), `mcpTools` and `lifecycleHooks`.
7. Validate the JSON shape against `docs/PLUGIN_MANIFEST.md` and
   `src/engine/plugins/manifest.ts`. Unknown top-level fields are errors.

Bundled manifests are registered in `src/engine/plugins/catalog.ts`. To make a new
manifest available in the app's Plugin Manager, add it there; there is no remote
catalog fetch in this build.

## Install and enable flow

1. Open **ORBIT → Plugins** and find the plugin under **Available**.
2. Press **Install**. Required catalog dependencies are installed automatically;
   incompatible platforms or app versions are refused. Optional dependencies are
   not auto-installed.
3. Press **Enable**. The approval host asks the user to grant missing declared
   permissions. Denying or timing out leaves the plugin disabled.
4. Once running, the plugin's navigation entry and plugin-home screen become
   available. Disabling or uninstalling removes contributions.

`usePluginActions()` wires the UI to the real registry calls. The UI does not
auto-approve permissions and has no "Approve all" control. Updates require
approval for added permissions and roll back on failure. Revoking a permission
stops an active plugin.

## Plugin Builder

**ORBIT → Plugins → Create Plugin** opens an in-app builder under the Plugins
screen; it is not a separate top-level destination. The guided flow has four
steps: **Basic Info**, **Configuration**, **Actions & Tools** and
**Save & Install**. **My Plugins** lists drafts and locally installed plugins.

Builder drafts are editor documents, not a second plugin format. They are
normalized on every load/save through `PluginPersistence.getMeta()`/`setMeta()`
and compiled to the same version-1 `PluginManifest` used by every other plugin.
Drafts can be saved, edited, duplicated, deleted, exported and marked locally as
ready for review. There is no automatic publishing.

Builder-authored plugins are strictly declarative and data-only:

- every action becomes inert MCP tool metadata in the canonical manifest;
- no `PluginImplementation`, `PluginToolDefinition.execute`, `eval`,
  `new Function`, dynamic import, hook, code string, program, instructions or
  host JavaScript is ever generated;
- editor-only fields (tags, validation rules, error handling, environment
  references) never appear in the installed manifest and are never executed;
- environment entries are references only — secret values live in
  `expo-secure-store`, never in the draft, manifest or logs.

Installation asks for explicit approval and never auto-grants permissions.
Enabling uses the same approval host. There is no Testing Playground and no way
to execute a draft action from the builder. The Android sandbox never executes
guest code; it validates policy and mediates approved, bounded app-private file
reads. To install updated builder changes, increase the draft version first.
Revoke a permission or uninstall from **My Plugins** or the plugin detail screen;
drafts are retained after uninstall.

Implementation references: `src/engine/plugins/builder.ts`,
`src/engine/plugins/builder-store.ts`, `src/engine/plugins/builder-service.ts`,
`src/engine/plugins/permissions.ts`, `src/engine/sandbox/` and
`src/app/(app)/plugins/{builder,my-plugins}.tsx`.

### Using a builder plugin in chat

Builder-authored plugins are conversational guidance, not executable tools. Like
plugins written against a host harness, the user interacts through natural
language; ORBIT supplies the plugin's declared metadata to the model.

- The builder's **How this will work in chat** preview shows the exact
  `@[Plugin Name]` mention token and a sample prompt.
- After install and enable, **My Plugins** and the plugin detail screen expose a
  **Use in chat** section with the running state, declared actions, a copyable
  mention token and **Open chat**. Open chat prefills a message; it never sends
  automatically.
- Typing `@` in the composer opens a picker with each running plugin's purpose.
  Rows labeled **Tools + focus** have registered callable agent tools. Rows
  labeled **Guidance** add the plugin's description and declared actions as
  prompt context only.
- Mentioning a guidance-only plugin does not narrow the turn's tool list. The
  normal agent tools stay available, and the model is instructed not to claim
  an external action ran when only guidance metadata exists.
- Running local plugins with chat-capable metadata are also included as bounded
  context without a mention, so a newly installed builder plugin is
  discoverable in ordinary chat.
- Prompt context is read-only, comes only from installed manifests, and is
  capped at `MAX_PLUGIN_CHAT_CONTEXT_CHARS` (2,400 characters). It grants no
  permissions, registers no tools and runs no code. Implementation:
  `src/engine/plugins/chat-context.ts`.

## Tools from a plugin

For a reviewed built-in implementation, register tools through the narrow SDK
during enable/start:

```ts
const unregister = await sdk.tools.register(
  {
    name: 'echo',
    description: 'Echo a message',
    parameters: {
      type: 'object',
      properties: { text: { type: 'string' } },
      required: ['text'],
    },
    execute: async (args) => ({
      content: JSON.stringify({ echoed: args.text }),
      trace: 'Echoed a message',
    }),
  }
);
```

The manifest must declare `ai.invoke` and the user must have granted it. The
agent sees the tool as `plugin__<slug>__echo`. Input is schema-validated; output
`content` must be a string of at most 200,000 characters. An `outputSchema`,
per-call approval, cancellation and a 1–60 second timeout are supported. A
declarative manifest's `mcpTools` array does not register an agent tool by
itself.

## Storage, settings and events

SDK KV is per-plugin, JSON-only and capped at 1 MB. Keys and settings names
follow the patterns in `docs/PLUGIN_MANIFEST.md`. Settings values are validated
against `settingsSchema`; secret-looking setting keys are refused. The user can
edit declared settings in the plugin home screen via `PluginSettingsForm`.

Use `sdk.events.emit()` and `sdk.events.subscribe()` only for names declared in
`manifest.events.emits` and `manifest.events.listens`. Payloads are sanitized by
the event bus. There is no arbitrary event-name API and no `eventSubscriptions`
manifest field.

## Posting into a channel

With `notifications.post` granted and `channel.post` declared in `events.emits`,
`sdk.events.emit('channel.post', { title, body, url? })` posts a plain-text
update into the channel bound to the plugin. The host creates that channel only
after the user approves it once, renders the message as an assistant card, and
keeps it out of agent prompts and session recall. Title is one line (120
characters), body is 500 characters or fewer, and an optional `url` must point
at this plugin's own declared route. See
[`PLUGIN_SDK.md`](PLUGIN_SDK.md) for limits and delivery rules.

## Network, notifications and credentials

Use `sdk.network.fetch()` only after declaring and receiving `network.access`.
It allows absolute HTTPS URLs, string bodies and plain-object headers, with a
20-second timeout and a 512 KB response-text limit. `notifications` and
`credentials` are typed on the SDK but have no runtime adapters in this build;
calls throw. `files.read`/`files.write` are reserved declarations with no SDK
file API.

## Legacy hook scripts

Do not write hook scripts. `src/engine/agent-runtime/hook-engine.ts` no longer uses `new Function`;
`runHookCode()` always throws `Legacy hook code execution is disabled. Use a
declarative plugin instead.` Stored hook rows are retained for data compatibility
and are never compiled or evaluated. `executeHook()` records the failure, and
the AI agent's calls (including `before_agent_turn`) ignore the failed result.

Manifest `lifecycleHooks` are declarations only. They run only when a reviewed
built-in implementation supplies the matching function.

## Limitations to keep in mind

- No third-party JavaScript execution, remote URL code loading or dynamic
  Cordis remounting.
- No remote marketplace, downloaded bundle or remote manifest fetch. A plugin
  can be discovered on demand only if it is already in the bundled trusted
  catalog or is an enabled MCP server configured by the user, and only after the
  native approval dialog.
- No `sdk.mcp`, `sdk.plugin.onStatus`, `sdk.ai.getContext()` or
  `sdk.tools.unregister(name)`.
- Notifications/credentials SDK adapters are not supplied; file permissions
  have no file API.
- Plugin-specific Vitest files exist under `src/engine/plugins/__tests__/`; this
  guide does not assert their results.

## Verification

For documentation-only changes, do not claim that tests passed. The repository
commands for plugin-related changes are listed in
[`docs/OPERATIONS.md`](OPERATIONS.md): typecheck, lint, Android export and the
Vitest suite that includes `src/engine/plugins/__tests__/`.
